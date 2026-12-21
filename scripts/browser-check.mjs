// Real-browser smoke test including lazy transcript search ([VIT-7](../tickets/VIT-7.md), [VIT-57](../tickets/VIT-57.md), [VIT-21](https://github.com/neumark-family/vitrina-neumark-family/blob/main/tickets/VIT-21.md)).
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve, extname, join } from "node:path";
import assert from "node:assert/strict";
import { buildFulltext } from '../src/fulltext.mjs';
import { buildSuggestions } from '../src/suggestions.mjs';
const root = resolve("dist");
const gedcom = await readFile('test/fixtures/family-tree.ged');
const demoAudio = await readFile(join(root, 'welcome.wav'));
const audio = Buffer.concat([demoAudio, demoAudio.subarray(44)]);
audio.writeUInt32LE(audio.length - 8, 4);
audio.writeUInt32LE(audio.length - 44, 40);
const fulltextConfig = JSON.parse(await readFile('examples/demo/config.json', 'utf8'));
delete fulltextConfig.site.url;
fulltextConfig.site.basePath = '/';
fulltextConfig.libraryUrl = '/';
fulltextConfig.catalogUrl = 'data/current.json';
fulltextConfig.fullText = { transcripts: true };
const release = 'fulltext-fixture';
const data = join(root, 'data'), releaseDir = join(data, 'releases', release);
await mkdir(releaseDir, { recursive: true });
const fulltextCatalog = {
  version: 1, builtAt: '2026-12-10T00:00:00Z', diagnostics: [], sources: [],
  items: [{ path: '/welcome.wav', metadata: { title: 'A small beginning' }, provenance: {},
    description: { html: '<p>Family program.</p><h2>Transcript</h2><p>00:01 Hello family &lt;img src=x onerror=bad&gt;</p>', text: 'Family program.\n\nTranscript\n\n00:01 Hello family <img src=x onerror=window.__fulltextAttack>', source: '/welcome.wav.md' } }],
};
async function fixture(catalog,id) {
  const dir=join(data,'releases',id);
  await mkdir(dir,{recursive:true});
  const {catalogHash}=await buildSuggestions(catalog,fulltextConfig);
  const result=await buildFulltext(catalog,fulltextConfig,join(dir,'fulltext.sqlite'),null,{groups:[],releaseId:id});
  await writeFile(join(data,id+'.json'),JSON.stringify({ version:1, sqlite:{releaseId:id,catalogHash},fullTextUrl:`releases/${id}/fulltext.sqlite` }));
  return result;
}
const demoPointer=JSON.parse(await readFile(join(data,'current.json')));
const demo=JSON.parse(await readFile(join(data,demoPointer.catalogUrl)));
demo.items[0].description.html+='<script>window.__vitrinaAttack=true</script><img src="x" onerror="window.__vitrinaAttack=true">';
demo.items.push({path:'/family-events/reunion/portrait.jpg',metadata:{title:'Family portrait'}},{path:'/family-events/reunion/program.pdf',metadata:{}});
await fixture(demo,'browse-test');
await fixture(fulltextCatalog,release);
await fixture({...demo, items:['/lake/boat.jpg','/lake/letter.pdf','/trees/oak.jpg'].map(path=>({path,metadata:{}}))},'two-collections');
await fixture({...demo, items:['Sample','Broken'].map(name=>({path:`/${name} tree.ged`,metadata:{}}))},'ged');
const largeRelease = 'fulltext-large', largeDir = join(data, 'releases', largeRelease);
await mkdir(largeDir, { recursive: true });
const largeCatalog = { version: 1, builtAt: fulltextCatalog.builtAt, diagnostics: [], sources: [],
  items: Array.from({ length: 5000 }, (_, i) => ({
    path: `/video-${i}.mp4`, metadata: { title: `Video ${i}` }, provenance: {},
    description: { html: `<p>Transcript ${i}</p>`, text: `Transcript\n\n00:01 Family memory ${i} about the gathering.`, source: `/video-${i}.mp4.md` },
  })) };
