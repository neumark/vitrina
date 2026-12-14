import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { build } from "esbuild";
import { loadCatalog } from "../src/catalog.mjs";
import { urlKey } from "../src/core.mjs";
import { context, loadDirectory } from "../src/sources.mjs";
import { bake } from "../src/node-tools.mjs";
const base = "https://e.test/library/";
const config = {
  version: 1,
  site: { url: base + "vitrina/index.html", name: "Collection" },
  libraryUrl: base,
  directorySources: [
    { id: "files", type: "json", url: base + "files.json" },
    {
      id: "extra",
      type: "json",
      load: "snapshot",
      snapshotUrl: base + "extra.json",
    },
  ],
  inventory: { op: "join", base: "files", enrich: ["extra"] },
  descriptionSources: [
    { id: "notes", type: "description-json", url: base + "notes.json" },
  ],
};
const files = {
  [base + "files.json"]: {
    version: 1,
    basePath: "/",
    files: [{ path: "a.mp4" }, { path: "b.mp4" }],
  },
  [base + "extra.json"]: {
    version: 1,
    kind: "directory",
    sourceId: "extra",
    retrievedAt: "2026-12-09T12:00:00Z",
    records: [
      { path: "/b.mp4", metadata: { title: "Bee" } },
      { path: "/ghost.mp4", metadata: { title: "Ghost" } },
    ],
  },
  [base + "notes.json"]: {
    version: 1,
    basePath: "/",
    descriptions: [
      { path: "a.mp4", format: "md", content: "# Alpha" },
      { path: "ghost.mp4", format: "md", content: "SECRET" },
    ],
  },
};
const fetcher = async (url) =>
  new Response(
    files[url] === undefined ? "missing" : JSON.stringify(files[url]),
    { status: files[url] === undefined ? 404 : 200 },
  );
test("live inventory, JSON snapshot, descriptions and full bake have identical membership", async () => {
  const live = await loadCatalog(config, base + "vitrina/config.json", {
    fetcher,
  });
  assert.deepEqual(
    live.items.map((i) => i.path),
    ["/a.mp4", "/b.mp4"],
  );
  assert.equal(live.items[1].metadata.title, "Bee");
  assert.doesNotMatch(JSON.stringify(live), /SECRET|ghost/);
  const dir = await mkdtemp(join(tmpdir(), "vitrina-parity-"));
  try {
    const baked = await bake(config, base + "vitrina/config.json", dir, {
      fetcher,
    });
    const catalog = JSON.parse(
      await readFile(join(dir, "releases", baked.release, "catalog.json")),
    );
    assert.deepEqual(catalog.items.map(item => item.description
      ? { ...item, description: { ...item.description, source: new URL(item.description.source, base).href } }
      : item), live.items);
    assert.equal(catalog.items[0].description.source, '/library/notes.json');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("OKF bundle root and internal parent resources resolve under a URL prefix", async () => {
  assert.equal(urlKey("../a.mp4", base + "notes/a.md", base), "/a.mp4");
  assert.throws(() => urlKey("../../secret", base + "notes/a.md", base));
  const map = {
    [base + "index.md"]: "- [Notes](notes/a.md)",
    [base + "notes/a.md"]: "---\ntype: Video\nresource: /a.mp4\n---\nHello",
  };
  const result = await loadDirectory(
    { id: "o", type: "okf", url: base + "index.md" },
    context(
      config,
      base + "vitrina/config.json",
      async (u) => new Response(map[u] || "", { status: map[u] ? 200 : 404 }),
    ),
  );
  assert.equal(result.records[0].path, "/a.mp4");
});
test("React TypeScript browser entry bundles for an installation", async () => {
  const html = await readFile("web/index.html", "utf8");
  const built = await build({
    entryPoints: ["web/app.tsx"],
    bundle: true,
    format: "esm",
    platform: "browser",
    write: false,
  });
  assert.match(html, /id="root"/);
  assert.match(built.outputFiles[0].text, /createRoot/);
  assert.doesNotMatch(built.outputFiles[0].text, /docs\.google\.com|gvizBrowser|sheetRows|doc-content/);
});
