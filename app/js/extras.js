/* extras.js - coach screens added later: the Nu Skin challenge pack (compare day 0 with the latest review and
   build a ZIP in the browser) and the Day 90 lifestyle step. */
import { html, raw, busy, toast, num, fmtNum, fmtDelta, fmtDate, fmtDateY, today, dayNumber, daysBetween, addMonths, addDays, firstName, errMsg, esc } from './util.js';
import * as api from './api.js';
import { S, actions, inputs, back, lede, chip, navigate, reroute } from './shell.js';
import { OMRON, TAPE, coachDone, reviewLabel, rawReorder, shownReorder } from './plan.js';

export function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  return url;
}
const slug = (s) => String(s || 'client').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'client';

// =================== CHALLENGE PACK ===================
const BODY = ['front', 'back', 'left', 'right'];
const PHOTO_KINDS = [...BODY, ...BODY.map((k) => 'modest_' + k), ...OMRON.map((o) => 'omron_' + o.f)];
const KIND_NAME = (k) => (k.startsWith('omron_') ? 'Omron ' + (OMRON.find((o) => 'omron_' + o.f === k)?.label || k.slice(6)).toLowerCase() : k.startsWith('modest_') ? 'Modest ' + k.slice(7) : k[0].toUpperCase() + k.slice(1));
const NUM_ROWS = [...OMRON.map((o) => ({ f: o.f, label: o.label, unit: o.unit, d: o.d })), ...TAPE.map((t) => ({ f: t.f, label: t.label, unit: 'cm', d: 1 }))];
let pack = null; // {c, a, b, rows, files, warnings, url}