const largeDatabase=await fixture(largeCatalog,largeRelease);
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
        ".wasm": "application/wasm",
      }[extname(path)] || "application/octet-stream";
    res.setHeader("content-type", mime);
    if (pathname === '/welcome.wav') {
      res.setHeader('Accept-Ranges', 'bytes');
      const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
      if (range) {
        const start = Number(range[1]), end = Math.min(range[2] ? Number(range[2]) : audio.length - 1, audio.length - 1);
        if (start > end) return res.writeHead(416, { 'Content-Range': `bytes */${audio.length}` }).end();
        return res.writeHead(206, { 'Content-Range': `bytes ${start}-${end}/${audio.length}`, 'Content-Length': end - start + 1 }).end(audio.subarray(start, end + 1));
      }
      res.setHeader('Content-Length', audio.length);
      res.end(audio);
    } else if (pathname === '/Sample tree.ged' || pathname === '/Broken tree.ged') {
      res.setHeader('content-type', 'text/vnd.familysearch.gedcom');
      res.end(pathname === '/Sample tree.ged' ? gedcom : '<html>Login page</html>');
    } else if (pathname === "/config.json") {
      const c = JSON.parse(await readFile(path, "utf8"));
      c.catalogUrl='data/browse-test.json';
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
  const main = page.getByRole('navigation', { name: 'Main' });
  // The lit case shows one collection at a time and links to its files.
  const onShow = page.locator('.case');
  await onShow.getByRole('heading', { name: 'reunion' }).waitFor();
  assert.equal(await onShow.getByRole('link', { name: 'Family portrait, Photo' }).getAttribute('href'), '#/file?path=%2Ffamily-events%2Freunion%2Fportrait.jpg');
  await main.getByRole('link', { name: 'Collections' }).click();
  await page.getByRole('searchbox', { name: 'Find a collection' }).fill('zzz');
  await page.getByRole('heading', { name: 'No collection has that name' }).waitFor();
  await page.getByRole('searchbox', { name: 'Find a collection' }).fill('REÚN');
  await page.locator('.folder-card').getByRole('link', { name: 'reunion' }).waitFor();
  await page.getByRole('button', { name: 'List' }).click();
  await page.reload();
  await page.locator('.collection-list').getByRole('link', { name: 'reunion' }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'List' }).getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('.folder-card').count(), 0);
  await page.getByRole('link', { name: 'family-events' }).click();
  await page.getByRole('link', { name: /All files under this folder/ }).click();
  await page.waitForURL(/all=1/);
  await page.locator('.card').nth(1).waitFor();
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
  await page.route('**/family-events/reunion/portrait.jpg', route =>
    route.fulfill({ path: 'dist/favicon-32.png', contentType: 'image/png' }));
  await page.locator('.shelf').getByRole('link', { name: 'reunion' }).click();
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Library' }).waitFor();
  await page.locator('.card').first().waitFor();
  assert.equal(await page.locator('.card').count(), 2);
  await page.getByRole('link', { name: 'Photos (1)' }).click();
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 1);
  const thumb = page.locator('.grid .picture img');
  await thumb.scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelector('.grid .picture img')?.naturalWidth === 32);
  const box = await thumb.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForURL(/\/file\?path=%2Ffamily-events%2Freunion%2Fportrait.jpg$/);
  await page.locator('.media-image').waitFor();
  assert.equal(await page.locator('.stand, .thumbnail-grid').count(), 0);
  await page.getByRole('link', { name: 'Forward', exact: true }).waitFor();
  await page.waitForFunction(() => document.activeElement?.id === 'content');
  await page.locator('#site-name').click();
  await page.locator('.shelf').waitFor();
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
  assert.equal(await page.locator('audio').evaluate(audio => audio.paused && audio.controls), true);
  assert.equal(await page.getByRole('link', { name: 'Open file' }).getAttribute('href'), origin + '/welcome.wav');
  assert.notEqual(await page.getByRole('link', { name: 'Download' }).getAttribute('download'), null);
  assert.match(
    await page.locator(".description").innerText(),
    /Welcome to Vitrina/,
  );
  assert.equal(await page.evaluate(() => window.__vitrinaAttack), undefined);
  assert.equal(await page.locator('.transcript').count(), 0);
  assert.equal(await page.locator('.description script, .description [onerror], .description a[href^="javascript:"]').count(), 0);
  await page.route('**/browse-test.json', route => route.fulfill({ status: 503, body: 'offline' }));
  await page.getByRole('button', { name: 'Check for new files' }).click();
  await page.getByText('Showing the previous complete catalog.', { exact: false }).waitFor();
  await main.getByRole('link', { name: 'All files' }).click();
  await page.locator('.card').nth(2).waitFor();
  assert.equal(await page.locator('.card').count(), 3);
  await page.unroute('**/browse-test.json');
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
  const themeSwitch = page.getByRole('combobox', { name: 'Theme' });
  await themeSwitch.focus();
  await page.keyboard.press('d'); // Explicit keyboard shortcut, independent of OS-native select menus.
  assert.equal(await themeSwitch.inputValue(), 'dark', 'keyboard did not select the Dark option');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await page.setViewportSize({ width: 320, height: 844 });
  for (const hash of ['#/collections', '#/browse?path=%2Ffamily-events%2Freunion%2F', '#/?q=family', '#/file?path=%2Fwelcome.wav', '#/']) {
    await page.goto(page.url().split('#')[0] + hash);
    await page.locator('h1').waitFor();
    await page.getByText(/^(Loading|Opening) /).waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'sideways scroll at ' + hash);
  }
  await page.locator('.case').waitFor();
  await mkdir(".vitrina", { recursive: true });
  await page.screenshot({
    path: ".vitrina/mobile-preview.png",
    fullPage: true,
  });
  assert.deepEqual(await page.locator('link[rel="icon"]').evaluateAll(links => links.map(link => link.getAttribute('sizes'))), ['16x16', '32x32']);
  for (const name of ['favicon-16.png', 'favicon-32.png']) {
    const response = await page.request.get(origin + '/' + name);
    assert.equal(response.status(), 200);
    assert.equal((await response.body()).subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  }
  const searchPage = await browser.newPage();
  searchPage.on('pageerror', error => errors.push(error.message));
  await searchPage.route('**/config.json',route=>route.fulfill({json:{...fulltextConfig,operator:undefined,catalogUrl:'data/fulltext-fixture.json'}}));
  await searchPage.goto(origin);
  await searchPage.locator('.card').waitFor();
  await searchPage.getByRole('searchbox').fill('hello');
  assert.equal(await searchPage.locator('.suggestions a').count(), 0);
  await searchPage.getByRole('button', { name: 'Search', exact: true }).click();
  await searchPage.locator('.search-snippet').waitFor();
  assert.match(await searchPage.locator('.search-snippet').innerText(), /Hello family/);
  assert.equal(await searchPage.locator('.search-snippet mark').innerText(), 'Hello');
  await searchPage.getByRole('link', { name: 'Titles and notes' }).click();
  await searchPage.getByText('No files match.', { exact: false }).waitFor();
  await searchPage.getByRole('link', { name: 'Spoken in recordings' }).click();
  await searchPage.locator('.search-snippet').waitFor();
  await searchPage.getByRole('link', { name: 'Play from 0:01' }).click();
  await searchPage.waitForURL(/&t=1/);
  await searchPage.locator('audio').waitFor();
  await searchPage.waitForFunction(() => {
    const audio = document.querySelector('audio');
    return audio?.readyState >= 1 && audio.paused && Math.abs(audio.currentTime - Math.min(1, audio.duration)) < 0.1;
  });
  // Choosing a transcript line moves the player there and marks the line.
  await searchPage.goto(origin + '/#/file?path=%2Fwelcome.wav');
  await searchPage.waitForFunction(() => document.querySelector('audio')?.readyState >= 1 && document.querySelector('audio').currentTime === 0);
  const line = searchPage.getByRole('region', { name: 'Transcript' }).getByRole('button', { name: /Hello family/ });
  await line.click();
  await searchPage.waitForFunction(() => document.querySelector('audio').currentTime >= Math.min(1, document.querySelector('audio').duration) - 0.1);
  assert.equal(await line.getAttribute('aria-current'), 'true');
  assert.doesNotMatch(await searchPage.locator('.description').innerText(), /Hello family/);
  await searchPage.getByRole('link', { name: 'All files' }).click();
  await searchPage.getByRole('heading', { name: 'All files' }).waitFor();
  await searchPage.getByRole('searchbox').fill('onerror');
  await searchPage.getByRole('button', { name: 'Search', exact: true }).click();
  await searchPage.locator('.search-snippet').waitFor();
  assert.match(await searchPage.locator('.search-snippet').innerText(), /<img src=x onerror=/);
  assert.equal(await searchPage.locator('.search-snippet img').count(), 0);
  assert.equal(await searchPage.evaluate(() => window.__fulltextAttack), undefined);
  const casePage = await browser.newPage();
  casePage.on('pageerror', error => errors.push(error.message));
  await casePage.route('**/config.json',route=>route.fulfill({json:{...fulltextConfig,site:{...fulltextConfig.site,caseCollection:'/trees/'},operator:undefined,catalogUrl:'data/two-collections.json'}}));
  await casePage.goto(origin);
  const display = casePage.locator('.case');
  await display.getByRole('heading', { name: 'trees' }).waitFor();
  await display.getByRole('button', { name: 'Show me something else' }).click();
  await display.getByRole('heading', { name: 'lake' }).waitFor();
  await display.getByRole('button', { name: 'Show me something else' }).click();
  await display.getByRole('heading', { name: 'trees' }).waitFor();
  await display.getByRole('link', { name: 'oak.jpg, Photo' }).click();
  await casePage.waitForURL(/#\/file\?path=%2Ftrees%2Foak\.jpg$/);
  await casePage.close();
  const largePage = await browser.newPage();
  largePage.on('pageerror', error => errors.push(error.message));
  const previewRequests = new Set();
  await largePage.route('**/video-*.mp4', route => {
    previewRequests.add(route.request().url());
    return route.fulfill({ status: 404 });
  });
  await largePage.route('**/config.json',route=>route.fulfill({json:{...fulltextConfig,operator:undefined,catalogUrl:'data/fulltext-large.json'}}));
  const requested = largePage.waitForRequest(request => request.url().endsWith('/video-0.mp4'));
  await largePage.goto(origin);
  await largePage.locator('.card').first().waitFor();
  const firstVideo = largePage.locator('.grid .card').first();
  await firstVideo.scrollIntoViewIfNeeded();
  await requested;
  await firstVideo.locator('.scenery').waitFor();
  assert.ok(previewRequests.size < 24, 'offscreen video cards should not fetch media');
  assert.equal(await firstVideo.getByRole('link').getAttribute('href'), '#/file?path=%2Fvideo-0.mp4');
  await largePage.getByRole('searchbox').fill('memory 4999');
  const searchStart = Date.now();
  await largePage.getByRole('button', { name: 'Search', exact: true }).click();
  await largePage.locator('.search-snippet').waitFor();
  const searchMs = Date.now() - searchStart;
  assert.match(await largePage.locator('.search-snippet').innerText(), /memory 4999/);
  assert.ok(searchMs < 10_000, `browser full-text startup/query ${searchMs}ms`);
  console.log(`5k-passage browser SQLite download/start/query: ${largeDatabase.bytes} bytes, ${searchMs}ms`);
  const genealogy = await browser.newPage({ viewport: { width: 320, height: 844 } });
  genealogy.on('pageerror', error => errors.push(error.message));
  const gedRequests = [];
  genealogy.on('request', request => {
    if (/\.(?:ged)$|never-load/.test(new URL(request.url()).pathname)) gedRequests.push(request.url());
  });
  await genealogy.route('**/config.json',route=>route.fulfill({json:{...fulltextConfig,operator:undefined,catalogUrl:'data/ged.json'}}));
  await genealogy.goto(origin);
  const sampleTree = genealogy.locator('.card').getByRole('link', { name: 'Sample tree.ged' });
  await sampleTree.waitFor();
  assert.deepEqual(gedRequests, []);
  await sampleTree.click();
  const tree = genealogy.getByRole('region', { name: 'Family tree' });
  await tree.getByRole('heading', { name: 'Alice Sample' }).waitFor();
  await tree.getByRole('button', { name: 'Bianca Sample' }).waitFor();
  await tree.getByRole('button', { name: /Áron Example/ }).waitFor();
  await tree.getByRole('combobox', { name: 'Tree view' }).selectOption('children');
  await tree.getByRole('button', { name: 'Riley Example' }).waitFor();
  await tree.getByRole('button', { name: 'Jamie Example' }).waitFor();
  await tree.getByRole('searchbox', { name: 'Find a person' }).fill('aron');
  await tree.getByRole('button', { name: /Áron Example/ }).press('Enter');
  await tree.getByRole('heading', { name: 'Áron Example' }).waitFor();
  await tree.getByRole('searchbox').fill('gedcomAttack');
  await tree.getByRole('button', { name: /gedcomAttack/ }).click();
  await tree.getByRole('heading', { name: /gedcomAttack/ }).waitFor();
  assert.equal(await tree.locator('img').count(), 0);
  assert.deepEqual(gedRequests, [origin + '/Sample%20tree.ged']);
  assert.equal(await genealogy.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await genealogy.getByRole('link', { name: 'All files' }).click();
  await genealogy.getByRole('link', { name: 'Broken tree.ged' }).click();
  await genealogy.getByText('This file is not a valid GEDCOM tree.', { exact: false }).waitFor();
  assert.equal(await genealogy.getByRole('link', { name: 'Open file' }).getAttribute('href'), origin + '/Broken%20tree.ged');
  assert.notEqual(await genealogy.getByRole('link', { name: 'Download' }).getAttribute('download'), null);
  await genealogy.close();
  assert.deepEqual(errors, []);
  console.log(
    "Desktop search/navigation and mobile layout smoke checks passed.",
  );
} finally {
  await browser?.close();
  await new Promise((r) => server.close(r));
}
