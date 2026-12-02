<?php

declare(strict_types=1);

/**
 * CLI helper for tests/js/parity.test.js.
 *
 * Renders a <band> tag for every allowed color count (plus one with a
 * percussion) through the real plugin and dumps the emitted geometry and
 * canonical markup as JSON, so the Node test can assert that bandModel.js
 * produces byte-identical output.
 */

require __DIR__ . '/bootstrap.php';

/**
 * @return array{raw: string, bars: array<int, array{0: string, 1: string}>}
 */
function dumpBand(syntax_plugin_couleur $plugin, Doku_Handler $handler, Doku_Renderer $renderer, string $match): array
{
    $data = $plugin->handle($match, 1, 0, $handler);
    if (isset($data['error'])) {
        fwrite(STDERR, "unexpected error for {$match}\n");
        exit(1);
    }

    $renderer->doc = '';
    if (!$plugin->render('xhtml', $renderer, $data)) {
        fwrite(STDERR, "render failed for {$match}\n");
        exit(1);
    }

    preg_match_all("/<rect x='0' y='([^']*)' width='\d+' height='([^']*)'/", $renderer->doc, $m, PREG_SET_ORDER);
    preg_match('/<title>(.*?)<\/title>/', $renderer->doc, $title);

    return [
        'raw' => html_entity_decode($title[1] ?? '', ENT_QUOTES | ENT_XML1, 'UTF-8'),
        'bars' => array_map(static fn (array $rect): array => [$rect[1], $rect[2]], $m),
    ];
}

$plugin = new syntax_plugin_couleur();
$handler = new Doku_Handler();
$renderer = new Doku_Renderer();

$out = [];
for ($count = 2; $count <= 20; $count++) {
    $colors = [];
    for ($i = 0; $i < $count; $i++) {
        $colors[] = "c{$i}";
    }
    $out["count-{$count}"] = dumpBand($plugin, $handler, $renderer, '<band ' . implode(' ', $colors) . '>');
}
$out['with-percussion'] = dumpBand($plugin, $handler, $renderer, '<band:silver c0 c1 c2>');

echo json_encode($out, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE), PHP_EOL;
