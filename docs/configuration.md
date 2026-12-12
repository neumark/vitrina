# Configuration and source formats

`config.json` is validated against `schemas/config.schema.json`. All adapter kinds work with live loading or a source snapshot. `site.url` points to the installed app; `libraryUrl` points to the media root and must end with `/`. JSON configuration never contains credentials.

## File identity

The canonical key is a full library path, for example `/workshops/intro clip.mp4`. It is not a local filesystem path or URL. Case and literal characters are preserved. Put decoded paths into Sheets/JSON; links in Apache/OKF use URL encoding. A path `/a.mp4` with `libraryUrl: "https://host/library/"` resolves to `https://host/library/a.mp4`.

## Directory sources

Each source has a unique `id`, `type`, optional `load` (`live` by default), and `snapshotUrl` when loading a snapshot.

- **apache:** `url`, usually the library root. Vitrina walks included directory indexes. The page must be an Apache index, not a login form or custom landing page.
- **sheet:** `sheetId`, optional numeric-string `tabId`, `headerRow` (the number of header rows supplied to gviz; normally 1), `keyColumn` (default `filename`), and `columns`. Keys must be full paths; `relativeKeys: true` adapts legacy root-relative BJJ keys by adding `/`.
- **json:** `url` of a directory manifest. Child manifests are listed explicitly in `includes`.
- **okf:** `url` of an `index.md`. Directory links lead to child indexes; Markdown concept links can identify media through `resource`. Configure the same index as an `okf` description source to use concept bodies as descriptions.

Sheet mapping example:

```json
{
  "id": "sheet", "type": "sheet", "sheetId": "PUBLIC_SHEET_ID",
  "tabId": "0", "keyColumn": "filename",
  "columns": {
    "lesson": {"field": "title", "type": "string"},
    "topics": {"field": "tags", "type": "list", "separator": ","},
    "recorded": {"field": "date", "type": "date"}
  }
}
```

Converters: `string`, `number`, `boolean` (true/false), `date`, `list`, and `json`. Null/absent cells are omitted. Use a JSON cell containing `null` with a `json` mapping to explicitly clear a nullable field. Unknown columns are ignored. Duplicate paths are diagnosed rather than silently choosing a row.

Directory manifest example, stored at the library root:

```json
{
  "version": 1,
  "basePath": "/",
  "files": [{"path": "intro.mp4", "metadata": {"title": "Introduction"}}],
  "includes": ["workshops/files.json"]
}
```

`workshops/files.json` declares `basePath: "/workshops/"`; its records may use relative `part-one.mp4` or full `/workshops/part-one.mp4` paths. Files must stay in the declared subtree. A manifest stored in a child directory cannot claim files above that directory. Use a source snapshot if storing a normalized whole-library inventory under the app's `data/` directory. Missing explicit includes, cycles and conflicting duplicates invalidate that inventory source.

## Metadata schema and presentation

`metadataSchema` is either an inline JSON Schema object or the URL of a schema. Omit it to use `schemas/metadata.schema.json`. It applies to each record's `metadata` object, not its required protocol `path`.

```json
{
  "metadataSchema": {
    "type": "object",
    "properties": {"lesson": {"type": "string"}, "level": {"type": "string"}},
    "additionalProperties": false
  },
  "display": {"title": "lesson", "filters": ["level"], "sort": "lesson"}
}
```

Missing title mappings fall back to the filename. A required metadata property also applies to bare inventory files; leave fields optional if files without enrichment must be accepted. Unknown properties follow `additionalProperties` in your schema. Custom schemas must be self-contained (internal `$defs`/`$ref` are supported; Vitrina does not fetch arbitrary external schema references).

Composition accepts source IDs, `{"op":"union","sources":[...]}`, and `{"op":"join","base":...,"enrich":["id"]}`. Expressions can nest. Later metadata fields win. Missing fields preserve prior values; explicit nulls/empty arrays follow schema semantics. File identity is never overwritten. Invalid merged metadata fails validation with its path and field.

## Description sources

- **docs:** `url` of the published Google Doc, optional `headingLevel` (default 2), `tabName` and `relativeKeys`. A heading's entire text is a file path; following content belongs to it until a same/higher heading or new tab. `tabName` selects a published tab by its visible title. Public edit sharing alone is not the same as publishing a Doc.
- **sidecar:** `suffixes`, ordered (default `.md`, `.html`, `.txt`). `video.mp4.md` describes `video.mp4`. To use MDX, include `.mdx`. Optional sidecars may be probed; absent files are normal.
- **description-json:** `url` of a description manifest.
- **okf:** `url` of an OKF index; concept bodies describe their media resources.

```json
{
  "version": 1,
  "basePath": "/",
  "descriptions": [
    {"path": "intro.mp4", "format": "md", "content": "## Introduction\n\nDetailed notes."},
    {"path": "audio.wav", "format": "html", "url": "audio.wav.html"}
  ],
  "includes": []
}
```

`format` is `md`, `mdx`, `html` or `txt`. Exactly one of `content`/`url` is required in a source manifest. A normalized snapshot can retain both loaded content and its original URL, so relative links still resolve correctly. Referenced descriptions are resolved relative to the manifest. JSON Schema: `schemas/descriptions.schema.json`.

HTML and rendered Markdown are sanitized. MDX supports Markdown plus `<Callout>…</Callout>` and `<Details>…</Details>` with no props; use `<summary>` inside Details. Imports, exports, expressions and arbitrary components are rejected. This is intentionally a small declarative subset, not a JavaScript compiler.

## Theme, scope and limits

`site.colors` accepts six-digit hex `background`, `text`, and `accent`. `display` controls title/summary/tags fields, filter fields and ascending sort field. Text, links and metadata are escaped before display.

`extensions` overrides allowed media extensions (lowercase, without dots). `exclude` contains library paths or directory prefixes. Hidden paths and `/vitrina/` are excluded by default. Choose a separate excluded path if installing the app elsewhere.

To browse `.ged` files, include `"ged"` in `extensions`, keeping any other formats the library uses. Opening one shows an interactive family tree with name search, partners, ancestors and descendants. The viewer reads GEDCOM 5.x and 7 text in UTF-8, ASCII or BOM-marked UTF-16 (up to 16 MiB). For ANSEL exports, re-export in UTF-8. GEDZIP archives and linked media are not rendered.

The browser fetches GEDCOM only when the file is opened, and people and relationships do not enter the library search index. For a `libraryUrl` on a different origin, that origin must allow the viewer's origin via CORS for the preview to load. Open and Download remain available if previewing fails.

`limits` can override `concurrency`, `depth`, `directories`, `records`, `bytes`, `timeoutMs`, `retries`. Defaults are documented in the spec. Inventory limits cause an incomplete-source error, never a silently truncated library. Description indexing completes before search is presented as complete.

`catalogUrl` bypasses live sources and reads a complete baked catalog or a release pointer. Schemas: `catalog.schema.json`, `catalog-pointer.schema.json`, `snapshot.schema.json`.
