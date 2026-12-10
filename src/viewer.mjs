// Accessible catalog and item views ([VIT-5](../tickets/VIT-5.md)).
import { escapeHTML as esc, sanitize } from "./descriptions.mjs";
import { fileURL } from "./core.mjs";
export const PAGE_SIZE = 24;
export const itemHref = (path) => "#/file?path=" + encodeURIComponent(path);
export function route(hash) {
  const [pathname, query = ""] = hash.replace(/^#/, "").split("?");
  const params = new URLSearchParams(query);
  return { pathname: pathname || "/", params };
}
const text = (v) =>
  Array.isArray(v) ? v.join(", ") : v == null ? "" : String(v);
export function title(item, config) {
  return (
    text(item.metadata[config.display?.title || "title"]) ||
    item.path.split("/").pop()
  );
}
export function filterItems(items, params, config) {
  const query = (params.get("q") || "").toLocaleLowerCase();
  const fields = config.display?.filters || [];
  const result = items.filter((item) => {
    if (
      query &&
      !`${item.path} ${Object.values(item.metadata).map(text).join(" ")} ${item.description?.text || ""}`
        .toLocaleLowerCase()
        .includes(query)
    )
      return false;
    return fields.every((field) => {
      const wanted = params.get("f:" + field);
      const value = item.metadata[field];
      return (
        !wanted ||
        (Array.isArray(value) ? value.includes(wanted) : text(value) === wanted)
      );
    });
  });
  const sort = config.display?.sort;
  if (sort)
    result.sort(
      (a, b) =>
        text(a.metadata[sort]).localeCompare(text(b.metadata[sort])) ||
        a.path.localeCompare(b.path),
    );
  return result;
}
export function renderCatalog(catalog, config, params) {
  const results = filterItems(catalog.items, params, config),
    pages = Math.max(1, Math.ceil(results.length / PAGE_SIZE));
  const page = Math.min(
    pages,
    Math.max(1, Number.parseInt(params.get("page"), 10) || 1),
  );
  const fields = config.display?.filters || [];
  const filters = fields
    .map((field) => {
      const values = [
        ...new Set(
          catalog.items.flatMap((i) => {
            const v = i.metadata[field];
            return Array.isArray(v) ? v.map(text) : v == null ? [] : [text(v)];
          }),
        ),
      ].sort();
      return `<label>${esc(field)}<select name="f:${esc(field)}"><option value="">All</option>${values.map((v) => `<option value="${esc(v)}"${params.get("f:" + field) === v ? " selected" : ""}>${esc(v)}</option>`).join("")}</select></label>`;
    })
    .join("");
  const cards = results
    .slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
    .map((item) => {
      const summary = text(item.metadata[config.display?.summary || "summary"]);
      const tags = item.metadata[config.display?.tags || "tags"];
      return `<article class="card"><div class="kind">${esc(item.path.split(".").pop().toUpperCase())}</div><h2><a href="${itemHref(item.path)}">${esc(title(item, config))}</a></h2><p class="path">${esc(item.path)}</p>${summary ? `<p>${esc(summary)}</p>` : ""}${Array.isArray(tags) ? `<div class="tags">${tags.map((t) => `<span>${esc(t)}</span>`).join("")}</div>` : ""}</article>`;
    })
    .join("");
  function pageLink(n) {
    const p = new URLSearchParams(params);
    p.set("page", String(n));
    return "#/?" + p;
  }
  return `<header class="page-heading"><p class="eyebrow">MEDIA LIBRARY</p><h1>Your collection, in view.</h1><p>${catalog.items.length} files · Browse, search and share.</p></header><form id="filters" class="filters"><label class="search">Search the collection<input type="search" name="q" value="${esc(params.get("q") || "")}" placeholder="Titles, paths, tags and notes"></label>${filters}<button type="submit">Search</button><a href="#/">Clear</a></form><p class="result-count">${results.length} matching ${results.length === 1 ? "file" : "files"}</p><div class="grid">${cards || '<p class="empty">No files match. Try another search or clear the filters.</p>'}</div><nav class="pagination" aria-label="Results pages">${page > 1 ? `<a href="${pageLink(page - 1)}">Previous</a>` : ""}<span>Page ${page} of ${pages}</span>${page < pages ? `<a href="${pageLink(page + 1)}">Next</a>` : ""}</nav>`;
}
export function renderItem(item, config) {
  if (!item)
    return '<h1>File not found</h1><p>This file is not in the current catalog.</p><a href="#/">Browse collection</a>';
  const url = fileURL(item.path, config.libraryUrl),
    extension = item.path.split(".").pop().toLowerCase();
  let player = "";
  if (["mp4", "webm", "mov"].includes(extension))
    player = `<video controls preload="metadata" src="${esc(url)}">Your browser cannot play this video.</video>`;
  else if (["mp3", "m4a", "ogg", "wav"].includes(extension))
    player = `<audio controls preload="metadata" src="${esc(url)}"></audio>`;
  else if (["jpg", "jpeg", "png", "webp", "gif", "avif"].includes(extension))
    player = `<img class="media-image" src="${esc(url)}" alt="${esc(title(item, config))}">`;
  const metadata = Object.entries(item.metadata)
    .map(
      ([field, value]) => `<dt>${esc(field)}</dt><dd>${esc(text(value))}</dd>`,
    )
    .join("");
  return `<a class="back" href="#/">All files</a><header class="page-heading"><p class="eyebrow">${esc(extension.toUpperCase())}</p><h1>${esc(title(item, config))}</h1><p class="path">${esc(item.path)}</p></header><div class="media">${player}</div><p id="media-error" hidden role="status">This file is unavailable or your browser cannot play it. Try opening or downloading it.</p><div class="actions"><a class="button" href="${esc(url)}" target="_blank" rel="noopener">Open file</a><a href="${esc(url)}" download>Download</a><button type="button" id="copy-link">Copy link</button></div><div class="detail-grid"><section class="description">${item.description ? sanitize(item.description.html, new URL(item.description.source, config.site.url || config.libraryUrl).href) : '<p class="muted">No description yet.</p>'}</section>${metadata ? `<aside><h2>File details</h2><dl>${metadata}</dl></aside>` : ""}</div>`;
}
