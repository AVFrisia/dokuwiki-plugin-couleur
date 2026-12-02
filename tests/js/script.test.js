/**
 * Guards the DokuWiki integration contract for script.js.
 *
 * DokuWiki concatenates plugin scripts into lib/exe/js.php and expands
 * `DOKUWIKI:include` directives relative to the plugin's real directory, so the
 * script must not reference its own path and must work without the DOM being
 * parsed yet. This is what broke the first version of the editor preview.
 *
 * It also guards the NodeView contract with the prosemirror plugin:
 * `pluginNodeViews` is last-writer-wins, couleur must delegate foreign
 * plugins to any previously registered factory, and it must never return
 * `null` for a foreign `dwplugin_inline` node (that node type has no
 * schema-level toDOM, so prosemirror's own fallback would throw).
 *
 * Run with: npm test
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const scriptPath = resolve(root, 'script.js');

/** Replicates js_load() from DokuWiki's lib/exe/js.php. */
function expandIncludes(file, seen = new Set()) {
    let data = readFileSync(file, 'utf8');
    const pattern = /\/\*\s*DOKUWIKI:include(_once)?\s+([\w.\-_/]+)\s*\*\//;
    let match;
    while ((match = pattern.exec(data))) {
        let include = match[2];
        if (include[0] !== '/') include = `${dirname(file)}/${include}`;
        include = resolve(include);
        const content = seen.has(include) ? '' : readFileSync(include, 'utf8');
        seen.add(include);
        data = data.replace(match[0], () => content);
    }
    return data;
}

/** Minimal DOM good enough for the NodeViews. */
function fakeDocument() {
    const element = (tag) => ({
        tag,
        attrs: {},
        children: [],
        className: '',
        textContent: '',
        setAttribute(key, value) {
            this.attrs[key] = String(value);
        },
        appendChild(child) {
            this.children.push(child);
            return child;
        },
        get firstChild() {
            return this.children[0];
        },
        removeChild(child) {
            this.children.splice(this.children.indexOf(child), 1);
        },
        contains(node) {
            return this.children.includes(node) || node === this;
        },
        classList: {
            add: (cls) => (this.className += ' ' + cls),
            remove: (cls) => (this.className = this.className.replace(' ' + cls, ' ').replace(/  /g, ' ').trim()),
        },
    });
    return {
        createElement: element,
        createElementNS: (_ns, tag) => element(tag),
    };
}

/** Build a sandbox the way a browser would see the concatenated script. */
function runBundle(LANG = undefined) {
    const handlers = {};
    const jQuery = () => ({ on: (event, handler) => { (handlers[event] ??= []).push(handler); } });
    const document = fakeDocument();
    const window = { jQuery, location: { href: 'http://example.test/doku.php' } };
    window.window = window;
    const sandbox = { window, document, jQuery, console };
    sandbox.globalThis = window;

    // eslint-disable-next-line no-new-func
    new Function('window', 'document', 'jQuery', 'console', 'globalThis', 'LANG', expandIncludes(scriptPath))(
        sandbox.window, sandbox.document, sandbox.jQuery, sandbox.console, sandbox.globalThis, LANG,
    );

    // The prosemirror plugin creates window.Prosemirror once per page load;
    // re-running init() simulates the event firing again on the same
    // registry (load-time registration plus event, fastwiki re-enter, ...).
    let api = null;
    const init = () => {
        api ??= { pluginNodeViews: {} };
        window.Prosemirror = api;
        (handlers.PROSEMIRROR_API_INITIALIZED || []).forEach((handler) => handler());
        return api;
    };

    return { window, init };
}

test('include directives resolve relative to the plugin directory', () => {
    const bundle = expandIncludes(scriptPath);
    assert.doesNotMatch(bundle, /DOKUWIKI:include/);
    assert.match(bundle, /function parseBand/);
});

test('the concatenated script is valid and never touches the DOM on load', () => {
    // runBundle() would throw if the script queried elements at load time.
    assert.doesNotThrow(() => runBundle());
});

test('registers NodeViews when the editor announces its API', () => {
    const { init } = runBundle();
    const api = init();
    assert.equal(typeof api.pluginNodeViews.dwplugin_block, 'function');
    assert.equal(typeof api.pluginNodeViews.dwplugin_inline, 'function');
});

test('renders a couleur block as SVG and keeps the raw markup as content', () => {
    const { init } = runBundle();
    const api = init();
    const node = {
        type: 'dwplugin_block',
        attrs: { class: 'dwplugin', 'data-pluginname': 'couleur' },
        textContent: '<band:silver white #6B841A black white>',
    };

    const view = api.pluginNodeViews.dwplugin_block(node);
    const svg = view.dom.children[0].children[0];
    assert.equal(svg.tag, 'svg');
    assert.equal(svg.children.filter((child) => child.tag === 'rect').length, 4);
    assert.equal(svg.children.filter((child) => child.tag === 'line').length, 2);
    assert.ok(view.contentDOM, 'ProseMirror needs a contentDOM');
    // The contentDOM is the syntax element (no separate source span).
    assert.equal(view.contentDOM, view.dom.children[1]);
});

