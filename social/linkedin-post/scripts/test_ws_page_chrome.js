// clickDeep clicks only the control it found, in a real headless Chrome on a local fixture.
// No network, no LinkedIn. Skipped when no Chrome is installed.
// Run: node --test test_ws_page_chrome.js
//
// Regression: a link-preview "Dismiss" scrolled out of view inside the composer had its
// bounding-rect centre over the composer's "Post" button. The click landed on Post and
// LinkedIn published the post immediately instead of scheduling it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const { pageTools } = require('./ws_page');
const { OPEN_SCHEDULE, openSchedule } = require('./ws_publish');

const CHROME = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']
  .find((candidate) => candidate && fs.existsSync(candidate));

// The composer lives in an open shadow root, as LinkedIn's does. The scroller shows
// y 0-400; the target sits at y 500 inside it, so before scrolling its centre is
// (150, 520), which is on the Post button below the scroller.
const COMPOSER = `<div>
  <div id="scroller" style="position:absolute;top:0;left:0;width:600px;height:400px;overflow-y:auto">
    <div style="position:relative;height:1200px">
      <button id="target" aria-label="Dismiss" style="position:absolute;top:500px;left:100px;width:100px;height:40px"><span>x</span></button>
    </div>
  </div>
  <button id="post" style="position:absolute;top:500px;left:0;width:600px;height:60px">Post</button>
</div>`;
const OVERLAY = '<div style="position:fixed;inset:0;background:#0003"></div>';
const TARGET = { tag: 'BUTTON', ariaRe: '^dismiss$' };

async function fixture(browser, extraHtml = '', toolOptions = {}) {
  const page = await browser.newPage();
  await page.setViewport({ width: 800, height: 600 });
  await page.setContent('<body style="margin:0"><div id="host"></div></body>');
  await page.evaluate((html) => {
    const root = document.getElementById('host').attachShadow({ mode: 'open' });
    root.innerHTML = html;
    window.clicks = [];
    root.addEventListener('click', (e) => window.clicks.push(e.target.closest('[id]')?.id || 'none'), true);
  }, COMPOSER + extraHtml);
  return { page, tools: pageTools(page, '/tmp', () => {}, toolOptions), clicks: () => page.evaluate(() => window.clicks) };
}

// Regression: with one post already queued, LinkedIn's clock control is a link whose text is
// the count "1" and whose name, "Scheduled (1)", comes through aria-labelledby. The dump kept
// only controls whose own label named scheduling, so the failed run listed just "Post", and
// the "^scheduled$" match on aria-label never found the link.
const COUNTED_CLOCK = `<div contenteditable="true">post body</div>
  <span id="clock-name" hidden>Scheduled (1)</span>
  <a id="clock" class="clock-with-count" aria-labelledby="clock-name" aria-haspopup="dialog" href="#"
     onclick="event.preventDefault()" style="position:absolute;top:500px;left:620px;width:80px;height:40px">
  <svg aria-label="Clock" width="16" height="16"></svg><span>1</span></a>`;

// Regression: the Dec 2026 composer dropped the clock. Its "Post options" button opens a menu in
// a separate layer; "Scheduled posts" in the same menu opens the queue instead of the dialog.
const OPTIONS_MENU = `<div contenteditable="true">post body</div>
  <button id="options" aria-label="Post options" style="position:absolute;top:500px;left:620px;width:80px;height:40px"
     onclick="this.getRootNode().getElementById('menu').hidden = false">…</button>
  <div id="menu" role="menu" hidden style="position:absolute;top:420px;left:620px">
    <a id="schedule" role="menuitem" href="#" onclick="event.preventDefault()">Schedule this post</a><br>
    <a id="queue" role="menuitem" href="#" onclick="event.preventDefault()">Scheduled posts</a></div>`;

