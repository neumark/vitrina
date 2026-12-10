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
    } else if (pathname === '/files.json') {
      const manifest = JSON.parse(await readFile(path, 'utf8'));
      manifest.files.push({ path: 'family-events/reunion/portrait.jpg', metadata: { title: 'Family portrait' } });
      manifest.files.push({ path: 'family-events/reunion/program.pdf', metadata: {} });
      res.end(JSON.stringify(manifest));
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
  await page.locator('.card').waitFor();
  assert.equal(await page.locator(".card").count(), 1);
  await page.getByRole('link', { name: 'family-events' }).click();
  await page.getByRole('link', { name: /All files under this folder/ }).click();
  await page.locator('.card').first().waitFor();
  assert.equal(await page.locator('.card').count(), 2);
  await page.getByRole('searchbox').fill('portrait');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.waitForURL(/#\/browse\?.*q=portrait/);
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 1);
  assert.equal(await page.locator('.card').count(), 1);
  await page.getByRole('link', { name: 'Search all files' }).click();
  await page.waitForURL(/#\/\?q=portrait/);
  await page.waitForFunction(() => document.querySelectorAll('.folder-card').length === 0);
  assert.equal(await page.locator('.folder-card').count(), 0);
  await page.getByRole('link', { name: 'Clear' }).click();
  await page.getByRole('link', { name: 'family-events' }).click();
  await page.getByRole('link', { name: 'reunion' }).click();
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Library' }).waitFor();
  await page.locator('.card').first().waitFor();
  assert.equal(await page.locator('.card').count(), 2);
  await page.getByRole('link', { name: 'Family portrait' }).click();
  assert.match(page.url(), /\/file\?path=/);
  await page.waitForFunction(() => document.activeElement?.id === 'content');
  await page.getByRole('link', { name: 'All files' }).click();
  await page.locator('.folder-card').waitFor();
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
  await page.locator('.card').waitFor();
  assert.equal(await page.locator('.card').count(), 1);
  await page.unroute('**/files.json');
  await page.goto(origin.replace('127.0.0.1', 'localhost'));
  await page.getByRole('link', { name: 'A small beginning', exact: true }).click();
  await page.locator('audio').waitFor();
  assert.match(await page.locator('audio').getAttribute('src'), /^http:\/\/localhost:/);
  const theme = page.getByRole('combobox', { name: 'Theme' });
  const contrast = () => page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    const luminance = name => {
      const hex = style.getPropertyValue(name).trim();
      const values = [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255)
        .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
      return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
    };
    const background = luminance('--background');
    return Math.min(...['--text', '--accent'].map(name => {
      const [light, dark] = [background, luminance(name)].sort((a, b) => b - a);
      return (light + 0.05) / (dark + 0.05);
    }));
  });
  await theme.selectOption('dark');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  assert.ok(await contrast() >= 4.5);
  await page.reload();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await page.getByRole('combobox', { name: 'Theme' }).selectOption('system');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  await page.getByRole('combobox', { name: 'Theme' }).selectOption('light');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  assert.ok(await contrast() >= 4.5);
  await page.getByRole('combobox', { name: 'Theme' }).focus();
  await page.keyboard.press('d');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await page.setViewportSize({ width: 320, height: 844 });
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
