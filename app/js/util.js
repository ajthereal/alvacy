/* util.js - small helpers: safe HTML templating, dates, numbers, icons, image resizing, toasts.
   html`` raw(s) esc(v) str(safe)                       templating (everything interpolated is escaped)
   ymd today parseYmd addDays addMonths daysBetween fmtDate fmtDateY fmtDow fmtTime dateOfIso ago partOfDay
   dayNumber(client) dayNumberOn(client, 'YYYY-MM-DD')  1-based programme day
   num(v) fmtNum(v, d) fmtDelta(v, d)
   firstName(name)   honorific kept: 'Ibu Dewi Lestari' -> 'Ibu Dewi'
   coachName(name)   'AJ Jonathan' -> 'Coach AJ'
   initials(name) waLink(phone, text) uuid() errMsg(e)
   icon(name)        today progress meals plate coach needs clients me review team camera back chev check plus copy wa bell print lock share plusbox
   toast(msg, 'ok'|'error') busy(btn, fn, onError) formError(form, msg)
   resizeImage(file, {max, quality, ratio45, square}) -> Blob */

// ---------- Safe HTML templating ----------
// html`...` escapes every interpolated value unless it is itself html`` output (or raw()).
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Safe(String(s ?? ''));
export function esc(v) {
  return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function part(v) {
  if (v instanceof Safe) return v.s;
  if (Array.isArray(v)) return v.map(part).join('');
  if (v === null || v === undefined || v === false) return '';
  return esc(v);
}
export function html(strings, ...vals) {
  let out = strings[0];
  vals.forEach((v, i) => { out += part(v) + strings[i + 1]; });
  return new Safe(out);
}
export const str = (s) => (s instanceof Safe ? s.s : String(s ?? ''));

// ---------- Dates (all "YYYY-MM-DD" in the device's local time) ----------
const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => ymd(new Date());
export function parseYmd(s) { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); }
export function addDays(s, n) { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); }
export function addMonths(s, n) { const d = parseYmd(s); const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); d.setDate(Math.min(day, last)); return ymd(d); }
export function daysBetween(a, b) { return Math.round((parseYmd(b) - parseYmd(a)) / 86400000); }
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const fmtDate = (s) => { if (!s) return ''; const d = parseYmd(s); return `${d.getDate()} ${MON[d.getMonth()]}`; };
export const fmtDateY = (s) => { if (!s) return ''; const d = parseYmd(s); return `${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}`; };
export const fmtDow = (s) => DOW[parseYmd(s).getDay()];
export const fmtTime = (iso) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const dateOfIso = (iso) => ymd(new Date(iso));
export function ago(iso) {
  if (!iso) return 'never';
  const days = daysBetween(dateOfIso(iso), today());
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  return `${days} days ago`;
}
export const partOfDay = () => { const h = new Date().getHours(); return h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'; };
export function dayNumberOn(client, date) { return client?.start_date ? Math.max(1, daysBetween(client.start_date, date) + 1) : 1; }
export const dayNumber = (client) => dayNumberOn(client, today());

// ---------- Numbers ----------
export const num = (v) => (v === null || v === undefined || v === '' || isNaN(Number(v)) ? null : Number(v));
export function fmtNum(v, d = 1) { const n = num(v); return n === null ? '-' : String(Number(n.toFixed(d))); }
export function fmtDelta(v, d = 1) {
  const n = num(v); if (n === null) return '';
  const r = Number(n.toFixed(d)); if (r === 0) return '0';
  return (r > 0 ? '+' : '−') + Math.abs(r).toFixed(d).replace(/\.0+$/, '');
}

// ---------- Text ----------
const TITLES = new Set('ibu bu bapak pak ko koko ci cici ce cece mas mbak kak kakak om tante sis bro dr drs ir h hj pdt mr mrs ms'.split(' '));
const isTitle = (w) => TITLES.has(w.toLowerCase().replace(/\.$/, ''));
const words = (name) => String(name || '').trim().split(/\s+/).filter(Boolean);
export function firstName(name) {
  const w = words(name); if (!w.length) return 'there';
  let i = 0; while (i < w.length - 1 && isTitle(w[i])) i++;
  return w.slice(0, i + 1).join(' ');
}
export function coachName(name) {
  const n = String(name || '').trim();
  return !n ? 'your coach' : /^coach\s/i.test(n) ? firstName(n.replace(/^coach\s+/i, '')).replace(/^/, 'Coach ') : 'Coach ' + firstName(n);
}
export function initials(name) {
  const w = words(name); while (w.length > 1 && isTitle(w[0])) w.shift();
  return w.slice(0, 2).map((x) => x[0]?.toUpperCase() || '').join('') || '?';
}
export function waLink(phone, text) {
  let d = String(phone || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('0')) d = '62' + d.slice(1);
  return `https://wa.me/${d}${text ? '?text=' + encodeURIComponent(text) : ''}`;
}
export function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); });
}
export function errMsg(e) {
  const m = e?.message || e?.error_description || e?.error || String(e || 'Something went wrong');
  if (/failed to fetch|networkerror|\bload failed|network request/i.test(m)) return 'Could not reach the server. Check your internet connection and try again.';
  return m;
}

