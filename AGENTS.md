# AGENTS.md

DokuWiki syntax plugin that renders SVG ribbons/flags of European student
fraternities. The entire plugin is `syntax.php`; it emits inline SVG for the
`<band:PERCUSSION COLOR1 ... COLORN>` markup (see README). Error messages come
from `lang/`.

## Naming — do not "fix" without understanding

- The plugin **base is `couleur`** (`base` line in `plugin.info.txt`, class
  `syntax_plugin_couleur`). DokuWiki derives the class name from `base`, not
  from the directory or repo name.
- The repo is named `dokuwiki-plugin-fahne`, the dokuwiki.org page is
  `plugin:fahne`, but the base stays `couleur`. Renaming `base` or the class
  without coordinating all three breaks plugin loading.
- The markup tag is `band`, neither `couleur` nor `fahne`
  (`connectTo()` in syntax.php; the pattern matches `<band…>` only and
  deliberately does not match lookalikes such as `<bandana>`).
- The GitHub remote still points at the old name
  `AVFrisia/dokuwiki-plugin-couleur`.

## Verification

- `composer check` runs lint (`php -l` on syntax.php and
  tests/parity-dump.php), PHPUnit and PHPStan
  (level max). Needs PHP >= 8.2.
- Tests use minimal DokuWiki stubs in `tests/stubs.php`; no DokuWiki
  install is required. CI runs lint, tests and PHPStan on PHP 8.2–8.5, see
  `.github/workflows/ci.yml`.
- `tests/js/parity.test.js` cross-checks the bar geometry of
  `bandModel.js` against `tests/parity-dump.php` (live PHP output) for
  every color count; it skips when no PHP CLI is on the PATH. Change
  geometry always in both implementations at once.
- Output is a visual SVG; for visual checks render the tag in a real
  DokuWiki instance (e.g. the `dokuwiki/dokuwiki` Docker image with the repo
  mounted into `conf/plugins/`).

## Coding conventions

- 4-space indentation throughout `syntax.php`.
- User-facing error messages use the language files in `lang/`; German
  (`lang/de`) is the primary language, English (`lang/en`) is the fallback.
- Never interpolate colors/percussion into the SVG without
  `escapeAttribute()` — the markup is user-supplied.

## Editor preview (`script.js`, `bandModel.js`)

- DokuWiki concatenates plugin `script.js` into `lib/exe/js.php` and loads it in
  the `<head>`. Do not query DOM elements at load time (the body is not parsed
  yet) and do not `import()` files by path — the plugin directory may be named
  anything (e.g. a git clone). Use `/* DOKUWIKI:include */` instead.
- `window.Prosemirror` only exists after the prosemirror plugin initialises; it
  signals that with the `PROSEMIRROR_API_INITIALIZED` event (a jQuery event,
  fired once per page load — the registry is not recreated per editor start).
- The prosemirror plugin lives at `cosmocode/dokuwiki-plugin-prosemirror`.
  Its `pluginNodeViews` is a last-writer-wins object shared by *all* syntax
  plugins: `register()` wraps whatever factory is already registered and
  delegates foreign plugins to it instead of clobbering it. Repeated
  registrations must not chain couleur onto its own wrapper (that is what
  the `couleurPrevious` tag in the wrappers is for).
- `dwplugin_block` has a schema-level `toDOM`, so returning `null` from its
  factory falls back to the prosemirror default (`<pre class="dwplugin">`).
  `dwplugin_inline` has **no** `toDOM` — returning `null` there throws inside
  prosemirror's fallback renderer. Foreign inline markup is replicated with
  `createInlineView()` (a `<code><span>…</span></code>` like prosemirror's
  own `PluginInlineView`).
- Der contentDOM des couleur-NodeViews ist der sichtbare, editierbare
  `<code class="plugin_couleur__syntax">` mit dem Rohtext; die SVG-Vorschau
  aktualisiert sich live. Nicht auf eine versteckte source-DOM-Struktur „reparieren“.
- Editor-visible strings live in `$lang['js']` in `lang/*/lang.php`; DokuWiki
  exports them as `LANG.plugins.couleur` in `lib/exe/js.php`. Beware: js.php
  does not include plugin lang files in its cache key, so bump `script.js`
  (or purge the JS cache) after changing a `$lang['js']` string. The PHP
  `error_*` strings may contain HTML entities; the `js` strings are literal
  text shown through `textContent`.
- `tests/js/script.test.js` guards these constraints (include expansion, no
  DOM access on load, NodeView registration, delegation to other plugins' views,
  the no-null inline contract, idempotent re-registration).

## DokuWiki conventions that look wrong but are not

- `getType()` returns `'substition'` — the typo is part of DokuWiki's
  documented type list. Do not "fix" it to `substitution`.
- `render()` must return `false` for non-`xhtml` modes; keep that guard.
- `plugin.info.txt` is `key<spaces>value` lines; update its `date` field when
  shipping changes.

## Other gotchas

- The license is GPLv2 everywhere (`LICENSE` full text, README notice, and the
  `syntax.php` `@license` docblock). Keep all three consistent when editing
  headers.
- `plugin.info.txt` `desc` is in German; the README is in German too (with
  English error-message fallback in `lang/en`).
