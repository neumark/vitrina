import { test } from "node:test";
import assert from "node:assert/strict";
import {
  renderDescription,
  attachDescriptions,
  descriptionRecords,
} from "../src/descriptions.mjs";
import { context } from "../src/sources.mjs";
const base = "https://e.test/";
const ctx = (files) =>
  context(
    { libraryUrl: base },
    base + "config.json",
    async (u) =>
      new Response(files[u] ?? "", {
        status: files[u] === undefined ? 404 : 200,
      }),
  );
test("sanitizer removes executable HTML and resolves relative images", () => {
  const d = renderDescription(
    {
      format: "html",
      content:
        '<script>bad()</script><p onclick="bad()">Hello<img src="image.png" onerror="bad()"><a href="javascript:bad()">x</a><svg onload="bad()"></svg></p>',
    },
    base + "notes/a.html",
  );
  assert.ok(!/script|onclick|onerror|javascript|svg/.test(d.html));
  assert.match(d.html, /https:\/\/e.test\/notes\/image.png/);
  assert.match(d.text, /Hello/);
});
test("MDX accepts declarative components but refuses execution and arbitrary props", () => {
  assert.match(
    renderDescription(
      { format: "mdx", content: "<Callout>Note</Callout>" },
      base,
    ).html,
    /blockquote/,
  );
  for (const content of [
    'import X from "bad"',
    "Hello {run()}",
    '<Callout onClick="bad">x</Callout>',
    "<Evil/>",
  ])
    assert.throws(
      () => renderDescription({ format: "mdx", content }, base),
      /MDX/,
    );
  assert.match(
    renderDescription({ format: "txt", content: "<script>x</script>" }, base)
      .html,
    /&lt;script&gt;/,
  );
});
test("sidecars use full filename and first available description wins", async () => {
  const items = [{ path: "/a.mp4", metadata: {}, provenance: {} }];
  const sources = [{ id: "s", type: "sidecar", suffixes: [".md", ".txt"] }];
  const r = await attachDescriptions(
    items,
    sources,
    ctx({ [base + "a.mp4.md"]: "# Hello", [base + "a.mp4.txt"]: "Later" }),
  );
  assert.match(r.items[0].description.html, /Hello/);
  assert.doesNotMatch(r.items[0].description.html, /Later/);
});
test("JSON descriptions attach to inventory paths", async () => {
  const j = {
    version: 1,
    basePath: "/",
    descriptions: [{ path: "a.mp4", format: "md", content: "**JSON**" }],
  };
  const jr = await attachDescriptions(
    [{ path: "/a.mp4" }],
    [{ id: "j", type: "description-json", url: base + "notes.json" }],
    ctx({ [base + "notes.json"]: JSON.stringify(j) }),
  );
  assert.match(jr.items[0].description.html, /<strong>JSON/);
});

test("a failing description source cannot partially win over a complete fallback", async () => {
  const first = {
    version: 1,
    basePath: "/",
    descriptions: [
      { path: "a.mp4", format: "md", content: "Partial" },
      { path: "b.mp4", format: "md", url: "missing.md" },
    ],
  };
  const second = {
    version: 1,
    basePath: "/",
    descriptions: [{ path: "a.mp4", format: "txt", content: "Fallback" }],
  };
  const result = await attachDescriptions(
    [{ path: "/a.mp4" }, { path: "/b.mp4" }],
    [
      { id: "first", type: "description-json", url: base + "first.json" },
      { id: "second", type: "description-json", url: base + "second.json" },
    ],
    ctx({
      [base + "first.json"]: JSON.stringify(first),
      [base + "second.json"]: JSON.stringify(second),
    }),
  );
  assert.equal(result.items[0].description.text, "Fallback");
  assert.equal(result.sources[0].state, "failed");
});
