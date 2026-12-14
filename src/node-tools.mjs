// Data-only credentials, snapshots and immutable bakes ([VIT-6](../tickets/VIT-6.md), [VIT-16](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-16.md), [VIT-13](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-13.md), [VIT-21](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-21.md)).
import { readFile, mkdir, writeFile, rename, rm } from "node:fs/promises";
import { dirname, resolve, join } from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { parse as parseEnv } from "dotenv";
import { checkConfig, resolveRuntimeConfig, validate } from "./core.mjs";
import { context, loadDirectory, parseHTML } from "./sources.mjs";
import { descriptionRecords } from "./descriptions.mjs";
import { loadCatalog } from "./catalog.mjs";
import { buildSuggestions } from './suggestions.mjs';
import { buildFulltext } from './fulltext.mjs';
export async function readCredentials(path = ".env") {
  let values;
  try {
    values = parseEnv(await readFile(path));
  } catch (e) {
    if (e.code === "ENOENT") return {};
    throw new Error("Cannot read credential file");
  }
  const username = values.VITRINA_STORAGEBOX_USER,
    password = values.VITRINA_STORAGEBOX_PASSWORD;
  if (Boolean(username) !== Boolean(password))
    throw new Error("Both Storage Box credential fields are required");
  return { username, password };
}
export function authenticatedFetch(
  libraryURL,
  credentials,
  fetcher = globalThis.fetch,
) {
  const origin = new URL(libraryURL).origin;
  return async (input, options = {}) => {
    let url = new URL(input);
    const authenticated = url.origin === origin && credentials.username;
    if (
      authenticated &&
      url.protocol !== "https:" &&
      !["localhost", "127.0.0.1"].includes(url.hostname)
    )
      throw new Error("Credentials require HTTPS");
    for (let redirects = 0; redirects < 6; redirects++) {
      const headers = new Headers(options.headers);
      headers.delete("Authorization");
      if (url.origin === origin && credentials.username)
        headers.set(
          "Authorization",
          "Basic " +
            Buffer.from(
              `${credentials.username}:${credentials.password}`,
            ).toString("base64"),
        );
      const response = await fetcher(url.href, {
        ...options,
        headers,
        redirect: "manual",
      });
      if (![301, 302, 303, 307, 308].includes(response.status)) return response;
      if (options.redirect === "error") throw new Error("Unexpected source redirect");
      const next = new URL(response.headers.get("location"), url);
      if (authenticated && next.origin !== origin)
        throw new Error("Authenticated redirect outside storage origin");
      if (!["http:", "https:"].includes(next.protocol))
        throw new Error("Unsupported redirect protocol");
      url = next;
    }
    throw new Error("Too many redirects");
  };
}
export async function readInstallation(path, envPath, baseURL) {
  const raw = checkConfig(JSON.parse(await readFile(path, "utf8")));
  if (raw.site.basePath && !baseURL) throw new Error('Host-neutral offline sources require --base-url');
  if (baseURL) {
    const url = new URL(baseURL);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
      throw new Error('Invalid offline base URL');
  }
  const site = raw.site.basePath ? new URL(raw.site.basePath, baseURL) : new URL(raw.site.url);
  const configURL = new URL('config.json', site).href;
  const config = resolveRuntimeConfig(raw, configURL);
  const credentials = await readCredentials(
    envPath || join(dirname(path), ".env"),
  );
  return {
    config,
    configURL,
    fetcher: authenticatedFetch(config.libraryUrl, credentials),
  };
}
export async function atomicJSON(path, value) {
  await mkdir(dirname(path), { recursive: true });
  const tmp = path + "." + randomUUID() + ".tmp";
  try {
    await writeFile(tmp, JSON.stringify(value, null, 2) + "\n");
    await rename(tmp, path);
  } finally {
    await rm(tmp, { force: true });
  }
}
export async function snapshot(
  config,
  configURL,
  sourceId,
  out,
  { fetcher } = {},
) {
  const dir = config.directorySources.find((s) => s.id === sourceId),
    source =
      dir || (config.descriptionSources || []).find((s) => s.id === sourceId);
  if (!source) throw new Error("Unknown source");
  const live = { ...source, load: "live" },
    ctx = context(config, configURL, fetcher);
  let records,
    diagnostics = [];
  if (dir) {
    const result = await loadDirectory(live, ctx);
    records = result.records;
    diagnostics = result.diagnostics;
  } else if (source.type === "sidecar") {
    const liveConfig = { ...config, descriptionSources: [live] };
    delete liveConfig.catalogUrl;
    const catalog = await loadCatalog(liveConfig, configURL, {
      fetcher,
      strict: true,
    });
    records = catalog.items
      .filter((i) => i.description)
      .map((i) => ({
        path: i.path,
        format: "html",
        content: i.description.html,
        url: i.description.source,
      }));
  } else {
    records = await descriptionRecords(live, ctx);
    for (const r of records)
      if (r.content === undefined) {
        r.content = await ctx.request(r.url);
      }
  }
  const result = {
    version: 1,
    kind: dir ? "directory" : "description",
    sourceId,
    retrievedAt: new Date().toISOString(),
    records,
    diagnostics,
  };
  validate("snapshot", result);
  await atomicJSON(out, result);
  return result;
}
export async function bake(
  config,
  configURL,
  out,
  { fetcher = globalThis.fetch, allowDegraded = false, publicURL } = {},
) {
  const live = { ...config };
  delete live.catalogUrl;
  const catalog = await loadCatalog(live, configURL, {
    fetcher,
    strict: !allowDegraded,
  });
  const id = randomUUID(),
    release = join(resolve(out), "releases", id),
    base = new URL(`releases/${id}/`, publicURL || new URL("data/", configURL));
  const origin = new URL(configURL).origin;
  const portable = input => {
    const url = new URL(input);
    return url.origin === origin ? url.pathname + url.search + url.hash : url.href;
  };
  await mkdir(join(release, "assets"), { recursive: true });
  const saved = new Map();
  try {
    for (const item of catalog.items) {
      if (!item.description) continue;
      const doc = parseHTML(
        `<html><body>${item.description.html}</body></html>`,
      );
      for (const img of doc.querySelectorAll("img[src]")) {
        const url = img.getAttribute("src");
        try {
          if (!saved.has(url)) {
            const response = await fetcher(url, {
              signal: AbortSignal.timeout(20000),
            });
            if (!response.ok) throw new Error("Image fetch failed");
            const type = response.headers.get("content-type")?.split(";")[0];
            const ext = {
              "image/png": ".png",
              "image/jpeg": ".jpg",
              "image/gif": ".gif",
              "image/webp": ".webp",
              "image/avif": ".avif",
            }[type];
            if (!ext) throw new Error("Unsupported description image type");
            const reader = response.body.getReader(),
              chunks = [];
            let size = 0;
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              size += value.length;
              if (size > 20 * 1024 * 1024) {
                await reader.cancel();
                throw new Error("Description image too large");
              }
              chunks.push(value);
            }
            const bytes = Buffer.concat(chunks);
            const name = createHash("sha256").update(bytes).digest("hex") + ext;
            await writeFile(join(release, "assets", name), bytes);
            saved.set(url, portable(new URL("assets/" + name, base).href));
          }
          img.setAttribute("src", saved.get(url));
        } catch (e) {
          if (!allowDegraded) throw e;
          img.replaceWith(doc.createTextNode("[Image unavailable]"));
          catalog.diagnostics.push(`${item.path}: image unavailable`);
        }
      }
      for (const element of doc.querySelectorAll('a[href],img[src]')) {
        const attribute = element.tagName.toLowerCase() === 'a' ? 'href' : 'src';
        const value = element.getAttribute(attribute);
        if (value && /^https?:/i.test(value)) element.setAttribute(attribute, portable(value));
      }
      item.description.html = doc.body.innerHTML;
      item.description.text = doc.body.textContent;
      item.description.source = portable(item.description.source);
    }
    validate("catalog", catalog);
    await atomicJSON(join(release, "catalog.json"), catalog);
    await atomicJSON(join(release, 'suggestions.json'), await buildSuggestions(catalog, config));
    if (config.fullText?.transcripts === true) await buildFulltext(catalog, config, join(release, 'fulltext.sqlite'));
    await atomicJSON(join(resolve(out), "current.json"), {
      version: 1,
      catalogUrl: `releases/${id}/catalog.json`,
      suggestionsUrl: `releases/${id}/suggestions.json`,
      ...(config.fullText?.transcripts === true ? { fullTextUrl: `releases/${id}/fulltext.sqlite` } : {}),
    });
    return {
      release: id,
      items: catalog.items.length,
      diagnostics: catalog.diagnostics,
    };
  } catch (e) {
    await rm(release, { recursive: true, force: true });
    throw e;
  }
}
