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