test('clickDeep on Chrome', { skip: !CHROME && 'no Chrome installed' }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
  t.after(() => browser.close());

  await t.test('a target scrolled out of view is clicked, never the Post button under its old centre', async () => {
    const { tools, clicks } = await fixture(browser);
    assert.strictEqual(await tools.clickDeep(TARGET), true);
    assert.deepStrictEqual(await clicks(), ['target']);
  });

  await t.test('a target covered by another element is refused and nothing is clicked', async () => {
    const { tools, clicks } = await fixture(browser, OVERLAY);
    assert.strictEqual(await tools.clickDeep(TARGET), false);
    assert.deepStrictEqual(await clicks(), []);
  });

  await t.test('a control that is not on the page is reported missing and nothing is clicked', async () => {
    const { tools, clicks } = await fixture(browser);
    assert.deepStrictEqual([await tools.deepCenter({ tag: 'BUTTON', textExact: 'Schedule' }),
      await tools.clickDeep({ tag: 'BUTTON', textExact: 'Schedule' })], [null, false]);
    assert.deepStrictEqual(await clicks(), []);
  });

  await t.test('a button named in neverClick is refused even when it is the target', async () => {
    const { tools, clicks } = await fixture(browser, '', { neverClick: ['Post'] });
    assert.strictEqual(await tools.clickDeep({ tag: 'BUTTON', textExact: 'Post' }), false);
    assert.deepStrictEqual(await clicks(), []);
  });

  await t.test('a control named through aria-labelledby is found by that name', async () => {
    const { tools } = await fixture(browser, COUNTED_CLOCK);
    assert.notStrictEqual(await tools.deepCenter({ tag: 'A', ariaRe: '^scheduled \\(1\\)$' }), null);
  });

  await t.test('the schedule link is opened when a queued post adds its count to the name', async () => {
    const { tools, clicks } = await fixture(browser, COUNTED_CLOCK);
    assert.strictEqual(await tools.clickFirst(OPEN_SCHEDULE), true);
    assert.deepStrictEqual(await clicks(), ['clock']);
  });

  await t.test('the schedule dialog is opened from the post options menu when there is no clock', async () => {
    const { tools, clicks } = await fixture(browser, OPTIONS_MENU, { neverClick: ['Post'] });
    assert.strictEqual(await openSchedule(tools), true);
    assert.deepStrictEqual(await clicks(), ['options', 'schedule']);
  });

  await t.test('a visible target is clicked through its label child', async () => {
    const { tools, clicks } = await fixture(browser);
    assert.strictEqual(await tools.clickDeep({ tag: 'BUTTON', textExact: 'Post' }), true);
    assert.deepStrictEqual(await clicks(), ['post']);
  });
});

test('saveControls on Chrome', { skip: !CHROME && 'no Chrome installed' }, async (t) => {
  const os = require('os');
  const path = require('path');
  const puppeteer = require('puppeteer-core');
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
  t.after(() => browser.close());

  await t.test('a control whose label never names scheduling is still listed, with its inner labels', async () => {
    const { page } = await fixture(browser, COUNTED_CLOCK);
    const outdir = fs.mkdtempSync(path.join(os.tmpdir(), 'controls-'));
    await pageTools(page, outdir, () => {}).saveControls('missing');
    const controls = JSON.parse(fs.readFileSync(path.join(outdir, 'missing.controls.json'), 'utf8'));
    const clock = controls.find((control) => control.attributes.id === 'clock');
    assert.deepStrictEqual([clock.text, clock.innerLabels, clock.attributes.class, clock.visible],
      ['1', ['Clock'], 'clock-with-count', true]);
  });

  await t.test('a control named through aria-labelledby is listed with that name', async () => {
    const { page } = await fixture(browser, COUNTED_CLOCK);
    const outdir = fs.mkdtempSync(path.join(os.tmpdir(), 'controls-'));
    await pageTools(page, outdir, () => {}).saveControls('missing');
    const controls = JSON.parse(fs.readFileSync(path.join(outdir, 'missing.controls.json'), 'utf8'));
    assert.strictEqual(controls.find((control) => control.attributes.id === 'clock').aria, 'Scheduled (1)');
  });
});
