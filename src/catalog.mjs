// Source orchestration and canonical catalog ([VIT-4](../tickets/VIT-4.md), [VIT-13](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-13.md), [VIT-21](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-21.md)).
import {
  checkConfig,
  compose,
  inventoryIds,
  validate,
  schemas,
} from "./core.mjs";
import { context, loadDirectory, eligible } from "./sources.mjs";
import { attachDescriptions } from "./descriptions.mjs";
export async function loadCatalog(
  config,
  configURL,
  { fetcher, strict = false, onStatus = (_status) => {}, onDirectory = () => {} } = {},
) {
  checkConfig(config);
  const ctx = context(config, configURL, fetcher);
  if (config.catalogUrl) {
    const pointer = JSON.parse(await ctx.request(config.catalogUrl));
    if (pointer.items) return validate("catalog", pointer);
    if (pointer.version !== 1 || typeof pointer.catalogUrl !== "string")
      throw new Error("Invalid catalog pointer");
    const base = ctx.url(config.catalogUrl),
      target = new URL(pointer.catalogUrl, base);
    if (
      target.origin !== new URL(base).origin ||
      !target.pathname.startsWith(new URL(".", base).pathname)
    )
      throw new Error("Catalog pointer escapes release directory");
    const catalog = validate('catalog', JSON.parse(await ctx.request(target.href)));
    const extras = {};
    for (const [field, key] of [['suggestionsUrl', 'suggestionsUrl'], ['fullTextUrl', 'fullTextUrl'], ['browseUrl', 'browseUrl']]) {
      if (!pointer[field]) continue;
      const target = new URL(pointer[field], base);
      if (target.origin !== new URL(base).origin || !target.pathname.startsWith(new URL('.', base).pathname))
        throw new Error(`${field} pointer escapes release directory`);
      extras[key] = target.href;
    }
    return { ...catalog, ...extras };
  }
  const metadataSchema =
    typeof config.metadataSchema === "string"
      ? JSON.parse(await ctx.request(config.metadataSchema))
      : config.metadataSchema || schemas.metadata;
  const results = Object.create(null),
    diagnostics = [],
    required = new Set(inventoryIds(config.inventory));
  onStatus("Loading file lists…");
  await Promise.all(
    config.directorySources.map(async (source) => {
      try {
        const r = await loadDirectory(source, ctx);
        r.records = r.records.filter((r) => eligible(r.path, config));
        const valid = [];
        for (const record of r.records) {
          try {
            validate(
              metadataSchema,
              record.metadata || {},
              `metadata ${record.path}`,
            );
            valid.push(record);
          } catch (e) {
            if (required.has(source.id) || strict) throw e;
            diagnostics.push(`${source.id}: ${e.message}`);
          }
        }
        r.records = valid;
        results[source.id] = r;
        onDirectory(r);
        diagnostics.push(...r.diagnostics);
      } catch (e) {
        if (required.has(source.id) || strict)
          throw new Error(`${source.id}: ${e.message}`);
        diagnostics.push(`${source.id}: ${e.message}`);
      }
    }),
  );
  const items = compose(config.inventory, results, metadataSchema);
  onStatus(`Indexing descriptions for ${items.length} files…`);
  const described = await attachDescriptions(
    items,
    config.descriptionSources || [],
    ctx,
    { strict },
  );
  return validate("catalog", {
    version: 1,
    builtAt: new Date().toISOString(),
    items: described.items,
    diagnostics: [...diagnostics, ...described.diagnostics],
    sources: [
      ...config.directorySources.map((s) => ({
        id: s.id,
        state: results[s.id] ? "complete" : "failed",
        load: s.load || "live",
        ...(results[s.id] ? { retrievedAt: results[s.id].retrievedAt } : {}),
      })),
      ...described.sources,
    ],
  });
}
