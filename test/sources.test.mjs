import { test } from "node:test";
import assert from "node:assert/strict";
import {
  context,
  loadDirectory,
  sheetRows,
  parseGviz,
  frontmatter,
} from "../src/sources.mjs";
const base = "https://e.test/";
function ctx(files, extra = {}) {
  return context(
    { libraryUrl: base, ...extra },
    base + "vitrina/config.json",
    async (url) =>
      new Response(files[url] ?? "missing", {
        status: files[url] === undefined ? 404 : 200,
      }),
  );
}
const index = (body) => "<title>Index of /</title><h1>Index of /</h1>" + body;
test("Apache follows directories and excludes parent links and sidecars", async () => {
  const c = ctx({
    [base]: index(
      '<a href="../">up</a><a href="a.mp4">a</a><a href="a.mp4.md">note</a><a href="folder/">folder</a>',
    ),
    [base + "folder/"]: index('<a href="b%20clip.mp4">b</a>'),
  });
  const r = await loadDirectory({ id: "s", type: "apache", url: base }, c);
  assert.deepEqual(
    r.records.map((r) => r.path),
    ["/a.mp4", "/folder/b clip.mp4"],
  );
  assert.equal(c.requests, 2);
  await assert.rejects(
    loadDirectory(
      { id: "s", type: "apache", url: base },
      ctx({ [base]: index('<a href="gone/">x</a>') }),
    ),
    /404/,
  );
});
test("JSON subtrees include explicit children and reject duplicates and cycles", async () => {
  const root = JSON.stringify({
    version: 1,
    basePath: "/",
    files: [{ path: "a.mp4" }],
    includes: ["child/list.json"],
  });
  const child = JSON.stringify({
    version: 1,
    basePath: "/child/",
    files: [{ path: "b.mp4" }],
  });
  const r = await loadDirectory(
    { id: "j", type: "json", url: base + "list.json" },
    ctx({ [base + "list.json"]: root, [base + "child/list.json"]: child }),
  );
  assert.deepEqual(
    r.records.map((r) => r.path),
    ["/a.mp4", "/child/b.mp4"],
  );
  await assert.rejects(
    loadDirectory(
      { id: "j", type: "json", url: base + "list.json" },
      ctx({
        [base + "list.json"]: JSON.stringify({
          version: 1,
          basePath: "/",
          files: [],
          includes: ["list.json"],
        }),
      }),
    ),
    /cycle/,
  );
});
test("Sheet conversion supports full paths and snapshots", async () => {
  const data = {
    status: "ok",
    table: {
      cols: [{ label: "filename" }, { label: "tags" }],
      rows: [{ c: [{ v: "/a.mp4" }, { v: "one,two" }] }],
    },
  };
  const r = sheetRows(
    parseGviz(
      "/*O_o*/\ngoogle.visualization.Query.setResponse(" +
        JSON.stringify(data) +
        ");",
    ),
    { columns: { tags: { field: "topics", type: "list" } } },
  );
  assert.deepEqual(r.records[0].metadata.topics, ["one", "two"]);
  const snap = {
    version: 1,
    sourceId: "s",
    kind: "directory",
    retrievedAt: new Date().toISOString(),
    records: r.records,
  };
  assert.equal(
    (
      await loadDirectory(
        {
          id: "s",
          type: "sheet",
          load: "snapshot",
          snapshotUrl: base + "s.json",
        },
        ctx({ [base + "s.json"]: JSON.stringify(snap) }),
      )
    ).records[0].path,
    "/a.mp4",
  );
});
test("OKF indexes resolve assets, concepts and child indexes without duplicate files", async () => {
  const files = {
    [base + "index.md"]:
      "# Films\n- [A](a.mp4) - A film\n- [Details](a.mp4.md)\n- [More](more/)\n",
    [base + "a.mp4.md"]:
      "---\ntype: Video\ntitle: Better title\nresource: a.mp4\n---\nDetailed notes",
    [base + "more/index.md"]: "- [B](b.mp4)",
  };
  const r = await loadDirectory(
    { id: "o", type: "okf", url: base + "index.md" },
    ctx(files),
  );
  assert.equal(r.records.length, 2);
  assert.equal(r.records[0].metadata.title, "Better title");
  assert.equal(r.descriptions[0].content, "Detailed notes");
  assert.throws(() => frontmatter("---\ntype: x\ntype: y\n---\n"), /YAML/);
});
