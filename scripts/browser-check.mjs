// Real-browser smoke test, when localhost/Chromium are available ([VIT-7](../tickets/VIT-7.md)).
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { resolve, extname } from "node:path";
import assert from "node:assert/strict";
const root = resolve("dist");
let origin;
const server = createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(
      new URL(req.url, "http://localhost").pathname,
    );
    const path = resolve(
      root,
      "." + (pathname === "/" ? "/index.html" : pathname),
    );
    if (!path.startsWith(root + "/")) {
      res.writeHead(403).end();
      return;
    }
    const mime =
      {
        ".html": "text/html",
        ".js": "text/javascript",
        ".css": "text/css",
        ".json": "application/json",
        ".wav": "audio/wav",
      }[extname(path)] || "application/octet-stream";
    res.setHeader("content-type", mime);
    if (pathname === "/descriptions.json") {
      const descriptions = JSON.parse(await readFile(path, 'utf8'));
      descriptions.descriptions[0].content += '\n\n<script>window.__vitrinaAttack = true</script><img src="x" onerror="window.__vitrinaAttack = true"><a href="javascript:alert(1)">Unsafe link</a>';
      res.end(JSON.stringify(descriptions));
    } else if (pathname === "/config.json") {
      const c = JSON.parse(await readFile(path, "utf8"));
      c.libraryUrl = '/';
      delete c.site.url;
      c.site.basePath = '/';
      res.end(JSON.stringify(c));
    } else res.end(await readFile(path));
  } catch {
    res.writeHead(404).end();
  }
});
let browser;
try {
  await new Promise((ok, no) => {
    server.once("error", no);
    server.listen(0, ok);
  });
  origin = "http://127.0.0.1:" + server.address().port;
  browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(origin);
  await page.locator("article").waitFor();
  assert.equal(await page.locator("article").count(), 1);
  await page.getByRole('searchbox').fill('small');
  await page.locator('.suggestions a').waitFor();
  assert.match(await page.locator('.suggestions a').first().innerText(), /A small beginning/);
  await page.getByRole('searchbox').fill('');
  await page.getByRole("searchbox").fill("nothing-matches");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByText("No files match.", { exact: false }).waitFor();
  await page.getByRole("link", { name: "Clear", exact: true }).click();
  await page
    .getByRole("link", { name: "A small beginning", exact: true })
    .click();
  await page.locator("audio").waitFor();
  assert.match(
    await page.locator(".description").innerText(),
    /Welcome to Vitrina/,
  );
  assert.equal(await page.evaluate(() => window.__vitrinaAttack), undefined);
  assert.equal(await page.locator('.description script, .description [onerror], .description a[href^="javascript:"]').count(), 0);
  await page.route('**/files.json', route => route.fulfill({ status: 503, body: 'offline' }));
  await page.getByRole('button', { name: 'Refresh collection' }).click();
  await page.getByText('Showing the previous complete catalog.', { exact: false }).waitFor();
  await page.getByRole('link', { name: 'All files' }).click();
  await page.locator('article').waitFor();
  assert.equal(await page.locator('article').count(), 1);
  await page.unroute('**/files.json');
  await page.goto(origin.replace('127.0.0.1', 'localhost'));
  await page.getByRole('link', { name: 'A small beginning', exact: true }).click();
  await page.locator('audio').waitFor();
  assert.match(await page.locator('audio').getAttribute('src'), /^http:\/\/localhost:/);
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  await mkdir(".vitrina", { recursive: true });
  await page.screenshot({
    path: ".vitrina/mobile-preview.png",
    fullPage: true,
  });
  assert.deepEqual(errors, []);
  console.log(
    "Desktop search/navigation and mobile layout smoke checks passed.",
  );
} finally {
  await browser?.close();
  await new Promise((r) => server.close(r));
}
