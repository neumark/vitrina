// Canonical paths, schema validation and composition ([VIT-2](../tickets/VIT-2.md), [VIT-16](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-16.md), [VIT-17](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-17.md)).
import Ajv from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import configSchema from "../schemas/config.schema.json" with { type: "json" };
import metadataSchema from "../schemas/metadata.schema.json" with { type: "json" };
import directorySchema from "../schemas/directory.schema.json" with { type: "json" };
import descriptionSchema from "../schemas/descriptions.schema.json" with { type: "json" };
import snapshotSchema from "../schemas/snapshot.schema.json" with { type: "json" };
import catalogSchema from "../schemas/catalog.schema.json" with { type: "json" };
export const schemas = {
  config: configSchema,
  metadata: metadataSchema,
  directory: directorySchema,
  descriptions: descriptionSchema,
  snapshot: snapshotSchema,
  catalog: catalogSchema,
};
const ajv = new Ajv({ allErrors: true, strict: false });
addFormats(ajv);
const validators = new Map();
export function validate(schema, value, label = "data") {
  schema = typeof schema === "string" ? schemas[schema] : schema;
  const cacheKey = JSON.stringify(schema);
  if (!validators.has(cacheKey)) {
    if (schema.$id) ajv.removeSchema(schema.$id);
    validators.set(cacheKey, ajv.compile(schema));
  }
  const check = validators.get(cacheKey);
  if (!check(value))
    throw new Error(
      `${label}: ${check.errors.map((e) => `${e.instancePath || "/"} ${e.message}`).join("; ")}`,
    );
  return value;
}
export function key(path, base = "/") {
  if (typeof path !== "string" || !path || /[\\\u0000-\u001f]/u.test(path))
    throw new Error("Invalid file path");
  const full = path.startsWith("/")
    ? path
    : `${base.replace(/\/$/, "")}/${path}`;
  const parts = full.slice(1).split("/");
  if (parts.some((p) => !p || p === "." || p === ".."))
    throw new Error(`Noncanonical path: ${path}`);
  return "/" + parts.join("/");
}
export function directory(path) {
  return path === "/" ? "/" : key(path.replace(/\/$/, "")) + "/";
}
export function within(path, base) {
  return path.startsWith(directory(base));
}
export function fileURL(path, library) {
  path = key(path);
  const root = new URL(library);
  if (!root.pathname.endsWith("/"))
    throw new Error("libraryUrl must end with /");
  return new URL(
    path.slice(1).split("/").map(encodeURIComponent).join("/"),
    root,
  ).href;
}
export function urlKey(input, base, library) {
  const raw = String(input),
    root = new URL(library);
  if (/%2f|%5c/i.test(raw) || /[\\\u0000-\u001f]/u.test(raw))
    throw new Error("Unsafe URL path");
  // Resolve decoded segments before URL normalization, allowing internal parent
  // references while detecting a traversal above the configured library root.
  const absolute = /^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith("//");
  const pathPart = absolute
    ? new URL(raw, base).pathname
    : raw.split(/[?#]/)[0];
  const prefix = pathPart.startsWith("/") ? "" : new URL(".", base).pathname;
  const rootParts = root.pathname
    .split("/")
    .filter(Boolean)
    .map(decodeURIComponent);
  const stack = [];
  for (const segment of (prefix + pathPart).split("/")) {
    if (!segment) continue;
    const decoded = decodeURIComponent(segment);
    if (decoded === ".") continue;
    if (decoded === "..") {
      if (stack.length <= rootParts.length)
        throw new Error("URL escapes library");
      stack.pop();
    } else stack.push(decoded);
  }
  const url = new URL(raw, base);
  if (
    url.username ||
    url.password ||
    url.origin !== root.origin ||
    !url.pathname.startsWith(root.pathname)
  )
    throw new Error("URL outside library");
  const decoded = decodeURIComponent(url.pathname.slice(root.pathname.length));
  return decoded ? key(decoded.replace(/\/$/, "")) : "/";
}
// Resolve same-origin paths only at the runtime transport boundary.
export function resolveRuntimeConfig(config, configURL) {
  checkConfig(config);
  const resolved = {
    ...config,
    site: {
      ...config.site,
      url: config.site.basePath
        ? new URL('index.html', new URL(config.site.basePath, configURL)).href
        : config.site.url,
    },
    libraryUrl: new URL(config.libraryUrl, configURL).href,
  };
  return checkConfig(resolved);
}
export function checkConfig(config) {
  // Retire third-party sources before loading even a snapshot ([VIT-47](../tickets/VIT-47.md)).
  for (const field of ['directorySources', 'descriptionSources']) {
    const sources = config?.[field];
    if (!Array.isArray(sources)) continue;
    const index = sources.findIndex(s => ['sheet', 'docs'].includes(s?.type));
    if (index >= 0) throw new Error(`${field}[${index}]: migrate removed source to committed OKF Markdown and rebuild SQLite`);
  }
  validate("config", config, "config");
  if (config.site.url) {
    const site = new URL(config.site.url);
    if (!['http:', 'https:'].includes(site.protocol) || site.username || site.password)
      throw new Error('Invalid site URL');
  }
  const root = new URL(config.libraryUrl, "https://config.invalid/");
  if (
    !["http:", "https:"].includes(root.protocol) ||
    root.username ||
    root.password ||
    config.libraryUrl.startsWith('//') ||
    config.libraryUrl.split('/').some(part => part === '.' || part === '..') ||
    config.site.basePath?.split('/').some(part => part === '.' || part === '..') ||
    !root.pathname.endsWith("/")
  )
    throw new Error("Invalid libraryUrl");
  const all = [
    ...config.directorySources,
    ...(config.descriptionSources || []),
  ];
  const ids = new Set();
  for (const s of all) {
    if (ids.has(s.id)) throw new Error(`Duplicate source ${s.id}`);
    ids.add(s.id);
    if (s.load === "snapshot" && !s.snapshotUrl)
      throw new Error(`Missing snapshotUrl for ${s.id}`);
  }
  for (const source of config.directorySources) {
    if (!["apache", "json", "okf"].includes(source.type))
      throw new Error("Invalid directory source type");
    if (
      ["json", "okf"].includes(source.type) &&
      !source.url &&
      source.load !== "snapshot"
    )
      throw new Error("Source requires url");
  }
  for (const source of config.descriptionSources || []) {
    if (!["sidecar", "description-json", "okf"].includes(source.type))
      throw new Error("Invalid description source type");
    if (source.type !== "sidecar" && !source.url && source.load !== "snapshot")
      throw new Error("Description source requires url");
  }
  const dirs = new Set(config.directorySources.map((s) => s.id));
  function visit(e) {
    if (typeof e === "string") {
      if (!dirs.has(e)) throw new Error(`Unknown inventory source ${e}`);
    } else if (e.op === "union") {
      if (!e.sources.length) throw new Error("Empty union");
      e.sources.forEach(visit);
    } else {
      visit(e.base);
      e.enrich.forEach(visit);
    }
  }
  visit(config.inventory);
  const colors = config.site.colors || {};
  if ((colors.light || colors.dark) && (colors.background || colors.text || colors.accent))
    throw new Error('Use either per-mode or legacy colors');
  for (const color of Object.values(colors).flatMap(value => typeof value === 'object' ? Object.values(value) : [value]))
    if (!/^#[\da-f]{6}$/i.test(color))
      throw new Error("Colors must be six-digit hex");
  const luminance = hex => {
    const channel = [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255)
      .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return channel[0] * 0.2126 + channel[1] * 0.7152 + channel[2] * 0.0722;
  };
  const contrast = (a, b) => {
    const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (light + 0.05) / (dark + 0.05);
  };
  for (const mode of ['light', 'dark']) {
    const defaults = mode === 'light'
      ? { background: '#e9f0ee', text: '#12332d', accent: '#12332d' }
      : { background: '#0f1f1c', text: '#e6f0ed', accent: '#bfe3d8' };
    const overrides = colors.light || colors.dark ? colors[mode] || {} : mode === 'light' ? colors : {};
    const palette = { ...defaults, ...overrides };
    if (contrast(palette.background, palette.text) < 4.5 || contrast(palette.background, palette.accent) < 4.5)
      throw new Error(`Insufficient ${mode} theme contrast`);
  }
  return config;
}
export function inventoryIds(expr) {
  return typeof expr === "string"
    ? [expr]
    : expr.op === "union"
      ? expr.sources.flatMap(inventoryIds)
      : inventoryIds(expr.base);
}
export function compose(expr, results, schema = metadataSchema) {
  const merge = (a, b) => ({
    path: a.path,
    metadata: { ...a.metadata, ...b.metadata },
    provenance: { ...a.provenance, ...b.provenance },
  });
  function source(id) {
    const r = results[id];
    if (!r || !r.complete) throw new Error(`Incomplete source ${id}`);
    const m = new Map();
    for (const raw of r.records) {
      const p = key(raw.path);
      if (m.has(p)) throw new Error(`Duplicate path ${p} in ${id}`);
      const metadata = raw.metadata || {};
      m.set(p, {
        path: p,
        metadata: { ...metadata },
        provenance: Object.fromEntries(
          Object.keys(metadata).map((f) => [f, id]),
        ),
      });
    }
    return m;
  }
  function walk(e) {
    if (typeof e === "string") return source(e);
    if (e.op === "union") {
      const out = new Map();
      for (const part of e.sources)
        for (const [p, b] of walk(part))
          out.set(p, out.has(p) ? merge(out.get(p), b) : b);
      return out;
    }
    const out = walk(e.base);
    for (const id of e.enrich) {
      if (!results[id]?.complete) continue;
      for (const [p, b] of source(id))
        if (out.has(p)) out.set(p, merge(out.get(p), b));
    }
    return out;
  }
  const items = [...walk(expr).values()].sort((a, b) =>
    a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
  );
  for (const item of items)
    validate(schema, item.metadata, `metadata ${item.path}`);
  return items;
}
