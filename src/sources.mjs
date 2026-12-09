// Directory adapters and bounded transport ([VIT-3](../tickets/VIT-3.md)).
import { parseHTML } from "./dom.mjs";
export { parseHTML } from "./dom.mjs";
import { marked } from "marked";
import { parseDocument } from "yaml";
import {
  key,
  directory,
  within,
  urlKey,
  fileURL,
  validate,
  schemas,
} from "./core.mjs";
export const defaults = {
  concurrency: 4,
  depth: 8,
  directories: 1000,
  records: 50000,
  bytes: 10485760,
  timeoutMs: 20000,
  retries: 2,
};
export function context(config, configURL, fetcher = globalThis.fetch) {
  const limits = { ...defaults, ...config.limits },
    pending = new Map();
  let requests = 0;
  async function request(url, optional = false) {
    url = new URL(url, configURL).href;
    if (!["http:", "https:"].includes(new URL(url).protocol))
      throw new Error("Unsupported request protocol");
    if (!pending.has(url))
      pending.set(
        url,
        (async () => {
          for (let attempt = 0; ; attempt++) {
            requests++;
            let r;
            try {
              r = await fetcher(url, {
                signal: AbortSignal.timeout(limits.timeoutMs),
                credentials: "same-origin",
                cache: "no-cache",
              });
            } catch (e) {
              if (attempt >= limits.retries)
                throw new Error("Network request failed");
              await new Promise((r) => setTimeout(r, 100 * 2 ** attempt));
              continue;
            }
            if (r.status === 404) return null;
            if (
              (r.status === 429 || r.status >= 500) &&
              attempt < limits.retries
            ) {
              const delay = Number(r.headers.get("retry-after"));
              await new Promise((r) =>
                setTimeout(
                  r,
                  Math.min(
                    Number.isFinite(delay) && delay > 0
                      ? delay * 1000
                      : 100 * 2 ** attempt,
                    5000,
                  ),
                ),
              );
              continue;
            }
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            if (Number(r.headers.get("content-length")) > limits.bytes)
              throw new Error("Response exceeds byte limit");
            const reader = r.body?.getReader();
            if (!reader) return await r.text();
            let total = 0;
            const chunks = [];
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              total += value.length;
              if (total > limits.bytes) {
                await reader.cancel();
                throw new Error("Response exceeds byte limit");
              }
              chunks.push(value);
            }
            const joined = new Uint8Array(total);
            let offset = 0;
            for (const c of chunks) {
              joined.set(c, offset);
              offset += c.length;
            }
            return new TextDecoder().decode(joined);
          }
        })(),
      );
    const text = await pending.get(url);
    if (text === null && !optional) throw new Error("HTTP 404");
    return text;
  }
  return {
    config,
    configURL,
    limits,
    request,
    get requests() {
      return requests;
    },
    url: (v) => new URL(v, configURL).href,
  };
}
const mediaExt = [
  "mp4",
  "webm",
  "mov",
  "mp3",
  "m4a",
  "ogg",
  "wav",
  "jpg",
  "jpeg",
  "png",
  "webp",
  "gif",
  "avif",
  "pdf",
];
export function excluded(path, config) {
  return (
    path.split("/").some((s) => s.startsWith(".")) ||
    ["/vitrina/", ...(config.exclude || [])].some(
      (p) =>
        path === p.replace(/\/$/, "") ||
        path.startsWith(p.endsWith("/") ? p : p + "/"),
    )
  );
}
export function eligible(path, config) {
  return (
    !excluded(path, config) &&
    (config.extensions || mediaExt).includes(
      path.split(".").pop().toLowerCase(),
    )
  );
}
export function frontmatter(text) {
  if (!text.startsWith("---\n") && !text.startsWith("---\r\n"))
    return { data: {}, body: text };
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!match) throw new Error("Invalid frontmatter");
  const doc = parseDocument(match[1], { uniqueKeys: true });
  if (doc.errors.length) throw new Error("Invalid YAML frontmatter");
  const data = doc.toJS({ maxAliasCount: 20 });
  if (!data || Array.isArray(data) || typeof data !== "object")
    throw new Error("Frontmatter must be a mapping");
  return { data, body: text.slice(match[0].length) };
}
function recordsResult(id, records, extras = {}) {
  return {
    sourceId: id,
    complete: true,
    retrievedAt: new Date().toISOString(),
    records,
    diagnostics: [],
    ...extras,
  };
}
function unique(records, limit) {
  const seen = new Set();
  for (const r of records) {
    if (seen.has(r.path)) throw new Error(`Duplicate record ${r.path}`);
    seen.add(r.path);
  }
  if (records.length > limit) throw new Error("Record limit exceeded");
  return records;
}
export async function apache(source, ctx) {
  const root = ctx.url(source.url || ctx.config.libraryUrl),
    library = ctx.config.libraryUrl;
  urlKey(root, root, library);
  const seen = new Set();
  let queue = [{ url: root, depth: 0 }],
    records = [],
    files = [];
  while (queue.length) {
    const batch = queue.splice(0, ctx.limits.concurrency);
    const children = await Promise.all(
      batch.map(async ({ url, depth }) => {
        if (seen.has(url)) return [];
        seen.add(url);
        if (depth > ctx.limits.depth || seen.size > ctx.limits.directories)
          throw new Error("Directory traversal limit exceeded");
        const doc = parseHTML(await ctx.request(url));
        if (
          !/Index of\s/i.test(
            doc.querySelector("title")?.textContent ||
              doc.querySelector("h1")?.textContent ||
              "",
          )
        )
          throw new Error("Not an Apache directory index");
        const next = [];
        for (const a of doc.querySelectorAll("a[href]")) {
          const href = a.getAttribute("href");
          if (
            !href ||
            href.startsWith("?") ||
            href.startsWith("#") ||
            href === "../" ||
            href.includes("?") ||
            href.includes("#")
          )
            continue;
          let p, u;
          try {
            u = new URL(href, url);
            p = urlKey(href, url, library);
          } catch {
            continue;
          }
          if (p === "/" || excluded(p, ctx.config)) continue;
          if (u.pathname.endsWith("/")) {
            if (!seen.has(u.href)) next.push({ url: u.href, depth: depth + 1 });
          } else {
            files.push(p);
            if (eligible(p, ctx.config))
              records.push({ path: p, metadata: {} });
          }
        }
        return next;
      }),
    );
    queue.push(...children.flat());
    if (records.length > ctx.limits.records)
      throw new Error("Record limit exceeded");
  }
  return recordsResult(source.id, unique(records, ctx.limits.records), {
    files: [...new Set(files)],
  });
}
export async function manifests(source, ctx, kind = "directory") {
  const records = [],
    seen = new Set(),
    active = new Set();
  async function visit(url, parent = "/", depth = 0) {
    url = ctx.url(url);
    if (active.has(url)) throw new Error("Manifest cycle");
    if (seen.has(url)) return;
    if (depth > ctx.limits.depth || seen.size >= ctx.limits.directories)
      throw new Error("Manifest traversal limit exceeded");
    // Manifest files themselves must remain inside the library and their parent's subtree.
    const manifestKey = urlKey(url, url, ctx.config.libraryUrl);
    if (!within(manifestKey, parent))
      throw new Error("Manifest escapes subtree");
    seen.add(url);
    active.add(url);
    const data = validate(kind, JSON.parse(await ctx.request(url)));
    const base = directory(data.basePath);
    const ownDirectory = manifestKey.slice(0, manifestKey.lastIndexOf("/") + 1);
    if (!base.startsWith(directory(parent)) || !base.startsWith(ownDirectory))
      throw new Error("Manifest base escapes subtree");
    for (const raw of data[kind === "directory" ? "files" : "descriptions"]) {
      const p = key(raw.path, base);
      if (!within(p, base)) throw new Error("Record escapes subtree");
      records.push({
        ...raw,
        path: p,
        ...(raw.url ? { url: new URL(raw.url, url).href } : {}),
      });
    }
    for (const child of data.includes || [])
      await visit(new URL(child, url).href, base, depth + 1);
    active.delete(url);
  }
  await visit(source.url);
  return recordsResult(source.id, unique(records, ctx.limits.records));
}
export function parseGviz(text) {
  const match =
    /^\s*(?:\/\*[\s\S]*?\*\/\s*)?google\.visualization\.Query\.setResponse\(([\s\S]*)\);?\s*$/.exec(
      text,
    );
  if (!match) throw new Error("Invalid gviz response");
  const data = JSON.parse(match[1]);
  if (data.status !== "ok" || !data.table?.cols || !data.table?.rows)
    throw new Error("Invalid Sheet response");
  return data;
}
export function gvizBrowser(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    if (
      u.origin !== "https://docs.google.com" ||
      !/^\/spreadsheets\/d\/[^/]+\/gviz\/tq$/.test(u.pathname)
    )
      return reject(new Error("Invalid Google endpoint"));
    const frame = document.createElement("iframe");
    frame.hidden = true;
    let done = false;
    const finish = (error, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      frame.remove();
      error ? reject(error) : resolve(value);
    };
    const timer = setTimeout(
      () => finish(new Error("Sheet timeout")),
      timeoutMs,
    );
    frame.onload = () => {
      const win = frame.contentWindow;
      win.google = {
        visualization: {
          Query: {
            setResponse: (data) => {
              if (data.status !== "ok")
                finish(new Error("Sheet response error"));
              else finish(null, data);
            },
          },
        },
      };
      const script = win.document.createElement("script");
      script.onerror = () => finish(new Error("Sheet request failed"));
      script.src = url;
      win.document.body.append(script);
    };
    document.body.append(frame);
  });
}
function convert(cell, type, separator = ",") {
  if (type === "string") return String(cell);
  if (type === "number") {
    const n = Number(cell);
    if (!Number.isFinite(n)) throw new Error("Invalid number");
    return n;
  }
  if (type === "boolean") {
    if (cell === true || cell === "true") return true;
    if (cell === false || cell === "false") return false;
    throw new Error("Invalid boolean");
  }
  if (type === "list")
    return Array.isArray(cell)
      ? cell
      : String(cell)
          .split(separator)
          .map((s) => s.trim())
          .filter(Boolean);
  if (type === "json") return JSON.parse(String(cell));
  if (type === "date") {
    const m = /^Date\((\d+),(\d+),(\d+)(?:,.*)?\)$/.exec(String(cell));
    return m
      ? `${m[1]}-${String(+m[2] + 1).padStart(2, "0")}-${m[3].padStart(2, "0")}`
      : String(cell);
  }
  return cell;
}
export function sheetRows(data, source) {
  if (data.status !== "ok" || !Array.isArray(data.table?.rows))
    throw new Error("Invalid Sheet data");
  const labels = data.table.cols.map((c) => c.label),
    keyCol = labels.indexOf(source.keyColumn || "filename");
  if (keyCol < 0) throw new Error("Sheet key column missing");
  const records = [],
    diagnostics = [];
  for (const [i, row] of data.table.rows.entries()) {
    const v = row.c?.[keyCol]?.v;
    if (v === null || v === undefined || v === "") continue;
    if (!String(v).startsWith("/") && !source.relativeKeys)
      throw new Error(`Sheet row ${i + 2}: full path required`);
    const path = key(String(v)),
      metadata = {};
    for (const [column, mapping] of Object.entries(source.columns || {})) {
      const ix = labels.indexOf(column),
        cell = row.c?.[ix];
      if (!cell || cell.v == null) continue;
      try {
        Object.defineProperty(metadata, mapping.field, {
          value: convert(cell.v, mapping.type, mapping.separator),
          enumerable: true,
          configurable: true,
          writable: true,
        });
      } catch {
        diagnostics.push(`Sheet row ${i + 2}: invalid ${column}`);
      }
    }
    records.push({ path, metadata });
  }
  return { records, diagnostics };
}
async function sheet(source, ctx) {
  const url = new URL(
    `https://docs.google.com/spreadsheets/d/${encodeURIComponent(source.sheetId)}/gviz/tq`,
  );
  url.searchParams.set("tqx", "out:json");
  if (source.tabId) url.searchParams.set("gid", source.tabId);
  url.searchParams.set("headers", String(source.headerRow || 1));
  const data =
    typeof document === "undefined"
      ? parseGviz(await ctx.request(url.href))
      : await gvizBrowser(url.href, ctx.limits.timeoutMs);
  const parsed = sheetRows(data, source);
  return recordsResult(source.id, unique(parsed.records, ctx.limits.records), {
    diagnostics: parsed.diagnostics,
  });
}
export async function okf(source, ctx) {
  const seen = new Set(),
    active = new Set(),
    records = new Map(),
    descriptions = new Map();
  function add(p, metadata, rank) {
    if (!eligible(p, ctx.config)) return;
    const old = records.get(p);
    if (old && old.rank === 2 && rank === 2)
      throw new Error(`Conflicting concepts for ${p}`);
    if (!old || rank > old.rank) records.set(p, { path: p, metadata, rank });
  }
  async function visit(url, depth = 0) {
    if (active.has(url)) throw new Error("OKF index cycle");
    if (seen.has(url)) return;
    if (depth > ctx.limits.depth || seen.size >= ctx.limits.directories)
      throw new Error("OKF traversal limit exceeded");
    seen.add(url);
    active.add(url);
    const { body } = frontmatter(await ctx.request(url));
    const html = parseHTML(marked.parse(body));
    for (const a of html.querySelectorAll("a[href]")) {
      const href = a.getAttribute("href");
      let u, p;
      try {
        u = new URL(
          href.startsWith("/") ? href.slice(1) : href,
          href.startsWith("/") ? ctx.config.libraryUrl : url,
        );
        p = urlKey(u.href, url, ctx.config.libraryUrl);
      } catch {
        continue;
      }
      if (u.hash || u.search) continue;
      if (u.pathname.endsWith("/") || u.pathname.endsWith("/index.md")) {
        await visit(
          u.pathname.endsWith("/") ? new URL("index.md", u).href : u.href,
          depth + 1,
        );
        continue;
      }
      if (p.endsWith(".md")) {
        const concept = frontmatter(await ctx.request(u.href));
        if (!concept.data.type || typeof concept.data.resource !== "string")
          continue;
        let target;
        try {
          const resource = concept.data.resource;
          const resolved = new URL(
            resource.startsWith("/") ? resource.slice(1) : resource,
            resource.startsWith("/") ? ctx.config.libraryUrl : u.href,
          );
          target = urlKey(resolved.href, u.href, ctx.config.libraryUrl);
        } catch {
          continue;
        }
        const metadata = {};
        for (const field of ["title", "tags"])
          if (concept.data[field] !== undefined)
            metadata[field] = concept.data[field];
        if (concept.data.description !== undefined)
          metadata.summary = concept.data.description;
        add(target, metadata, 2);
        descriptions.set(target, {
          path: target,
          format: "md",
          content: concept.body,
          url: u.href,
        });
      } else {
        const summary = a.parentElement?.textContent
          ?.split(/\s[-–]\s/)
          .slice(1)
          .join(" - ");
        add(p, { title: a.textContent, ...(summary ? { summary } : {}) }, 1);
      }
    }
    active.delete(url);
  }
  await visit(ctx.url(source.url));
  if (records.size > ctx.limits.records)
    throw new Error("Record limit exceeded");
  return recordsResult(
    source.id,
    [...records.values()].map(({ rank, ...r }) => r),
    { descriptions: [...descriptions.values()] },
  );
}
export async function loadDirectory(source, ctx) {
  if (source.load === "snapshot") {
    const snap = validate(
      "snapshot",
      JSON.parse(await ctx.request(source.snapshotUrl)),
    );
    if (snap.kind !== "directory" || snap.sourceId !== source.id)
      throw new Error("Snapshot source mismatch");
    return {
      ...snap,
      diagnostics: snap.diagnostics || [],
      complete: true,
      records: unique(
        snap.records.map((r) => ({ ...r, path: key(r.path) })),
        ctx.limits.records,
      ),
    };
  }
  const adapters = { apache, sheet, json: manifests, okf };
  if (!adapters[source.type])
    throw new Error(`Invalid directory adapter ${source.type}`);
  const result = await adapters[source.type](source, ctx);
  for (const r of result.records)
    validate(schemas.directory.properties.files.items, r, "file record");
  return result;
}
