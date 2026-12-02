/**
 * Tests for the editor preview model (bandModel.js).
 *
 * Run with: npm test  (or: node --test 'tests/js/*.test.js')
 */

import assert from 'node:assert/strict';
import test from 'node:test';

// bandModel.js is a classic script that publishes its API on globalThis, so it
// can be inlined into DokuWiki's js.php. Import it for its side effect.
await import('../../bandModel.js');

const { computeBars, formatNumber, parseBand, renderBandSvg, buildRawMarkup, PLUGIN_NAME } = globalThis;

/** Minimal document good enough for renderBandSvg(). */
function fakeDoc() {
    const makeElement = (tag) => ({
        tag,
        attrs: {},
        children: [],
        textContent: '',
        setAttribute(key, value) {
            this.attrs[key] = String(value);
        },
        appendChild(child) {
            this.children.push(child);
            return child;
        },
    });
    return { createElementNS: (_ns, tag) => makeElement(tag) };
}

test('plugin name matches prosemirror data-pluginname', () => {
    assert.equal(PLUGIN_NAME, 'couleur');
});

test('parses a band without percussion', () => {
    assert.deepEqual(parseBand('<band red blue>'), { perkussion: null, colors: ['red', 'blue'] });
});

test('parses a band with percussion', () => {
    assert.deepEqual(
        parseBand('<band:silver white #6B841A black white>'),
        { perkussion: 'silver', colors: ['white', '#6B841A', 'black', 'white'] },
    );
});

test('collapses repeated whitespace', () => {
    assert.deepEqual(parseBand('<band:red    white   blue>'), { perkussion: 'red', colors: ['white', 'blue'] });
});

test('rejects invalid tags', () => {
    for (const input of ['<band>', '<band:>', '<band red>', '<bandana>', 'plain text', '', '<band red blue']) {
        assert.equal(parseBand(input), null, `should reject: ${JSON.stringify(input)}`);
    }
});

test('allows at most 20 colors', () => {
    assert.notEqual(parseBand(`<band ${Array(20).fill('red').join(' ')}>`), null);
    assert.equal(parseBand(`<band ${Array(21).fill('red').join(' ')}>`), null);
});

test('keeps injection payloads as literal color values', () => {
    // A payload containing spaces is simply split into ordinary color tokens;
    // rendering then sets attributes only, so nothing can become markup.
    const band = parseBand("<band x' onload='alert(1) red blue>");
    assert.notEqual(band, null);
    assert.deepEqual(band.colors, ["x'", "onload='alert(1)", 'red', 'blue']);
});

test('rejects payloads that break the tag structure', () => {
    for (const input of [
        "<band:silver'/><script>alert(1)</script> red blue>",
        '<band red>blue>',
        '<band</band>',
    ]) {
        assert.equal(parseBand(input), null, `should reject: ${input}`);
    }
});

test('rejects tokens that are too long', () => {
    assert.equal(parseBand('<band ' + 'a'.repeat(33) + ' red>'), null);
    assert.equal(parseBand('<band:red ' + 'a'.repeat(33) + ' blue>'), null);
});

test('even bars for two and three colors', () => {
    assert.deepEqual(computeBars(['a', 'b']), [
        { y: 0, height: 100, color: 'a' },
        { y: 100, height: 100, color: 'b' },
    ]);
    // The last bar absorbs the 0.01 of accumulated rounding.
    assert.deepEqual(computeBars(['a', 'b', 'c']), [
        { y: 0, height: 66.67, color: 'a' },
        { y: 66.67, height: 66.67, color: 'b' },
        { y: 133.34, height: 66.66, color: 'c' },
    ]);
});

test('centered bars for more than three colors', () => {
    assert.deepEqual(computeBars(['a', 'b', 'c', 'd', 'e']), [
        { y: 0, height: 25, color: 'a' },
        { y: 25, height: 50, color: 'b' },
        { y: 75, height: 50, color: 'c' },
        { y: 125, height: 50, color: 'd' },
        { y: 175, height: 25, color: 'e' },
    ]);
});

test('bars fill the viewBox exactly for every color count', () => {
    // The last bar absorbs the accumulated rounding, so the band has no gap
    // and no overflow at the bottom edge for any color count.
    for (let count = 2; count <= 20; count++) {
        const bars = computeBars(Array.from({ length: count }, (_, i) => `c${i}`));
        const last = bars[bars.length - 1];
        assert.equal(formatNumber(last.y + last.height), '200', `${count} colors`);
    }
});

test('bar geometry matches syntax.php', () => {
    // Values captured from the PHP implementation; additionally verified
    // against live PHP output in tests/js/parity.test.js.
    assert.deepEqual(
        computeBars(['red', 'white', 'blue']).map((b) => [b.y, b.height]),
        [[0, 66.67], [66.67, 66.67], [133.34, 66.66]],
    );
    assert.deepEqual(
        computeBars(['white', '#6B841A', 'black', 'white']).map((b) => [b.y, b.height]),
        [[0, 33.34], [33.34, 66.67], [100.01, 66.67], [166.68, 33.32]],
    );
});

test('formatNumber avoids trailing zeros and negative zero', () => {
    assert.equal(formatNumber(100), '100');
    assert.equal(formatNumber(66.67), '66.67');
    assert.equal(formatNumber(-0), '0');
    assert.equal(formatNumber(0), '0');
});

test('buildRawMarkup canonicalizes like syntax.php', () => {
    assert.equal(buildRawMarkup({ perkussion: null, colors: ['red', 'blue'] }), '<band red blue>');
    assert.equal(buildRawMarkup({ perkussion: 'silver', colors: ['red', 'blue'] }), '<band:silver red blue>');
});

test('renderBandSvg exposes the band to screen readers', () => {
    const svg = renderBandSvg(
        { perkussion: 'silver', colors: ['white', 'black'] },
        'http://www.w3.org/2000/svg',
        fakeDoc(),
    );
    assert.equal(svg.attrs.role, 'img');
    const title = svg.children[0];
    assert.equal(title.tag, 'title');
    assert.equal(title.textContent, '<band:silver white black>');
});
