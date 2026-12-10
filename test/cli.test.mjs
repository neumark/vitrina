import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, access, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  readCredentials,
  authenticatedFetch,
  snapshot,
  bake,
} from "../src/node-tools.mjs";
import { loadCatalog } from "../src/catalog.mjs";
import { validateSuggestions } from '../src/suggestions.mjs';
import { searchFulltext } from '../src/fulltext.mjs';
const base = "https://e.test/";
const config = {
  version: 1,
  site: { url: base + "vitrina/index.html", name: "Test" },
  libraryUrl: base,
  directorySources: [{ id: "files", type: "json", url: base + "files.json" }],
  inventory: "files",
  descriptionSources: [],
};
const fetcher = async (url) =>
  new Response(
    JSON.stringify({ version: 1, basePath: "/", files: [{ path: "a.mp4" }] }),
  );
test("dotenv parsing never evaluates commands and credentials stay at the storage origin", async () => {
  const dir = await mkdtemp(join(tmpdir(), "vitrina-env-"));
  try {
    const file = join(dir, ".env"),
      marker = join(dir, "executed");
    await writeFile(
      file,
      `VITRINA_STORAGEBOX_USER=user\nVITRINA_STORAGEBOX_PASSWORD='$(touch ${marker})'\n`,
    );
    const c = await readCredentials(file);
    assert.match(c.password, /\$\(touch/);
    await assert.rejects(access(marker));
    let headers;
    const f = authenticatedFetch(base, c, async (u, o) => {
      headers = o.headers;
      return new Response("ok");
    });
    await f(base);
    assert.ok(headers.get("Authorization"));
    await f("https://docs.google.com/");
    assert.equal(headers.get("Authorization"), null);
    const redirect = authenticatedFetch(
      base,
      c,
      async () =>
        new Response("", {
          status: 302,
          headers: { location: "https://evil.test/" },
        }),
    );
    await assert.rejects(redirect(base), /redirect/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("snapshots preserve records and failed bakes retain the previous pointer", async () => {
  const dir = await mkdtemp(join(tmpdir(), "vitrina-bake-"));
  try {
    const s = await snapshot(
      config,
      base + "vitrina/config.json",
      "files",
      join(dir, "snapshot.json"),
      { fetcher },
    );
    assert.equal(s.records[0].path, "/a.mp4");
    const result = await bake(config, base + "vitrina/config.json", dir, {
      fetcher,
    });
    assert.equal(result.items, 1);
    const before = await readFile(join(dir, "current.json"), "utf8");
    await assert.rejects(
      bake(config, base + "vitrina/config.json", dir, {
        fetcher: async () => new Response("", { status: 403 }),
      }),
    );
    assert.equal(await readFile(join(dir, "current.json"), "utf8"), before);
    const pointer = JSON.parse(before);
    const catalog = JSON.parse(
      await readFile(join(dir, pointer.catalogUrl), "utf8"),
    );
    assert.equal(catalog.items.length, 1);
    const baked = await loadCatalog(
      { ...config, catalogUrl: "data/current.json" },
      base + "vitrina/config.json",
      {
        fetcher: async (url) =>
          new Response(
            url.endsWith("current.json") ? before : JSON.stringify(catalog),
          ),
      },
    );
    const { suggestionsUrl, ...bakedCatalog } = baked;
    assert.deepEqual(bakedCatalog, catalog);
    assert.match(suggestionsUrl, /\/suggestions\.json$/);
    await validateSuggestions(JSON.parse(await readFile(join(dir, pointer.suggestionsUrl), 'utf8')), catalog, config);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("bakes localize images and sidecar source snapshots retain their origin", async () => {
  const dir = await mkdtemp(join(tmpdir(), "vitrina-assets-"));
  try {
    const cfg = {
      ...config,
      descriptionSources: [{ id: "notes", type: "sidecar", suffixes: [".md"] }],
    };
    const fetcher = async (url) => {
      if (url === base + "files.json")
        return new Response(
          JSON.stringify({
            version: 1,
            basePath: "/",
            files: [{ path: "a.mp4" }],
          }),
        );
      if (url === base + "a.mp4.md")
        return new Response("![Diagram](diagram.png)");
      if (url === base + "diagram.png")
        return new Response(new Uint8Array([137, 80, 78, 71]), {
          headers: { "content-type": "image/png" },
        });
      return new Response("", { status: 404 });
    };
    const snap = await snapshot(
      cfg,
      base + "vitrina/config.json",
      "notes",
      join(dir, "notes.json"),
      { fetcher },
    );
    assert.equal(snap.records[0].url, base + "a.mp4.md");
    assert.match(snap.records[0].content, /https:\/\/e.test\/diagram.png/);
    const result = await bake(cfg, base + "vitrina/config.json", dir, {
      fetcher,
    });
    const catalog = JSON.parse(
      await readFile(
        join(dir, "releases", result.release, "catalog.json"),
        "utf8",
      ),
    );
    assert.match(
      catalog.items[0].description.html,
      /\/vitrina\/data\/releases\/.*\/assets\/.*\.png/,
    );
    assert.doesNotMatch(
      catalog.items[0].description.html,
      /src="https:\/\/e.test\/diagram.png/,
    );
    assert.doesNotMatch(JSON.stringify(catalog), /https:\/\/e.test/);
    const previous = await readFile(join(dir, "current.json"), "utf8");
    await assert.rejects(
      bake(cfg, base + "vitrina/config.json", dir, {
        fetcher: async (url) =>
          url.endsWith("diagram.png")
            ? new Response("bad", { status: 403 })
            : fetcher(url),
      }),
    );
    assert.equal(await readFile(join(dir, "current.json"), "utf8"), previous);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('bake releases transcript FTS only when opted in and binds it to the catalog', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'vitrina-fulltext-bake-'));
  try {
    const cfg = { ...config, fullText: { transcripts: true }, descriptionSources: [{ id: 'notes', type: 'sidecar', suffixes: ['.md'] }] };
    const fetcher = async url => url === base + 'files.json'
      ? new Response(JSON.stringify({ version: 1, basePath: '/', files: [{ path: 'a.mp4' }] }))
      : url === base + 'a.mp4.md'
        ? new Response('## Transcript\n\n00:01 Hello family')
        : new Response('', { status: 404 });
    const result = await bake(cfg, base + 'vitrina/config.json', dir, { fetcher });
    const pointer = JSON.parse(await readFile(join(dir, 'current.json'), 'utf8'));
    assert.match(pointer.fullTextUrl, /\/fulltext\.sqlite$/);
    const catalog = JSON.parse(await readFile(join(dir, pointer.catalogUrl), 'utf8'));
    const suggestions = JSON.parse(await readFile(join(dir, pointer.suggestionsUrl), 'utf8'));
    assert.equal(catalog.items.length, 1);
    assert.deepEqual((await searchFulltext(join(dir, pointer.fullTextUrl), suggestions.catalogHash, 'hello'))[0].path, '/a.mp4');
    assert.deepEqual(suggestions.terms.some(([term]) => term === 'hello'), false);
    assert.equal(result.items, 1);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