async function packData(id) {
  const c = await api.getClient(id);
  if (!c) throw new Error('This client was not found.');
  const [reviews, photos] = await Promise.all([api.getReviews(id), api.getPhotos(id)]);
  const done = coachDone(reviews).sort((x, y) => (x.review_date + x.created_at).localeCompare(y.review_date + y.created_at));
  const a = done[0] || null; const b = done.length > 1 ? done[done.length - 1] : null;
  const map = (r) => { const m = {}; if (r) photos.filter((p) => p.review_id === r.id).forEach((p) => { m[p.kind] = p.path; }); return m; };
  const rows = NUM_ROWS.map((n) => { const x = a ? num(a[n.f]) : null, y = b ? num(b[n.f]) : null; return { ...n, a: x, b: y, ch: x !== null && y !== null ? y - x : null }; });
  const dayB = a && b ? Math.max(0, daysBetween(a.review_date, b.review_date)) : null;
  return { c, a, b, rows, dayB, pa: map(a), pb: map(b), reviews };
}
export async function challengeView({ id }) {
  pack = await packData(id);
  const { c, a, b, rows, dayB, pa, pb } = pack;
  const dayLabel = dayB === null ? 'Latest' : `Day ${dayB}`;
  const have = (m) => PHOTO_KINDS.filter((k) => m[k]).length;
  const photoBox = (title, m, r) => html`<div class="b-card pad stack-sm"><div class="between"><span class="b-label"><b>${title}</b></span><span class="b-sub">${r ? fmtDate(r.review_date) : 'no review'} · ${have(m)} of ${PHOTO_KINDS.length} photos</span></div>
    <div class="chips">${PHOTO_KINDS.map((k) => html`<span class="b-chip sm ${m[k] ? 'teal' : 'fill'}">${m[k] ? '✓ ' : ''}${KIND_NAME(k)}</span>`)}</div></div>`;
  return { html: html`${back('#/client/' + c.id, c.full_name)}
    <h1 class="b-title">Challenge <em>pack</em></h1>
    ${lede(`${c.full_name}.`, 'Day 0 against the latest review, with photos, ready for the Nu Skin challenge.')}
    ${!a ? html`<p class="err">There is no finished review yet, so there is nothing to compare. Finish the kickstart first.</p>` : ''}
    ${a && !b ? html`<p class="err">Only the first review is done so far. The latest column stays empty until a second review is finished.</p>` : ''}
    <div class="b-card"><div class="b-row pk-head"><span class="grow b-sub">Measurement</span><span class="pk b-sub">Day 0</span><span class="pk b-sub">${dayLabel}</span><span class="pk b-sub">Change</span></div>
      ${rows.map((r) => html`<div class="b-row pk-row"><span class="grow b-label">${r.label}${r.unit ? html` <small class="b-sub">${r.unit}</small>` : ''}</span><span class="pk b-num">${fmtNum(r.a, r.d)}</span><span class="pk b-num">${fmtNum(r.b, r.d)}</span><span class="pk b-num chg">${r.ch === null ? '' : fmtDelta(r.ch, r.d)}</span></div>`)}</div>
    ${photoBox('Day 0 photos', pa, a)}${photoBox(dayLabel + ' photos', pb, b)}
    <div class="err" data-err hidden></div>
    <div data-pack-status class="b-sub center" aria-live="polite"></div>
    <button class="b-btn" data-act="packDownload" ${a ? '' : 'disabled'}>Download pack</button>
    <p class="b-sub center">A ZIP with summary.csv, a printable summary.html and every photo that exists. Missing photos are listed as warnings.</p>`, opts: { tab: 'clients' } };
}
const csvCell = (v) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
actions.packDownload = async (el) => {
  const status = document.querySelector('[data-pack-status]'); const errBox = document.querySelector('[data-err]');
  const say = (m) => { if (status) status.textContent = m; };
  if (errBox) errBox.hidden = true;
  const { c, a, b, rows, dayB, pa, pb } = pack;
  await busy(el, async () => {
    say('Loading the ZIP tool...');
    let JSZip;
    try { JSZip = (await import('https://cdn.jsdelivr.net/npm/jszip@3/+esm')).default; }
    catch (e) { throw new Error('The ZIP tool could not be loaded. Check your internet connection and try again.'); }
    const zip = new JSZip(); const warnings = [];
    const lblB = dayB === null ? 'latest' : 'day' + dayB;
    // summary.csv
    const csv = [['Measurement', 'Unit', 'Day 0', lblB === 'latest' ? 'Latest' : 'Day ' + dayB, 'Change'].join(',')]
      .concat(rows.map((r) => [r.label, r.unit, r.a ?? '', r.b ?? '', r.ch === null ? '' : Number(r.ch.toFixed(r.d))].map(csvCell).join(','))).join('\n');
    zip.file('summary.csv', '﻿' + csv + '\n');
    // photos
    const items = [];
    PHOTO_KINDS.forEach((k) => {
      if (pa[k]) items.push({ path: pa[k], name: `day0_${k}.jpg` }); else warnings.push(`Missing: day 0 ${KIND_NAME(k).toLowerCase()} photo`);
      if (b) { if (pb[k]) items.push({ path: pb[k], name: `${lblB}_${k}.jpg` }); else warnings.push(`Missing: ${lblB === 'latest' ? 'latest' : 'day ' + dayB} ${KIND_NAME(k).toLowerCase()} photo`); }
    });
    if (!b) warnings.unshift('Only one finished review exists, so there is no latest review to compare.');
    const urls = await api.signedUrls(items.map((i) => i.path));
    let done = 0;
    const queue = [...items];
    const worker = async () => {
      while (queue.length) {
        const it = queue.shift(); say(`Downloading photos ${Math.min(++done, items.length)} of ${items.length}...`);
        try {
          const u = urls[it.path]; if (!u) throw new Error('no link');
          const res = await fetch(u); if (!res.ok) throw new Error('HTTP ' + res.status);
          zip.file('photos/' + it.name, await res.blob());
        } catch (e) { warnings.push(`Could not download ${it.name}: ${errMsg(e)}`); }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    // summary.html
    const tr = rows.map((r) => `<tr><td>${esc(r.label)}</td><td>${esc(r.unit)}</td><td>${esc(fmtNum(r.a, r.d))}</td><td>${esc(fmtNum(r.b, r.d))}</td><td>${esc(r.ch === null ? '' : fmtDelta(r.ch, r.d))}</td></tr>`).join('');
    const warn = warnings.length ? `<h2>Warnings</h2><ul>${warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : '';
    zip.file('summary.html', `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Challenge summary - ${esc(c.full_name)}</title><style>body{font:15px/1.5 Georgia,serif;color:#172554;max-width:720px;margin:32px auto;padding:0 16px}h1{font-weight:400}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ddd;padding:6px 8px;text-align:left}td:nth-child(n+3),th:nth-child(n+3){text-align:right}</style></head><body><h1>${esc(c.full_name)}</h1><p>Start ${esc(fmtDateY(c.start_date))}. Day 0: ${esc(a ? fmtDateY(a.review_date) : '-')}. ${b ? 'Latest: ' + esc(fmtDateY(b.review_date)) + ' (day ' + dayB + ').' : 'No latest review yet.'}</p><table><thead><tr><th>Measurement</th><th>Unit</th><th>Day 0</th><th>${b ? 'Day ' + dayB : 'Latest'}</th><th>Change</th></tr></thead><tbody>${tr}</tbody></table>${warn}<p style="color:#888;font-size:12px">#transformwithST</p></body></html>`);
    if (warnings.length) zip.file('warnings.txt', warnings.join('\n') + '\n');
    say('Packing the ZIP...');
    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
    const name = `challenge-pack-${slug(c.full_name)}.zip`;
    const url = saveBlob(blob, name);
    if (status) status.innerHTML = '';
    if (status) status.append(Object.assign(document.createElement('span'), { textContent: `Pack ready (${(blob.size / 1048576).toFixed(1)} MB). ${warnings.length ? warnings.length + ' warning' + (warnings.length > 1 ? 's' : '') + ' below. ' : ''}If nothing downloaded, ` }),
      Object.assign(document.createElement('a'), { href: url, download: name, textContent: 'tap here to save it', className: 'linkbtn' }));
    if (warnings.length) {
      const ul = document.createElement('ul'); ul.className = 'b-card warn-list';
      warnings.forEach((w) => { const li = document.createElement('li'); li.className = 'b-row'; li.textContent = w; ul.append(li); });
      status.after(ul);
    }
    toast('Challenge pack ready');
  }, (m) => { say(''); if (errBox) { errBox.textContent = 'Could not build the pack: ' + m; errBox.hidden = false; } else toast(m, 'error'); });
};

// =================== LIFESTYLE STEP (day 90) ===================
let lifeDate = null;
export async function lifestyleView({ id }) {
  const c = await api.getClient(id);
  if (!c) throw new Error('This client was not found.');
  const started = c.status === 'lifestyle';
  if (!lifeDate || lifeDate.id !== id) lifeDate = { id, v: started ? rawReorder(c) : (c.plan || {}).next_reorder || addDays(c.start_date, 90) };
  const day = dayNumber(c);
  return { html: html`${back('#/client/' + c.id, c.full_name)}
    <h1 class="b-title">${started ? html`Lifestyle <em>plan</em>` : html`Start the <em>lifestyle</em> plan`}</h1>
    ${lede(day > 90 ? `${firstName(c.full_name)} finished the 90 days.` : `${firstName(c.full_name)} is on day ${day} of 90.`, 'After day 90 the goal is to keep the results steady.')}
    <div class="b-card pad stack-sm"><p class="b-label"><b>What the lifestyle plan is</b></p>
      <p class="b-sub">LifePak and Marine Omega every day, on a monthly repeat order. The daily checklist becomes just those two, plus the 50 : 30 : 20 plate at lunch.</p></div>
    <label class="field"><span>Next reorder</span><input type="date" value="${lifeDate.v}" data-on="lifeDate"></label>
    <p class="b-sub">After this date the reminder moves forward one month at a time. ${started ? '' : 'Default is 90 days after the start.'}</p>
    <div class="err" data-err hidden></div>
    ${started ? html`<button class="b-btn" data-act="lifeSave">Save reorder date</button>
      <button class="b-btn ghost" data-act="lifeReordered">Reordered, set the next month</button>`
      : html`<button class="b-btn" data-act="lifeStart">Start lifestyle plan</button>`}`, opts: { tab: 'clients' } };
}
inputs.lifeDate = (el) => { if (lifeDate) lifeDate.v = el.value; };
const lifeErr = (m) => { const e = document.querySelector('[data-err]'); if (e) { e.textContent = m; e.hidden = !m; } else toast(m, 'error'); };
actions.lifeStart = async (el) => {
  if (!lifeDate?.v) return lifeErr('Choose the next reorder date.');
  await busy(el, async () => {
    lifeErr('');
    await api.mergePlan(lifeDate.id, { omega: true, next_reorder: lifeDate.v }, { status: 'lifestyle' });
    toast('Lifestyle plan started'); const id = lifeDate.id; lifeDate = null; navigate('#/client/' + id);
  }, (m) => lifeErr('Could not start the lifestyle plan: ' + m));
};
actions.lifeSave = async (el) => {
  if (!lifeDate?.v) return lifeErr('Choose the next reorder date.');
  await busy(el, async () => {
    lifeErr(''); await api.mergePlan(lifeDate.id, { next_reorder: lifeDate.v }); toast('Reorder date saved'); reroute();
  }, (m) => lifeErr('Could not save the date: ' + m));
};
actions.lifeReordered = async (el) => {
  await busy(el, async () => {
    lifeErr(''); const next = addMonths(lifeDate.v < today() ? today() : lifeDate.v, 1);
    lifeDate.v = next; await api.mergePlan(lifeDate.id, { next_reorder: next }); toast('Next reorder set for ' + fmtDateY(next)); reroute();
  }, (m) => lifeErr('Could not save the date: ' + m));
};
