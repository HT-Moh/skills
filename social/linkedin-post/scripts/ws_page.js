// Page helpers shared by every linkedin_ws.js operation: screenshots, finding and clicking
// controls across shadow roots, and page loads with a retry.

const fs = require('fs');
const path = require('path');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// What an operation step returns to stop the run: linkedin_ws.js prints it as the result.
// A step that returns null lets the run continue.
const outcome = (ok, stage, extra = {}) => ({ ok, stage, extra });

// neverClick: texts of buttons clickDeep must never click, whatever spec found them. A
// scheduled post passes ["Post"]: that button publishes immediately.
function pageTools(page, outdir, say, { neverClick = [] } = {}) {
  const snap = async (name) => {
    try { await page.screenshot({ path: path.join(outdir, `${name}.jpg`), type: 'jpeg', quality: 50 }); }
    catch (e) { say(`screenshot ${name} failed: ${e.message}`); }
  };
  // When a control is not found, the screenshot shows what a person sees but not the labels
  // the search matches on. Save every control on the page, not only those whose label names
  // the wanted action: a renamed control is exactly the one such a filter drops.
  const saveControls = async (name) => {
    try {
      const controls = await page.evaluate(listControls);
      fs.writeFileSync(path.join(outdir, `${name}.controls.json`), JSON.stringify(controls, null, 1));
    } catch (e) { say(`controls ${name} failed: ${e.message}`); }
  };
  const findHandle = async (spec) => {
    const handle = await page.evaluateHandle(findDeep, spec);
    const el = handle.asElement();
    if (!el) await handle.dispose();
    return el;
  };
  const withElement = async (spec, use) => {
    const el = await findHandle(spec);
    if (!el) return null;
    try { return await use(el); } finally { await el.dispose(); }
  };
  const deepCenter = (spec) => withElement(spec, (el) => el.evaluate(centerOf));
  // A centre read from the bounding rect can sit over another control: a target scrolled out
  // of view inside the composer once had its centre on "Post", and the click published the
  // post. Scroll the target into view, then click only when the target is the element there.
  const clickDeep = async (spec) => {
    const aim = await withElement(spec, (el) => el.evaluate(aimAt, neverClick));
    if (!aim) return false;
    if (aim.refused) { say(`refused click on ${JSON.stringify(spec)}: ${aim.refused}`); return false; }
    await page.mouse.click(aim.x, aim.y);
    return true;
  };
  const clickFirst = async (specs) => {
    for (const spec of specs) { if (await clickDeep(spec)) return true; }
    return false;
  };
  // Navigate with a retry — LinkedIn's first-paint can exceed a single timeout under load,
  // and every op (auth, metrics) depends on a page load landing. Shared so one fix covers all.
  const gotoRetry = async (u, tries = 2) => {
    for (let i = 0; i < tries; i++) {
      try { await page.goto(u, { waitUntil: 'domcontentloaded', timeout: 60000 }); return true; }
      catch (e) { if (i === tries - 1) throw e; await sleep(1500); }
    }
  };
  return { snap, saveControls, deepCenter, clickDeep, clickFirst, gotoRetry };
}

// The functions below run inside the page: Puppeteer serializes each one on its own, so
// none of them may use a name from this module. That is why findDeep and listControls each
// carry the same `nameOf`: a control's name is its aria-label or, when LinkedIn names it
// through aria-labelledby (the clock once a post is queued), the text of the elements that
// attribute points at.