test('returns null for foreign block plugins so the default view renders', () => {
    // dwplugin_block has a schema-level toDOM, so null falls back to
    // prosemirror's default <pre class="dwplugin" ...>.
    const { init } = runBundle();
    const api = init();
    const other = { type: 'dwplugin_block', attrs: { 'data-pluginname': 'plugin_other' }, textContent: 'x' };
    assert.equal(api.pluginNodeViews.dwplugin_block(other), null);
});

test('render foreign inline plugins like the built-in PluginInlineView', () => {
    // dwplugin_inline has NO toDOM: returning null would throw inside
    // prosemirror's fallback, so foreign inline markup must be rendered.
    const { init } = runBundle();
    const api = init();
    const other = {
        type: 'dwplugin_inline',
        attrs: { class: 'dwplugin', 'data-pluginname': 'plugin_other' },
        textContent: 'x',
    };

    const view = api.pluginNodeViews.dwplugin_inline(other);
    assert.equal(view.dom.tag, 'code');
    assert.equal(view.dom.attrs.class, 'dwplugin');
    assert.equal(view.dom.attrs['data-pluginname'], 'plugin_other');
    assert.equal(view.contentDOM.tag, 'span');
    assert.equal(view.contentDOM, view.dom.children[0]);
});

test('delegates to NodeViews another plugin registered first', () => {
    const { init } = runBundle();
    const api = init();
    const foreignView = { dom: { tag: 'custom' } };
    api.pluginNodeViews.dwplugin_block = function () { return foreignView; };

    init(); // couleur re-registers and must wrap, not clobber

    const foreign = { type: 'dwplugin_block', attrs: { 'data-pluginname': 'other' }, textContent: 'x' };
    assert.equal(api.pluginNodeViews.dwplugin_block(foreign), foreignView);

    // couleur nodes are still ours.
    const couleur = { type: 'dwplugin_block', attrs: { 'data-pluginname': 'couleur' }, textContent: '<band red blue>' };
    const view = api.pluginNodeViews.dwplugin_block(couleur);
    assert.notEqual(view, foreignView);
    assert.equal(view.dom.children[0].children[0].tag, 'svg');
});

test('falls back to the replicated inline view when a foreign factory declines', () => {
    const { init } = runBundle();
    const api = init();
    api.pluginNodeViews.dwplugin_inline = function () { return null; };

    init(); // couleur re-registers and wraps the declining factory

    const foreign = {
        type: 'dwplugin_inline',
        attrs: { class: 'dwplugin', 'data-pluginname': 'plugin_other' },
        textContent: 'x',
    };
    const view = api.pluginNodeViews.dwplugin_inline(foreign);
    assert.equal(view.dom.tag, 'code');
    assert.equal(view.contentDOM.tag, 'span');
});

test('re-registering never chains onto its own wrapper', () => {
    const { init } = runBundle();
    init();
    init();
    const api = init(); // a third event must not wrap our own wrapper

    // If register() ever chained onto itself, this call would recurse until
    // the stack overflows instead of returning the default fallback.
    const other = { type: 'dwplugin_block', attrs: { 'data-pluginname': 'plugin_other' }, textContent: 'x' };
    assert.equal(api.pluginNodeViews.dwplugin_block(other), null);

    const inline = { type: 'dwplugin_inline', attrs: { class: 'dwplugin', 'data-pluginname': 'plugin_other' }, textContent: 'x' };
    assert.equal(api.pluginNodeViews.dwplugin_inline(inline).dom.tag, 'code');
});

test('shows a hint for invalid bands instead of throwing', () => {
    const { init } = runBundle();
    const api = init();
    const node = { type: 'dwplugin_block', attrs: { 'data-pluginname': 'couleur' }, textContent: '<band>' };

    const view = api.pluginNodeViews.dwplugin_block(node);
    assert.equal(view.dom.children[0].children[0].tag, 'em');
    // Without LANG.plugins.couleur the German fallback is shown.
    assert.equal(view.dom.children[0].children[0].textContent, 'Ungültiger <band>-Befehl');
});

test('uses the localised hint from LANG.plugins.couleur', () => {
    const LANG = { plugins: { couleur: { invalid_band: 'Invalid <band> tag' } } };
    const { init } = runBundle(LANG);
    const api = init();
    const node = { type: 'dwplugin_block', attrs: { 'data-pluginname': 'couleur' }, textContent: '<band>' };

    const view = api.pluginNodeViews.dwplugin_block(node);
    assert.equal(view.dom.children[0].children[0].textContent, 'Invalid <band> tag');
});

test('ignoreMutation ignores mutations outside contentDOM', () => {
    const { init } = runBundle();
    const api = init();
    const node = { type: 'dwplugin_block', attrs: { 'data-pluginname': 'couleur' }, textContent: '<band red blue>' };

    const view = api.pluginNodeViews.dwplugin_block(node);
    const contentDOM = view.contentDOM;

    // Mutation target is the contentDOM itself should return false
    assert.equal(view.ignoreMutation({ target: contentDOM }), false);
    // Mutation outside contentDOM should return true
    assert.equal(view.ignoreMutation({ target: view.dom }), true);
});
