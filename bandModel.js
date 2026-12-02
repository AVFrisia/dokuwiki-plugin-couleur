/**
 * Pure helper functions for the couleur plugin's editor preview.
 *
 * Written as a classic script so DokuWiki can inline it into lib/exe/js.php via
 * the bandModel.js include in script.js. It also exposes its API on globalThis
 * for the Node test runner.
 * No DOM or DokuWiki globals are touched, so the geometry can be compared with
 * `syntax.php` directly.
 *
 * @license GPL 2 http://www.gnu.org/licenses/gpl-2.0.html
 */
(function (exports) {
    'use strict';

    /** Matches prosemirror's `data-pluginname` for this plugin. */
    const PLUGIN_NAME = 'couleur';

    const WIDTH = 300;
    const HEIGHT = 200;
    const MIN_COLORS = 2;
    const MAX_COLORS = 20;
    const MAX_TOKEN_LENGTH = 32;

    /**
     * Same matcher as `connectTo()` in syntax.php.
     */
    const BAND_RE = /^<band(?::[^ >]*)?(?:\s+[^ >]+)*\s*>$/;

    /**
     * Parse `<band:PERCUSSION COLOR1 ... COLORN>`.
     *
     * @param {string} text raw markup as stored in the editor
     * @returns {{perkussion: string|null, colors: string[]}|null} null when invalid
     */
    function parseBand(text) {
        if (typeof text !== 'string') return null;

        const inner = text.trim();
        if (!BAND_RE.test(inner)) return null;

        const args = inner.slice(5, -1).trim().split(/\s+/).filter((arg) => arg !== '');
        if (args.length === 0) return null;

        let perkussion = null;
        if (args[0].startsWith(':')) {
            perkussion = args.shift().replace(/^:+/, '') || null;
        }

        if (args.length < MIN_COLORS || args.length > MAX_COLORS) return null;

        const tokens = perkussion === null ? args : args.concat([perkussion]);
        for (const token of tokens) {
            if (token.length > MAX_TOKEN_LENGTH) return null;
        }

        return { perkussion: perkussion, colors: args };
    }

    /**
     * Round to two decimals like PHP's round() in syntax.php.
     *
     * @param {number} value
     * @returns {number}
     */
    function round2(value) {
        return Math.round(value * 100) / 100;
    }

    /**
     * Format a number without trailing zeros, matching `formatNumber()`.
     *
     * @param {number} value
     * @returns {string}
     */
    function formatNumber(value) {
        let rounded = round2(value);
        if (Object.is(rounded, -0)) rounded = 0;
        return String(rounded);
    }

    /**
     * Compute bar rectangles. The last bar absorbs the accumulated rounding
     * so the band always covers the whole height without overflow, mirroring
     * renderEvenBars()/renderCenteredBars() in syntax.php.
     *
     * @param {string[]} colors
     * @returns {Array<{y: number, height: number, color: string}>}
     */
    function computeBars(colors) {
        const count = colors.length;
        const bars = [];

        if (count > 3) {
            const barHeight = round2(HEIGHT / (count - 1));
            let y = 0;
            colors.forEach((color, index) => {
                const isLast = index === count - 1;
                const isOutermost = index === 0 || isLast;
                let height = isOutermost ? round2(barHeight / 2) : barHeight;
                if (isLast) height = round2(HEIGHT - y);
                bars.push({ y, height, color });
                y = round2(y + height);
            });
            return bars;
        }

        const barHeight = round2(HEIGHT / count);
        colors.forEach((color, index) => {
            const y = round2(index * barHeight);
            const isLast = index === count - 1;
            const height = isLast ? round2(HEIGHT - y) : barHeight;
            bars.push({ y, height, color });
        });
        return bars;
    }

    /**
     * Build the canonical raw markup for a band, mirroring buildRaw() in
     * syntax.php.
     *
     * @param {{perkussion: string|null, colors: string[]}} band
     * @returns {string}
     */
    function buildRawMarkup(band) {
        const colors = band.colors.join(' ');
        return band.perkussion !== null ?
            `<band:${band.perkussion} ${colors}>` :
            `<band ${colors}>`;
    }

    /**
     * Render the band as an SVG element.
     *
     * All values are set via `setAttribute()`, never via HTML strings, so no
     * value can inject markup regardless of its content.
     *
     * @param {{perkussion: string|null, colors: string[]}} band
     * @param {string} svgNamespace
     * @param {Document} doc
     * @returns {SVGElement}
     */
    function renderBandSvg(band, svgNamespace, doc) {
        const svg = doc.createElementNS(svgNamespace, 'svg');
        svg.setAttribute('xmlns', svgNamespace);
        svg.setAttribute('viewBox', `0 0 ${WIDTH} ${HEIGHT}`);
        svg.setAttribute('role', 'img');
        svg.setAttribute('style', 'height: auto; width: auto; max-width: 128px;'
            + ' box-shadow: rgba(0, 0, 0, 0.25) 0px 0px 8px;'
            + ' margin: 1em auto; display: block;');

        // Mirrors the accessibility <title> of the server-rendered SVG.
        const title = doc.createElementNS(svgNamespace, 'title');
        title.textContent = buildRawMarkup(band);
        svg.appendChild(title);

        computeBars(band.colors).forEach((bar) => {
            const rect = doc.createElementNS(svgNamespace, 'rect');
            rect.setAttribute('x', '0');
            rect.setAttribute('y', formatNumber(bar.y));
            rect.setAttribute('width', String(WIDTH));
            rect.setAttribute('height', formatNumber(bar.height));
            rect.setAttribute('fill', bar.color);
            svg.appendChild(rect);
        });

        if (band.perkussion !== null) {
            ['2%', '98%'].forEach((y) => {
                const line = doc.createElementNS(svgNamespace, 'line');
                line.setAttribute('x1', '0');
                line.setAttribute('y1', y);
                line.setAttribute('x2', '100%');
                line.setAttribute('y2', y);
                line.setAttribute('stroke', band.perkussion);
                line.setAttribute('stroke-linecap', 'round');
                line.setAttribute('stroke-width', '4');
                line.setAttribute('stroke-dasharray', '8');
                line.setAttribute('stroke-dashoffset', '6px');
                line.setAttribute('style', 'filter: drop-shadow(0px 0px 1px rgba(0, 0, 0, .5));');
                svg.appendChild(line);
            });
        }

        return svg;
    }

    exports.PLUGIN_NAME = PLUGIN_NAME;
    exports.WIDTH = WIDTH;
    exports.HEIGHT = HEIGHT;
    exports.MIN_COLORS = MIN_COLORS;
    exports.MAX_COLORS = MAX_COLORS;
    exports.parseBand = parseBand;
    exports.formatNumber = formatNumber;
    exports.computeBars = computeBars;
    exports.buildRawMarkup = buildRawMarkup;
    exports.renderBandSvg = renderBandSvg;
}(typeof globalThis !== 'undefined' ? globalThis : this));