function findDeep(s) {
  const nameOf = (el) => el.getAttribute('aria-label') || (el.getAttribute('aria-labelledby') || '')
    .split(/\s+/).map((id) => el.getRootNode().getElementById?.(id)?.textContent.trim() || '')
    .filter(Boolean).join(' ');
  const ariaRe = s.ariaRe ? new RegExp(s.ariaRe, 'i') : null;
  const textRe = s.textRe ? new RegExp(s.textRe, 'i') : null;
  const match = (el) => {
    if (s.tag && el.tagName !== s.tag) return false;
    if (s.role && (el.getAttribute && el.getAttribute('role')) !== s.role) return false;
    if (s.notDisabled && el.disabled) return false;
    const aria = el.getAttribute ? nameOf(el) : '';
    const txt = (el.innerText || '').trim();
    if (ariaRe && !ariaRe.test(aria)) return false;
    if (textRe && !textRe.test(el.innerText || '')) return false;
    if (s.textExact != null && txt !== s.textExact) return false;
    if (s.valRe && !new RegExp(s.valRe, 'i').test(el.value || '')) return false;
    if (s.phRe && !new RegExp(s.phRe, 'i').test(el.placeholder || '')) return false;
    return true;
  };
  const walk = (root, test = match) => {
    for (const el of (root.querySelectorAll ? root.querySelectorAll('*') : [])) {
      if (test(el)) return el;
      if (el.shadowRoot) { const hit = walk(el.shadowRoot, test); if (hit) return hit; }
    }
    return null;
  };
  // inComposer: search only the post composer, never the page behind it. The Oct 2026
  // composer is not a role="dialog" element (an empty 46px role="dialog" bar was the only
  // visible one), so the composer is found as the smallest ancestor of the post editor
  // that also holds the "Post" button. Climbing crosses shadow roots through their host.
  const composer = () => {
    const editor = walk(document, (el) => el.getAttribute && el.getAttribute('contenteditable') === 'true');
    for (let node = editor; node; node = node.parentElement || (node.getRootNode && node.getRootNode().host)) {
      if (walk(node, (el) => el.tagName === 'BUTTON' && (el.innerText || '').trim() === 'Post')) return node;
    }
    return null;
  };
  const scope = s.inComposer ? composer() : document;
  return scope ? walk(scope) : null;
}

// Every link and button, shadow roots included. A control's own label can be empty while an
// icon inside it carries the name, so the labels of its descendants are listed too; its
// attributes and ancestor tags are what a new selector would match on.
function listControls() {
  const found = [];
  const nameOf = (el) => el.getAttribute('aria-label') || (el.getAttribute('aria-labelledby') || '')
    .split(/\s+/).map((id) => el.getRootNode().getElementById?.(id)?.textContent.trim() || '')
    .filter(Boolean).join(' ');
  const labelOf = (el) => el.getAttribute('aria-label') || el.getAttribute('title') || '';
  const attributesOf = (el) => Object.fromEntries([...el.attributes]
    .filter((attr) => attr.name !== 'style').map((attr) => [attr.name, attr.value.slice(0, 80)]));
  const pathOf = (el) => {
    const tags = [];
    for (let n = el.parentElement; n && tags.length < 8; n = n.parentElement) {
      tags.push(`${n.tagName}${n.getAttribute('role') ? `[role=${n.getAttribute('role')}]` : ''}`);
    }
    return tags.join(' < ');
  };
  const walk = (root) => {
    for (const el of (root.querySelectorAll ? root.querySelectorAll('*') : [])) {
      if (/^(A|BUTTON)$/.test(el.tagName) || el.getAttribute('role') === 'button') {
        const r = el.getBoundingClientRect();
        found.push({ tag: el.tagName, aria: nameOf(el),
          text: (el.innerText || '').trim().slice(0, 40),
          innerLabels: [...el.querySelectorAll('[aria-label],[title]')].map(labelOf),
          attributes: attributesOf(el), visible: r.width > 0 && r.height > 0, path: pathOf(el) });
      }
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(document);
  return found;
}

function centerOf(el) {
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return null;
  return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
}

function aimAt(el, neverClick) {
  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return { refused: 'not rendered' };
  const x = Math.round(r.x + r.width / 2);
  const y = Math.round(r.y + r.height / 2);
  // document.elementFromPoint stops at a shadow host; descend into each open shadow root.
  let hit = document.elementFromPoint(x, y);
  while (hit && hit.shadowRoot) {
    const inner = hit.shadowRoot.elementFromPoint(x, y);
    if (!inner || inner === hit) break;
    hit = inner;
  }
  const chain = [];
  for (let node = hit; node; node = node.parentElement || (node.getRootNode && node.getRootNode().host)) chain.push(node);
  const forbidden = chain.find((node) => node.tagName === 'BUTTON' && neverClick.includes((node.innerText || '').trim()));
  if (forbidden) return { refused: `"${forbidden.innerText.trim()}" is never clicked in this run` };
  if (chain.includes(el)) return { x, y };
  const cover = hit ? `${hit.tagName} "${(hit.innerText || '').trim().slice(0, 30)}"` : 'nothing';
  return { refused: `covered by ${cover} at ${x},${y}` };
}

module.exports = { sleep, outcome, pageTools };
