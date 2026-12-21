# Configuration and source formats

`config.json` is validated against `schemas/config.schema.json`. Published catalogs always use committed OKF and physical inventory. `site.url` points to the installed app; `libraryUrl` points to the media root and must end with `/`. JSON configuration never contains credentials.

## Operator storage

For Storage Box, use the [key-only SSH transport](setup.md#storage-box-ssh)
in `.vitrina/operator.json`. The subaccount is the root for both rsync
and SFTP. No WebDAV operator credentials are needed. Keep this override,
the key and `.vitrina/` archives out of Git and browser assets.

## File identity

The canonical key is a full library path, for example `/workshops/intro clip.mp4`. It is not a local filesystem path or URL. Case and literal characters are preserved. Put decoded paths into JSON; links in Apache/OKF use URL encoding. A path `/a.mp4` with `libraryUrl: "https://host/library/"` resolves to `https://host/library/a.mp4`.

## Directory sources

Configure `directorySources: [{"id":"storage","type":"apache","url":"/"}]` and `inventory: "storage"` for the library root. The viewer consults only the current physical folder and incoming queue after starting the SQLite view. Omit `uploads` (default off) unless the [hosting and migration checks](incoming.md) pass. Diagnostic CLI adapters for JSON and OKF are not viewer data sources.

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

## Descriptions

Commit `library/index.md` and linked OKF concept Markdown. Set `resource` to the encoded media path relative to the concept; `title`, `description` and `tags` supply display fields. Markdown bodies and adjacent `clip.mp4.md` descriptions are sanitized and aggregated into SQLite. Optional `fullText.transcripts` includes timed passages below the Transcript heading. There is no runtime metadata fetch.

## Theme, scope and limits

`site.colors` accepts six-digit hex `background`, `text`, and `accent`. It is optional: without it the viewer uses its built-in light and dark palettes. `display` controls title/summary/tags fields, filter fields and ascending sort field. Text, links and metadata are escaped before display.

`extensions` overrides allowed media extensions (lowercase, without dots). `exclude` contains library paths or directory prefixes. Hidden paths and `/vitrina/` are excluded by default. Choose a separate excluded path if installing the app elsewhere.

To browse `.ged` files, include `"ged"` in `extensions`, keeping any other formats the library uses. Opening one shows an interactive family tree with name search, partners, ancestors and descendants. The viewer reads GEDCOM 5.x and 7 text in UTF-8, ASCII or BOM-marked UTF-16 (up to 16 MiB). For ANSEL exports, re-export in UTF-8. GEDZIP archives and linked media are not rendered.

The browser fetches GEDCOM only when the file is opened, and people and relationships do not enter the library search index. For a `libraryUrl` on a different origin, that origin must allow the viewer's origin via CORS for the preview to load. Open and Download remain available if previewing fails.

`limits` can override `concurrency`, `depth`, `directories`, `records`, `bytes`, `timeoutMs`, `retries`. Defaults are documented in the spec. Inventory limits cause an incomplete-source error, never a silently truncated library. Description indexing completes before search is presented as complete.

`catalogUrl` bypasses live sources and reads a complete baked catalog or a release pointer. Schemas: `catalog.schema.json`, `catalog-pointer.schema.json`, `snapshot.schema.json`.

## Display case

Run `npm run admin` in the instance directory. Choose **Opening collection** from the prepared catalog and click **Save selection**. The setting is stored as `site.caseCollection` in `config.json`, using the full folder path, for example `"/albums/summer/"`. **Automatic** removes the setting. If a folder disappears, the viewer falls back to its usual selection. Visitors can still choose **Show me something else**.

Use **Project and publishing** to prepare the viewer and catalog and review activation. Saving alone does not publish. The pinned viewer must support `site.caseCollection`.
