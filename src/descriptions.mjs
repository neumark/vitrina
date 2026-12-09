// Rich text loaders and allowlist renderer ([VIT-4](../tickets/VIT-4.md)).
import { marked } from "marked";
import { parseHTML, frontmatter, manifests, okf } from "./sources.mjs";
import { key, fileURL, validate } from "./core.mjs";
export const escapeHTML = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const allowed = new Set(
  "p br hr h1 h2 h3 h4 h5 h6 strong b em i u s del blockquote pre code ul ol li table thead tbody tr th td a img details summary div span".split(
    " ",
  ),
);
const discard = new Set(
  "script style iframe object embed form input button textarea select svg math template link meta base".split(
    " ",
  ),
);
export function sanitize(html, base) {
  const doc = parseHTML(`<html><body>${html}</body></html>`);
  function render(node) {
    if (node.nodeType === 3) return escapeHTML(node.textContent);
    if (node.nodeType !== 1) return "";
    const tag = node.tagName.toLowerCase();
    if (discard.has(tag)) return "";
    const children = [...node.childNodes].map(render).join("");
    if (!allowed.has(tag)) return children;
    let attrs = "";
    if (tag === "a" || tag === "img") {
      const attr = tag === "a" ? "href" : "src",
        raw = node.getAttribute(attr);
      if (raw) {
        try {
          const u = new URL(raw, base);
          if (
            ["http:", "https:", ...(tag === "a" ? ["mailto:"] : [])].includes(
              u.protocol,
            ) &&
            !u.username &&
            !u.password
          )
            attrs += ` ${attr}="${escapeHTML(u.href)}"`;
        } catch {}
      }
      if (tag === "a") attrs += ' rel="noopener noreferrer"';
      else
        attrs += ` alt="${escapeHTML(node.getAttribute("alt") || "")}" loading="lazy"`;
    }
    if (tag === "th" || tag === "td") {
      for (const name of ["colspan", "rowspan"])
        if (/^\d{1,2}$/.test(node.getAttribute(name) || ""))
          attrs += ` ${name}="${node.getAttribute(name)}"`;
    }
    return `<${tag}${attrs}>${children}${["br", "hr", "img"].includes(tag) ? "" : `</${tag}>`}`;
  }
  return [...doc.body.childNodes].map(render).join("");
}
export function renderDescription(raw, base) {
  let html,
    content = raw.content;
  if (raw.format === "txt") html = `<pre>${escapeHTML(content)}</pre>`;
  else if (raw.format === "html") html = content;
  else {
    content = frontmatter(content).body;
    if (raw.format === "mdx") {
      const inspect = content.replace(/```[\s\S]*?```|`[^`]*`/g, "");
      if (/(^|\n)\s*(import|export)\b|[{}]/.test(inspect))
        throw new Error("Executable MDX is unsupported");
      for (const match of inspect.matchAll(/<\/?([A-Z][\w.]*)\b([^>]*)>/g))
        if (!["Callout", "Details"].includes(match[1]) || match[2].trim())
          throw new Error("Unsupported MDX component or props");
      content = content
        .replace(/<Callout>/g, "<blockquote>")
        .replace(/<\/Callout>/g, "</blockquote>")
        .replace(/<Details>/g, "<details>")
        .replace(/<\/Details>/g, "</details>");
    }
    html = marked.parse(content);
  }
  html = sanitize(html, base);
  const doc = parseHTML(`<html><body>${html}</body></html>`);
  return { html, text: doc.body.textContent || "", source: base };
}
export async function descriptionRecords(source, ctx) {
  if (source.load === "snapshot") {
    const s = validate(
      "snapshot",
      JSON.parse(await ctx.request(source.snapshotUrl)),
    );
    if (s.kind !== "description" || s.sourceId !== source.id)
      throw new Error("Snapshot source mismatch");
    return s.records;
  }
  if (source.type === "description-json")
    return (await manifests(source, ctx, "descriptions")).records;
  if (source.type === "docs") {
    const url = ctx.url(source.url);
    const doc = parseHTML(await ctx.request(url));
    const container = doc.querySelector(".doc-content");
    if (!container) throw new Error("Published Doc content missing");
    const level = source.headingLevel || 2,
      records = [],
      seen = new Set();
    const firstTab = container.querySelector("p[id]");
    const tabClasses = firstTab ? [...firstTab.classList] : [];
    const isTab = (node) =>
      node.tagName === "P" &&
      node.hasAttribute("id") &&
      tabClasses.length &&
      tabClasses.every((c) => node.classList.contains(c));
    let currentTab = null,
      matchedTab = !source.tabName,
      record = null;
    for (const node of container.children) {
      if (isTab(node)) {
        currentTab = node.textContent.trim();
        if (currentTab === source.tabName) matchedTab = true;
        record = null;
        continue;
      }
      if (source.tabName && currentTab !== source.tabName) continue;
      if (
        /^H[1-6]$/.test(node.tagName) &&
        Number(node.tagName.slice(1)) <= level
      ) {
        record = null;
        if (node.tagName !== `H${level}`) continue;
        let path;
        try {
          const title = node.textContent.trim();
          if (!title.startsWith("/") && !source.relativeKeys) continue;
          path = key(title);
        } catch {
          continue;
        }
        if (seen.has(path)) throw new Error(`Duplicate Doc section ${path}`);
        seen.add(path);
        record = { path, format: "html", content: "", url };
        records.push(record);
      } else if (record) record.content += node.outerHTML;
    }
    if (!matchedTab) throw new Error("Configured Doc tab not found");
    return records;
  }
  if (source.type === "okf") return (await okf(source, ctx)).descriptions;
  throw new Error(`Unsupported description source ${source.type}`);
}
export async function attachDescriptions(
  items,
  sources,
  ctx,
  { strict = false, onProgress = () => {} } = {},
) {
  const diagnostics = [],
    resolved = new Map();
  let completed = 0;
  const statuses = [];
  for (const source of sources) {
    const status = {
      id: source.id,
      state: "complete",
      load: source.load || "live",
      retrievedAt: new Date().toISOString(),
    };
    statuses.push(status);
    if (source.type === "sidecar" && source.load !== "snapshot") {
      let index = 0;
      await Promise.all(
        Array.from({ length: ctx.limits.concurrency }, async () => {
          while (index < items.length) {
            const item = items[index++];
            if (resolved.has(item.path)) continue;
            for (const suffix of source.suffixes || [".md", ".html", ".txt"]) {
              const url = fileURL(item.path + suffix, ctx.config.libraryUrl);
              let text;
              try {
                text = await ctx.request(url, true);
                if (text === null) continue;
                resolved.set(
                  item.path,
                  renderDescription(
                    { format: suffix.slice(1).toLowerCase(), content: text },
                    url,
                  ),
                );
                break;
              } catch (e) {
                if (strict) throw e;
                status.state = "degraded";
                diagnostics.push(`${source.id}: ${item.path}: ${e.message}`);
              }
            }
            onProgress(++completed);
          }
        }),
      );
      continue;
    }
    try {
      if (source.load === "snapshot")
        status.retrievedAt = JSON.parse(
          await ctx.request(source.snapshotUrl),
        ).retrievedAt;
      const staged = new Map();
      const records = await descriptionRecords(source, ctx),
        seen = new Set();
      const paths = new Set(items.map((i) => i.path));
      // Validate all keys first so duplicate failure doesn't partially apply a source.
      for (const raw of records) {
        raw.path = key(raw.path);
        if (seen.has(raw.path))
          throw new Error(`Duplicate description ${raw.path}`);
        seen.add(raw.path);
      }
      for (const raw of records) {
        if (!paths.has(raw.path) || resolved.has(raw.path)) continue;
        const base = raw.url
          ? ctx.url(raw.url)
          : ctx.url(source.url || source.snapshotUrl || ctx.configURL);
        const content = raw.content ?? (await ctx.request(base));
        staged.set(raw.path, renderDescription({ ...raw, content }, base));
      }
      for (const [path, description] of staged) resolved.set(path, description);
    } catch (e) {
      if (strict) throw e;
      status.state = "failed";
      diagnostics.push(`${source.id}: ${e.message}`);
    }
  }
  return {
    items: items.map((item) => ({
      ...item,
      ...(resolved.has(item.path)
        ? { description: resolved.get(item.path) }
        : {}),
    })),
    diagnostics,
    sources: statuses,
  };
}