// ---------- Icons (Tabler-style, 24px stroke) ----------
const P = {
  today: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/>',
  progress: '<path d="M4 19V5M4 19h16"/><path d="M7 15l4-4 3 3 5-6"/>',
  meals: '<path d="M5 8h3l1.5-2h5L16 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.2"/>',
  coach: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/>',
  needs: '<path d="M10 5a2 2 0 1 1 4 0 7 7 0 0 1 4 6v3a2 2 0 0 0 2 2H4a2 2 0 0 0 2-2v-3a7 7 0 0 1 4-6"/><path d="M9 17v1a3 3 0 0 0 6 0v-1"/>',
  clients: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20v-1a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v1"/><path d="M16 4.5a3.2 3.2 0 0 1 0 6M21 20v-1a5 5 0 0 0-3.5-4.8"/>',
  review: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4h6v3H9zM9 13l2 2 4-4"/>',
  team: '<path d="M3 20l4-9 4 9M5 16h4"/><path d="M13 20V6l7 3-7 3"/>',
  camera: '<path d="M5 8h3l1.5-2h5L16 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.2"/>',
  back: '<path d="M15 6l-6 6 6 6"/>',
  chev: '<path d="M9 6l6 6-6 6"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  wa: '<path d="M3 21l1.7-5A8.5 8.5 0 1 1 8 19.3z"/><path d="M9 10c0 3 2 5 5 5l1.5-1.5-2-1-1 .8c-1-.4-1.8-1.2-2.2-2.2l.8-1-1-2z"/>',
  bell: '<path d="M10 5a2 2 0 1 1 4 0 7 7 0 0 1 4 6v3a2 2 0 0 0 2 2H4a2 2 0 0 0 2-2v-3a7 7 0 0 1 4-6"/><path d="M9 17v1a3 3 0 0 0 6 0v-1"/>',
  plate: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/>',
  me: '<circle cx="12" cy="8" r="3.6"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  share: '<path d="M12 15V4M8 7.5l4-4 4 4"/><path d="M7 11H5v9h14v-9h-2"/>',
  plusbox: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/>',
  print: '<path d="M7 9V4h10v5M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2"/><rect x="7" y="14" width="10" height="6"/>',
};
export const icon = (name) => raw(`<svg class="b-ic" viewBox="0 0 24 24" aria-hidden="true">${P[name] || ''}</svg>`);

// ---------- Toasts and busy buttons ----------
export function toast(msg, kind = 'ok') {
  const box = document.getElementById('toasts');
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = msg;
  el.dataset.at = Date.now();
  if (kind === 'error') {
    const x = document.createElement('button');
    x.type = 'button'; x.className = 'toast-x'; x.setAttribute('aria-label', 'Close this message');
    x.addEventListener('click', () => el.remove());
    el.appendChild(x);
  }
  box.appendChild(el);
  const life = kind === 'error' ? 8000 : 3000;
  setTimeout(() => el.classList.add('out'), life - 400);
  setTimeout(() => el.remove(), life);
}
// On a new page: drop old success messages, keep the one that came with the move.
export function clearToasts() {
  document.querySelectorAll('#toasts .toast:not(.error)').forEach((el) => { if (Date.now() - el.dataset.at > 500) el.remove(); });
}
// Runs fn while the button shows a spinner and is disabled. Errors become a toast (or go to onError).
export async function busy(btn, fn, onError) {
  if (btn?.dataset.busy) return;
  if (btn) { btn.dataset.busy = '1'; btn.classList.add('busy'); btn.setAttribute('aria-busy', 'true'); }
  try { return await fn(); }
  catch (e) { console.error(e); const m = errMsg(e); if (onError) onError(m); else toast(m, 'error'); }
  finally { if (btn) { delete btn.dataset.busy; btn.classList.remove('busy'); btn.removeAttribute('aria-busy'); } }
}
export function formError(form, msg) {
  let el = form.querySelector('[data-err]');
  if (!el) { el = document.createElement('div'); el.className = 'err'; el.setAttribute('data-err', ''); form.prepend(el); }
  el.textContent = msg || ''; el.hidden = !msg;
  if (msg) el.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

// ---------- Image resizing (done on the device before every upload) ----------
async function loadBitmap(file) {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { /* fall through */ }
  }
  return await new Promise((res, rej) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => { URL.revokeObjectURL(url); res(img); };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('That file could not be read as a photo. Please choose a JPEG or PNG image.')); };
    img.src = url;
  });
}
// opts: {max: longest side px, quality: 0..1, ratio45: crop centre to 4:5 portrait, square: crop centre 1:1}
export async function resizeImage(file, { max = 1280, quality = 0.75, ratio45 = false, square = false } = {}) {
  const bmp = await loadBitmap(file);
  const w0 = bmp.width, h0 = bmp.height;
  let sx = 0, sy = 0, sw = w0, sh = h0;
  if (ratio45 || square) {
    const target = square ? 1 : 4 / 5;
    if (w0 / h0 > target) { sw = Math.round(h0 * target); sx = Math.round((w0 - sw) / 2); }
    else { sh = Math.round(w0 / target); sy = Math.round((h0 - sh) / 2); }
  }
  const k = Math.min(1, max / Math.max(sw, sh));
  const cw = Math.max(1, Math.round(sw * k)), ch = Math.max(1, Math.round(sh * k));
  const c = document.createElement('canvas'); c.width = cw; c.height = ch;
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cw, ch);
  ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, cw, ch);
  if (bmp.close) bmp.close();
  const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', quality));
  if (!blob) throw new Error('Could not compress the photo on this device. Try a smaller photo.');
  return blob;
}
