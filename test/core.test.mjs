import { test } from "node:test";
import assert from "node:assert/strict";
import {
  key,
  urlKey,
  fileURL,
  compose,
  checkConfig,
  validate,
} from "../src/core.mjs";
const result = (records) => ({ complete: true, records });
test("canonical identity preserves Unicode and literal percent; escapes are rejected", () => {
  assert.equal(
    key("intro clip.mp4", "/workshops/"),
    "/workshops/intro clip.mp4",
  );
  const root = "https://example.test/library/";
  const p = "/á/50% clip.mp4";
  assert.equal(urlKey(fileURL(p, root), root, root), p);
  for (const path of ["/../bad", "/a//b", "/a\\b"])
    assert.throws(() => key(path));
  for (const link of [
    "../secret",
    "%2e%2e/secret",
    "a%2fb",
    "https://other.test/x",
  ])
    assert.throws(() => urlKey(link, root, root));
});
test("join membership and deterministic overrides differ from union", () => {
  const inputs = {
    a: result([
      { path: "/a.mp4" },
      { path: "/b.mp4", metadata: { title: "base", tags: ["a"] } },
    ]),
    b: result([
      { path: "/b.mp4", metadata: { title: "other", tags: [] } },
      { path: "/ghost.mp4" },
    ]),
  };
  const items = compose({ op: "join", base: "a", enrich: ["b"] }, inputs);
  assert.equal(items.length, 2);
  assert.equal(items[1].metadata.title, "other");
  assert.deepEqual(items[1].metadata.tags, []);
  assert.equal(items[1].provenance.title, "b");
  assert.equal(compose({ op: "union", sources: ["a", "b"] }, inputs).length, 3);
  assert.throws(() =>
    compose({ op: "union", sources: ["a", "missing"] }, inputs),
  );
});
test("custom schemas replace defaults and validate after merging", () => {
  const schema = {
    type: "object",
    properties: { lesson: { type: "string" } },
    additionalProperties: false,
  };
  assert.equal(
    compose(
      "a",
      { a: result([{ path: "/x", metadata: { lesson: "One" } }]) },
      schema,
    )[0].metadata.lesson,
    "One",
  );
  assert.throws(() =>
    compose(
      "a",
      { a: result([{ path: "/x", metadata: { title: "One" } }]) },
      schema,
    ),
  );
  assert.throws(() =>
    validate("directory", { version: 1, basePath: "/", files: [{}] }),
  );
});
test("config rejects unknown sources and invalid colors", () => {
  const c = {
    version: 1,
    site: { url: "https://e.test/vitrina/", name: "Demo" },
    libraryUrl: "https://e.test/",
    directorySources: [{ id: "a", type: "apache" }],
    inventory: "a",
  };
  checkConfig(c);
  assert.throws(() => checkConfig({ ...c, inventory: "missing" }));
  assert.throws(() =>
    checkConfig({ ...c, site: { ...c.site, colors: { accent: "url(bad)" } } }),
  );
});
