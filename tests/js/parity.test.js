/**
 * Cross-checks the editor preview model (bandModel.js) against the real
 * PHP rendering (syntax.php) for every allowed color count.
 *
 * tests/parity-dump.php renders each band through the actual plugin and
 * this test asserts that bandModel.js produces identical canonical markup
 * and identical y/height attribute strings. Skips when no PHP CLI is
 * available (the CI JavaScript job installs PHP so the check always runs
 * there).
 *
 * Run with: npm test  (or: node --test 'tests/js/*.test.js')
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

await import('../../bandModel.js');

const { computeBars, formatNumber, parseBand, buildRawMarkup } = globalThis;

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const dumpScript = resolve(root, 'tests/parity-dump.php');

const php = spawnSync('php', [dumpScript], { encoding: 'utf8' });

if (php.error) {
    test('band geometry parity between PHP and JS', { skip: 'php CLI not available' }, () => {});
} else {
    test('band geometry parity between PHP and JS for every color count', () => {
        assert.equal(php.status, 0, `parity-dump.php failed: ${php.stderr}`);
        assert.doesNotThrow(() => JSON.parse(php.stdout), 'parity-dump.php emitted invalid JSON');
        const fixture = JSON.parse(php.stdout);

        assert.ok(Object.keys(fixture).length >= 19, 'expected all color counts plus a percussion case');

        for (const [key, expected] of Object.entries(fixture)) {
            const band = parseBand(expected.raw);
            assert.notEqual(band, null, `parseBand rejected PHP markup: ${expected.raw}`);

            const bars = computeBars(band.colors).map((b) => [formatNumber(b.y), formatNumber(b.height)]);
            assert.deepEqual(bars, expected.bars, `${key}: bar geometry differs from syntax.php`);

            assert.equal(buildRawMarkup(band), expected.raw, `${key}: canonical markup differs`);
        }
    });
}
