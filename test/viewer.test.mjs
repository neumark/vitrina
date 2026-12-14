import { test } from "node:test";
import assert from "node:assert/strict";
import {
  renderItem,
  itemHref,
  route,
} from "../src/viewer.mjs";
const config = {
  libraryUrl: "https://e.test/",
  display: { title: "lesson", filters: ["group"] },
};
const items = Array.from({ length: 30 }, (_, i) => ({
  path: `/${i} clip.mp4`,
  metadata: { lesson: `Lesson ${i}`, group: i % 2 ? "A" : "B" },
  provenance: {},
}));
test("viewer escapes custom metadata", () => {
  assert.match(
    renderItem(
      { ...items[0], metadata: { lesson: "<script>bad</script>" } },
      config,
    ),
    /&lt;script&gt;/,
  );
});
test("full-path item URLs roundtrip and render native player without autoplay", () => {
  const path = "/folder/á % clip.mp4";
  assert.equal(route(itemHref(path)).params.get("path"), path);
  const html = renderItem({ ...items[0], path }, config);
  assert.match(html, /<video controls/);
  assert.doesNotMatch(html, /autoplay/);
  assert.match(html, /%25/);
  assert.match(renderItem(undefined, config), /File not found/);
});
