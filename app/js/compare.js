/* compare.js - before/after photo compare (client Progress, coach client profile, and a coach's own record with
   compareView({own: true})) and the 1080x1350 share card. */
import { html, busy, toast, num, fmtNum, fmtDate, fmtDateY, daysBetween, errMsg } from './util.js?v=3';
import * as api from './api.js?v=3';
import { S, actions, inputs, back, lede, reroute } from './shell.js?v=3';
import { doneReviews, reviewLabel } from './plan.js?v=3';
import { saveBlob } from './extras.js?v=3';

const ANGLES = ['front', 'back', 'left', 'right'];
const st = {}; // per client: {a, b, angle, blur}
let ctx = null; // {c, reviews, byReview, urls}
let cardBlob = null;

export async function compareView({ id, own = false }) {
  const coach = !!id;
  const c = coach ? await api.getClient(id) : S.client;
  if (!c) throw new Error('This client was not found.');
  const [reviews, photos] = await Promise.all([api.getReviews(c.id), api.getPhotos(c.id)]);
  const byReview = {};
  photos.filter((p) => p.review_id && ANGLES.includes(p.kind)).forEach((p) => { (byReview[p.review_id] = byReview[p.review_id] || {})[p.kind] = p.path; });
  const list = doneReviews(reviews).filter((r) => byReview[r.id]).sort((x, y) => (x.review_date + x.created_at).localeCompare(y.review_date + y.created_at));
  const s = st[c.id] = st[c.id] || { angle: 'front', blur: true };
  if (!list.find((r) => r.id === s.a)) s.a = list[0]?.id;
  if (!list.find((r) => r.id === s.b)) s.b = list[list.length - 1]?.id;
  let urls = {};
  try { urls = await api.signedUrls(Object.values(byReview).flatMap((m) => Object.values(m))); } catch (e) { toast(errMsg(e), 'error'); }
  const tab = coach ? 'clients' : own ? 'me' : 'progress';
  const backHref = coach ? '#/client/' + c.id : own ? '#/me/numbers' : '#/progress';
  const backLabel = coach ? c.full_name : own ? 'My numbers' : 'Progress';
  ctx = { c, coach, own, reviews, list, byReview, urls, s, backHref, backLabel };
  cardBlob = null;
  if (list.length < 1) {
    return { html: html`${back(backHref, backLabel)}<h1 class="b-display flow-title">Compare <em>photos</em></h1>
      ${own ? html`<div class="b-card pad stack-sm empty"><p class="b-label"><b>No photos yet.</b></p><p class="b-sub">Add body photos in a full check and they show up here.</p><a class="b-btn" href="#/me/check">Full check</a></div>`
      : html`<div class="b-card pad empty"><p class="b-label"><b>No review photos yet.</b></p><p class="b-sub">Photos from the coach reviews show up here once the first review is done with photos.</p></div>`}`, opts: { tab } };
  }
  return { html: page(), opts: { tab } };
}
const rv = (id) => ctx.list.find((r) => r.id === id);
const opt = (r, sel) => html`<option value="${r.id}" ${r.id === sel ? 'selected' : ''}>${reviewLabel(ctx.c, r, ctx.reviews)} · ${fmtDate(r.review_date)}</option>`;
function pane(label, r) {
  const path = ctx.byReview[r?.id]?.[ctx.s.angle]; const url = path ? ctx.urls[path] : '';
  return html`<div class="cmp-pane"><div class="cmp-img">${url ? html`<img src="${url}" alt="${label} photo, ${ctx.s.angle}">` : html`<div class="noimg">No ${ctx.s.angle} photo</div>`}</div>
    <p class="b-label"><b>${label}</b></p><p class="b-sub">${r ? fmtDateY(r.review_date) : ''}${r && num(r.weight) !== null ? ' · ' + fmtNum(r.weight) + ' kg' : ''}</p></div>`;
}
function deltaText() {
  const a = rv(ctx.s.a), b = rv(ctx.s.b); if (!a || !b || a.id === b.id) return '';
  const wa = num(a.weight), wb = num(b.weight); const days = daysBetween(a.review_date, b.review_date);
  if (wa === null || wb === null) return `${days} days apart`;
  const d = wb - wa; return `${d <= 0 ? '−' : '+'}${Math.abs(d).toFixed(1)} kg in ${days} days`;
}
function page() {
  const s = ctx.s, a = rv(s.a), b = rv(s.b);
  return html`${back(ctx.backHref, ctx.backLabel)}
    <h1 class="b-display flow-title">Compare <em>photos</em></h1>
    ${lede(deltaText() || 'Pick two days.', 'Same angle, side by side.')}
    <div class="stack-sm"><label class="field"><span>Before</span><select data-on="cmpA">${ctx.list.map((r) => opt(r, s.a))}</select></label>
      <label class="field"><span>After</span><select data-on="cmpB">${ctx.list.map((r) => opt(r, s.b))}</select></label></div>
    <div class="seg" role="group" aria-label="Angle">${ANGLES.map((k) => html`<button type="button" data-act="cmpAngle" data-k="${k}" aria-pressed="${s.angle === k ? 'true' : 'false'}">${k[0].toUpperCase() + k.slice(1)}</button>`)}</div>
    <div class="cmp">${pane('Before', a)}${pane('After', b)}</div>
    <section class="stack-sm"><p class="b-label"><b>Share card</b></p>
      ${ctx.coach ? html`<p class="b-sub">Only make or share this card if ${ctx.c.full_name} has agreed to it.</p>` : html`<p class="b-sub">A 1080 by 1350 picture you can post. Your choice, nothing is shared until you share it.</p>`}
      <button class="b-row switch-row b-card" data-act="cmpBlur" type="button" role="switch" aria-checked="${s.blur}"><span class="grow"><span class="b-label">Blur faces</span><span class="b-sub block">Blurs the top part of each photo.</span></span><span class="sw ${s.blur ? 'on' : ''}" aria-hidden="true"><i></i></span></button>
      <div class="err" data-err hidden></div>
      <button class="b-btn" data-act="cmpMake">Make share card</button>
      <div data-card></div></section>`;
}
inputs.cmpA = (el) => { ctx.s.a = el.value; S.keepScroll = true; reroute(); };
inputs.cmpB = (el) => { ctx.s.b = el.value; S.keepScroll = true; reroute(); };
actions.cmpAngle = (el) => { ctx.s.angle = el.dataset.k; S.keepScroll = true; reroute(); };
actions.cmpBlur = async (el) => {
  ctx.s.blur = !ctx.s.blur;
  el.setAttribute('aria-checked', String(ctx.s.blur)); el.querySelector('.sw')?.classList.toggle('on', ctx.s.blur);
  if (cardBlob) await drawCard();
};

