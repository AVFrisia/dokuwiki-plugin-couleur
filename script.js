/**
 * DokuWiki Plugin couleur: live preview inside the ProseMirror WYSIWYG editor.
 *
 * Integrates with the optional prosemirror plugin
 * (https://github.com/cosmocode/dokuwiki-plugin-prosemirror). When that editor
 * is active, a `<band:...>` tag is displayed as the rendered SVG band instead
 * of the generic `dwplugin_block` / `dwplugin_inline` placeholder.
 *
 * Only the *view* is changed: the ProseMirror document model keeps the raw
 * markup, so saving remains byte-identical and cannot be corrupted by this
 * script. If the prosemirror plugin is not installed, nothing happens.
 *
 * DokuWiki concatenates this file into lib/exe/js.php and loads it in the
 * <head>, so it must not touch the DOM at load time and must not rely on the
 * plugin's directory name (that is why bandModel.js is inlined below).
 *
 * @license GPL 2 http://www.gnu.org/licenses/gpl-2.0.html
 */

/* DOKUWIKI:include bandModel.js */

(function () {
    'use strict';

    var model = globalThis;
    if (!model || typeof model.parseBand !== 'function') return;

    var PLUGIN_NAME = model.PLUGIN_NAME;
    var SVG_NS = 'http://www.w3.org/2000/svg';

    /**
     * Whether a ProseMirror node belongs to this plugin.
     *
     * @param {object} node ProseMirror node
     * @returns {boolean}
     */
    function isCouleurNode(node) {
        return ((node.attrs || {})['data-pluginname'] === PLUGIN_NAME);
    }

    /**
     * Localised hint for invalid bands.
     *
     * DokuWiki exports each plugin's `$lang['js']` entries as
     * LANG.plugins.<pluginname> in lib/exe/js.php. PHP-lang strings contain
     * HTML entities and must stay untouched for the server, but js strings
     * are authored literally and shown via textContent.
     *
     * Beware: js.php's cache does not watch plugin lang files — bump this
     * file (or purge the JS cache) after changing a $lang['js'] string.
     *
     * @returns {string}
     */
    function invalidBandMessage() {
        var strings = typeof LANG !== 'undefined' && LANG.plugins ? LANG.plugins.couleur : null;
        return (strings && strings.invalid_band) || 'Ungültiger <band>-Befehl';
    }

    /**
     * A `<band:...>` block or inline placeholder.
     *
     * @param {object} node ProseMirror node
     * @param {boolean} inline
     * @param {Object} view ProseMirror EditorView
     * @param {Function} getPos ProseMirror position getter
     */
    function createCouleurView(node, inline, view, getPos) {
        var dom = document.createElement(inline ? 'span' : 'div');
        dom.className = 'plugin_couleur';

        var preview = document.createElement('span');
        preview.className = 'plugin_couleur__preview';
        dom.appendChild(preview);

        var syntax = document.createElement('code');
        syntax.className = 'plugin_couleur__syntax';
        dom.appendChild(syntax);

        // ProseMirror requires a contentDOM for nodes with content. The raw
        // markup lives here and is editable by the user.
        var contentDOM = syntax;

        function render(text) {
            while (preview.firstChild) preview.removeChild(preview.firstChild);

            var band = model.parseBand(text);
            if (!band) {
                var error = document.createElement('em');
                error.className = 'plugin_couleur__error';
                error.textContent = invalidBandMessage();
                preview.appendChild(error);
                return;
            }

            preview.appendChild(model.renderBandSvg(band, SVG_NS, document));
        }

        render(node.textContent);

        return {
            dom: dom,
            contentDOM: contentDOM,
            stopEvent: function (event) {
                return false;
            },
            ignoreMutation: function (mutation) {
                return !contentDOM.contains(mutation.target);
            },
            selectNode: function () {
                dom.classList.add('ProseMirror-selectednode');
            },
            deselectNode: function () {
                dom.classList.remove('ProseMirror-selectednode');
            },
            update: function (other, decorations, innerDecorations) {
                var attrs = other.attrs || {};
                if (other.type !== node.type) return false;
                if (attrs['data-pluginname'] !== PLUGIN_NAME) return false;
                render(other.textContent);
                return true;
            },
        };
    }

    /**
     * Default view for foreign inline plugin markup.
     *
     * `dwplugin_inline` has no schema-level `toDOM` in the prosemirror
     * plugin, so a factory registered for that node type must never return
     * `null` for other plugins: prosemirror's own fallback renderer would
     * throw. This replicates prosemirror's built-in PluginInlineView instead
     * (a `<code>` element with a `<span>` contentDOM and all node attrs
     * copied onto it).
     *
     * @param {object} node ProseMirror node
     * @param {Object} view ProseMirror EditorView
     * @param {Function} getPos ProseMirror position getter
     */
    function createInlineView(node, view, getPos) {
        var attrs = node.attrs || {};

        var dom = document.createElement('code');
        var contentDOM = document.createElement('span');
        dom.appendChild(contentDOM);

        function applyAttrs(target, attrsToApply) {
            Object.keys(attrsToApply).forEach(function (key) {
                target.setAttribute(key, attrsToApply[key]);
            });
        }

        applyAttrs(dom, attrs);

        return {
            dom: dom,
            contentDOM: contentDOM,
            stopEvent: function (event) {
                return false;
            },
            ignoreMutation: function (mutation) {
                return !contentDOM.contains(mutation.target);
            },
            update: function (other, decorations, innerDecorations) {
                var otherAttrs = other.attrs || {};
                if (other.type !== node.type) return false;
                if (otherAttrs['data-pluginname'] !== attrs['data-pluginname']) return false;
                applyAttrs(dom, otherAttrs);
                return true;
            },
        };
    }

    /**
     * Return the factory another plugin registered, ignoring an earlier
     * couleur wrapper of our own.
     *
     * `pluginNodeViews` is a last-writer-wins object and couleur's
     * registration can run more than once per page load (immediately when
     * `window.Prosemirror` already exists, plus on every
     * PROSEMIRROR_API_INITIALIZED event), so wrappers carry the delegate
     * they captured in the `couleurPrevious` property.
     *
     * @param {Function} factory whatever is registered under a dwplugin_* key
     * @returns {Function|null} the foreign factory, or null if there is none
     */
    function foreignFactory(factory) {
        if (factory && typeof factory === 'function' && factory.couleurPrevious !== undefined) {
            factory = factory.couleurPrevious;
        }
        return typeof factory === 'function' ? factory : null;
    }

    /**
     * Register our NodeViews with the prosemirror plugin, wrapping any
     * factory another syntax plugin may have registered before us
     * (`dwplugin_block` has a `toDOM`, so returning `null` there falls back
     * to prosemirror's default rendering; `dwplugin_inline` has none).
     */
    function register() {
        var api = window.Prosemirror;
        if (!api || !api.pluginNodeViews) return;

        var previousBlock = foreignFactory(api.pluginNodeViews.dwplugin_block);
        var previousInline = foreignFactory(api.pluginNodeViews.dwplugin_inline);

        var blockFactory = function (node, view, getPos) {
            if (isCouleurNode(node)) {
                return createCouleurView(node, false, view, getPos);
            }
            if (previousBlock) return previousBlock.apply(this, arguments);
            return null;
        };
        blockFactory.couleurPrevious = previousBlock;
        api.pluginNodeViews.dwplugin_block = blockFactory;

        var inlineFactory = function (node, view, getPos) {
            if (isCouleurNode(node)) {
                return createCouleurView(node, true, view, getPos);
            }
            // Never return null here: without a toDOM, prosemirror would
            // throw for foreign inline plugins. Fall back to a replication
            // of the built-in PluginInlineView.
            if (previousInline) {
                return previousInline.apply(this, arguments) || createInlineView(node, view, getPos);
            }
            return createInlineView(node, view, getPos);
        };
        inlineFactory.couleurPrevious = previousInline;
        api.pluginNodeViews.dwplugin_inline = inlineFactory;
    }

    // The prosemirror plugin creates window.Prosemirror once per page load
    // and announces that with PROSEMIRROR_API_INITIALIZED (a jQuery event
    // only observable via jQuery).
    if (window.Prosemirror) register();
    if (window.jQuery) {
        window.jQuery(document).on('PROSEMIRROR_API_INITIALIZED', register);
    }
}());
