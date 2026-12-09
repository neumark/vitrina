// Browser lifecycle and refresh ([VIT-5](../tickets/VIT-5.md)).
import { loadCatalog } from "../src/catalog.mjs";
import { checkConfig } from "../src/core.mjs";
import { renderCatalog, renderItem, route } from "../src/viewer.mjs";
const main = document.querySelector("main"),
  status = document.querySelector("#status"),
  refresh = document.querySelector("#refresh");
let config,
  catalog,
  busy = false;
const configURL = new URL(
  new URLSearchParams(location.search).get("config") || "config.json",
  location.href,
).href;
function render() {
  if (!catalog) return;
  const { pathname, params } = route(location.hash);
  main.innerHTML =
    pathname === "/file"
      ? renderItem(
          catalog.items.find((i) => i.path === params.get("path")),
          config,
        )
      : renderCatalog(catalog, config, params);
  document.querySelector("#filters")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const p = new URLSearchParams(new FormData(e.target));
    location.hash = "/?" + p;
  });
  document.querySelector("#copy-link")?.addEventListener("click", async (e) => {
    try {
      await navigator.clipboard.writeText(location.href);
      e.target.textContent = "Link copied";
    } catch {
      status.textContent = "Copy this page’s address to share the file.";
    }
  });
  for (const el of main.querySelectorAll("video,audio,.media-image"))
    el.addEventListener("error", () => {
      document.querySelector("#media-error").hidden = false;
    });
}
async function reload() {
  if (busy) return;
  busy = true;
  refresh.disabled = true;
  try {
    if (!config) {
      const r = await fetch(configURL);
      if (!r.ok) throw new Error(`Config: HTTP ${r.status}`);
      config = checkConfig(await r.json());
      document.title = config.site.name + " · Vitrina";
      document.querySelector("#site-name").textContent = config.site.name;
      for (const [name, value] of Object.entries(config.site.colors || {}))
        document.documentElement.style.setProperty("--" + name, value);
    }
    const next = await loadCatalog(config, configURL, {
      onStatus: (s) => {
        status.textContent = s;
      },
    });
    catalog = next;
    render();
    const snapshots = (catalog.sources || [])
      .filter((s) => s.load === "snapshot" && s.retrievedAt)
      .map(
        (s) => `${s.id} snapshot: ${new Date(s.retrievedAt).toLocaleString()}`,
      )
      .join(" · ");
    status.textContent = `Updated ${new Date(catalog.builtAt).toLocaleString()}${catalog.diagnostics.length ? " · " + catalog.diagnostics.join(" · ") : ""}${snapshots ? " · " + snapshots : ""}`;
  } catch (e) {
    status.textContent = `Could not refresh: ${e.message}${catalog ? " · Showing the previous complete catalog." : ""}`;
    if (!catalog)
      main.textContent =
        "The catalog could not be loaded. Check the configuration and access permissions, then retry.";
  } finally {
    busy = false;
    refresh.disabled = false;
  }
}
window.addEventListener("hashchange", render);
refresh.addEventListener("click", reload);
reload();