const loadImg = (url) => new Promise((res, rej) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => rej(new Error('A photo could not be loaded for the card. Check your connection and try again.')); i.src = url; });
function cover(g, img, x, y, w, h) {
  const k = Math.max(w / img.width, h / img.height); const sw = w / k, sh = h / k;
  g.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
}
function blurTop(g, x, y, w, h) { // soft blur on the top 20%: shrink and stretch twice (works where ctx.filter does not)
  const bh = Math.round(h * 0.2); const small = document.createElement('canvas'); small.width = Math.max(2, Math.round(w / 28)); small.height = Math.max(2, Math.round(bh / 28));
  const sg = small.getContext('2d'); sg.imageSmoothingEnabled = true; sg.imageSmoothingQuality = 'high';
  sg.drawImage(g.canvas, x, y, w, bh, 0, 0, small.width, small.height);
  g.save(); g.beginPath(); g.rect(x, y, w, bh); g.clip(); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(small, 0, 0, small.width, small.height, x - 6, y - 6, w + 12, bh + 12); g.restore();
}
async function drawCard() {
  const s = ctx.s; const a = rv(s.a), b = rv(s.b);
  const pa = ctx.byReview[a?.id]?.[s.angle], pb = ctx.byReview[b?.id]?.[s.angle];
  if (!pa || !pb) throw new Error(`Both days need a ${s.angle} photo to make a card. Pick another angle or another day.`);
  const [ia, ib] = await Promise.all([loadImg(ctx.urls[pa]), loadImg(ctx.urls[pb])]);
  try { await Promise.all([document.fonts.load('400 150px "Playfair Display"'), document.fonts.load('italic 400 56px "Playfair Display"')]); } catch (e) { /* fall back to Georgia */ }
  const cv = document.createElement('canvas'); cv.width = 1080; cv.height = 1350; const g = cv.getContext('2d');
  const serif = '"Playfair Display", Georgia, serif', sans = 'Geist, system-ui, sans-serif';
  g.fillStyle = '#FAF8F4'; g.fillRect(0, 0, 1080, 1350);
  const pw = 490, ph = 612, y0 = 150, xa = 40, xb = 550;
  g.fillStyle = '#172554'; g.font = `500 28px ${sans}`; g.textBaseline = 'alphabetic';
  g.textAlign = 'left'; g.fillText('BEFORE  ' + fmtDateY(a.review_date), xa, 120);
  g.textAlign = 'right'; g.fillText('AFTER  ' + fmtDateY(b.review_date), xb + pw, 120);
  [[ia, xa], [ib, xb]].forEach(([img, x]) => {
    g.save(); g.beginPath(); g.roundRect ? g.roundRect(x, y0, pw, ph, 22) : g.rect(x, y0, pw, ph); g.clip(); cover(g, img, x, y0, pw, ph); g.restore();
    if (s.blur) { g.save(); g.beginPath(); g.roundRect ? g.roundRect(x, y0, pw, ph, 22) : g.rect(x, y0, pw, ph); g.clip(); blurTop(g, x, y0, pw, ph); g.restore(); }
  });
  const wa = num(a.weight), wb = num(b.weight); const days = Math.max(0, daysBetween(a.review_date, b.review_date));
  g.textAlign = 'center';
  if (wa !== null && wb !== null && wb < wa) {
    g.fillStyle = '#172554'; g.font = `400 170px ${serif}`; g.fillText('−' + (wa - wb).toFixed(1) + ' kg', 540, 1000);
    g.fillStyle = '#EA580C'; g.font = `italic 400 64px ${serif}`; g.fillText(`in ${days} day${days === 1 ? '' : 's'}`, 540, 1100);
  } else {
    g.fillStyle = '#172554'; g.font = `400 120px ${serif}`; g.fillText('My progress', 540, 990);
    g.fillStyle = '#EA580C'; g.font = `italic 400 64px ${serif}`; g.fillText(`${days} day${days === 1 ? '' : 's'} in`, 540, 1100);
  }
  g.fillStyle = '#5B6478'; g.font = `500 34px ${sans}`; g.fillText('#transformwithST', 540, 1270);
  let blob;
  try { blob = await new Promise((res, rej) => cv.toBlob((x) => (x ? res(x) : rej(new Error('empty'))), 'image/png')); }
  catch (e) { throw new Error('The photos came from another web address, so the browser blocked making the card picture. Reload the page and try again. If it keeps happening, tell the coach.'); }
  cardBlob = blob;
  const box = document.querySelector('[data-card]');
  if (box) {
    box.innerHTML = '';
    const img = document.createElement('img'); img.className = 'card-prev'; img.alt = 'Share card preview'; img.src = URL.createObjectURL(blob);
    const row = document.createElement('div'); row.className = 'two';
    row.innerHTML = '<button class="b-btn" data-act="cmpShare">Share</button><button class="b-btn ghost" data-act="cmpSave">Download image</button>';
    box.append(img, row);
  }
}
actions.cmpMake = async (el) => {
  const errBox = document.querySelector('[data-err]'); if (errBox) errBox.hidden = true;
  await busy(el, drawCard, (m) => { if (errBox) { errBox.textContent = m; errBox.hidden = false; } else toast(m, 'error'); });
};
const FILE = () => `transformwithST-${ctx.c.full_name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
actions.cmpSave = () => { if (!cardBlob) return toast('Make the card first.', 'error'); saveBlob(cardBlob, FILE()); toast('Image saved'); };
actions.cmpShare = async () => {
  if (!cardBlob) return toast('Make the card first.', 'error');
  const file = new File([cardBlob], FILE(), { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], text: '#transformwithST' }); }
    catch (e) { if (e?.name !== 'AbortError') toast('Sharing did not work: ' + errMsg(e) + ' The image was downloaded instead.', 'error'), saveBlob(cardBlob, FILE()); }
  } else { saveBlob(cardBlob, FILE()); toast('Sharing is not available here, so the image was downloaded.'); }
};
