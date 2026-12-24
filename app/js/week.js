/* week.js - the last 7 days (ending today) of one client: products ticked, meals, weighed. Pure logic plus two small renderers.
   weekFor(client, ticks, posts, reviews) -> {total, days: [{day, dow, isToday, before, ticks, total, meals, weighed}]}
     ticks: checklist rows {client_id, day, item, done}; posts and reviews may hold other clients too (filtered here)
     total = today's product count; each day has its own total
   weekGrid(week) -> html  Products / Meals / Weight grid (dark = all products or 2+ meals, pale = some, dashed = none, blank before start)
   weekDots(week) -> html  7 dots for a client list (dark = products and a meal, pale = one of them, empty = neither) */
import { html, addDays, today, dateOfIso, fmtDow, num } from './util.js?v=3';
import { buildChecklist } from './plan.js?v=3';

export function weekFor(client, ticks = [], posts = [], reviews = []) {
  const end = today();
  const mine = (x) => !x.client_id || x.client_id === client.id;
  const days = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(end, i - 6);
    const before = !!client.start_date && day < client.start_date;
    const keys = new Set(before ? [] : buildChecklist(client, day).flatMap((g) => g.items.map((x) => x.key)));
    return {
      day, dow: fmtDow(day), isToday: day === end, before,
      ticks: new Set(ticks.filter((t) => mine(t) && t.day === day && t.done !== false && keys.has(t.item)).map((t) => t.item)).size,
      total: keys.size,
      meals: before ? 0 : posts.filter((p) => mine(p) && p.kind === 'meal' && dateOfIso(p.created_at) === day).length,
      weighed: !before && reviews.some((r) => mine(r) && r.status === 'done' && r.review_date === day && num(r.weight) !== null),
    };
  });
  return { total: days[6].total, days };
}
const level = (n, full) => (n <= 0 ? 'none' : n >= full ? 'full' : 'part');

export function weekGrid(week) {
  const { days } = week;
  const live = days.filter((d) => !d.before);
  const summary = `Last 7 days: products taken on ${live.filter((d) => d.ticks).length} of ${live.length} days, ${live.reduce((n, d) => n + d.meals, 0)} meals, weighed ${live.filter((d) => d.weighed).length} times`;
  const cell = (d, cls, text) => (d.before ? html`<span></span>` : html`<span class="wg-c ${cls}">${text}</span>`);
  return html`<div class="week-grid" role="img" aria-label="${summary}"><span></span>${days.map((d) => html`<span class="wg-d ${d.isToday ? 'on' : ''}">${d.dow}</span>`)}
    ${days.some((d) => d.total) ? html`<span class="wg-l">Products</span>${days.map((d) => cell(d, level(d.ticks, d.total), d.ticks || ''))}` : ''}
    <span class="wg-l">Meals</span>${days.map((d) => cell(d, level(d.meals, 2), d.meals || ''))}
    <span class="wg-l">Weight</span>${days.map((d) => cell(d, d.weighed ? 'ink' : 'none', d.weighed ? '✓' : ''))}</div>`;
}
export function weekDots(week) {
  const state = (d) => {
    if (d.before) return 'blank';
    if (!d.total) return d.meals ? 'full' : 'none';
    return d.ticks && d.meals ? 'full' : d.ticks || d.meals ? 'part' : 'none';
  };
  const all = week.days.map(state);
  const label = `Last 7 days: ${all.filter((s) => s === 'full').length} full, ${all.filter((s) => s === 'part').length} partly`;
  return html`<span class="week-dots" role="img" aria-label="${label}">${all.map((s) => html`<i class="${s}"></i>`)}</span>`;
}
