import * as B from '../../js/bookdata.js';
const assert = (c, m) => { if (!c) { console.log('FAIL', m); process.exitCode = 1; } else console.log('ok', m); };
assert(B.parseBookDate('3/12', '2026-12-01') === '2026-12-03', 'd/m near');
assert(B.parseBookDate('28/12', '2027-01-05') === '2026-12-28', 'year back');
assert(B.parseBookDate('03-01-27') === '2027-01-03', 'd-m-yy');
assert(B.parseBookDate('3 Des 2026') === '2026-12-03', 'Indo month');
assert(B.parseBookDate('31/2', '2026-12-01') === null, 'invalid');
assert(B.bookRef({ plan: { book_no: 3, book_page: 12 } }) === 'Book 3, page 12', 'ref');
assert(B.bookRef({ plan: {} }) === '', 'ref empty');
const c = { id: 'c1', start_date: '2026-12-01', plan: {} };
const reviews = [
  { id: 'r0', status: 'done', kind: 'kickstart', review_date: '2026-12-01', created_at: '2026-12-01T01:00', weight: 80 },
  { id: 'p2', status: 'planned', kind: 'review', review_date: '2026-12-15', created_at: 'x' },
];
const res = B.planSave({ client: c, reviews, me: 'u1', today: '2027-01-01', weeks: {
  0: { date: '', vals: { weight: '80', navel: '96' } },
  1: { date: '2026-12-08', vals: { weight: '79,2' } },
  2: { date: '2026-12-16', vals: { weight: '78.5' } },
  3: { date: '2026-12-29', vals: { weight: '78' } },
  4: { date: '2027-01-20', vals: { weight: '77' } },
  5: { date: '', vals: { weight: '720' } } } });
console.log(JSON.stringify(res, null, 1));
assert(res.ops.find(o => o.week === 0).op === 'update' && res.ops.find(o => o.week === 0).row.navel === 96 && !('weight' in res.ops.find(o => o.week === 0).row), 'week0 update only changed');
assert(res.ops.find(o => o.week === 1).row.kind === 'day7' && res.ops.find(o => o.week === 1).row.weight === 79.2, 'week1 insert day7 comma');
assert(res.ops.find(o => o.week === 2).id === 'p2' && res.ops.find(o => o.week === 2).row.status === 'done', 'week2 fills planned');
assert(res.errors.some(e => e.week === 3), 'week3 wrong date');
assert(res.errors.some(e => e.week === 4), 'week4 future');
assert(res.errors.some(e => e.week === 5), 'week5 hard limit');
const fr = B.fromRead({ weeks: [{ week: 0, date: '1/12', weight: 80, muscle_kg: 20, confidence: 0.9 }, { week: 1, date: '8/12', weight: 79, unsure: ['weight'], confidence: 0.5 }], height_cm: 160 }, c);
console.log(JSON.stringify(fr));
assert(fr.weeks[0].vals.muscle === '25' && fr.weeks[1].low[0] === 'weight' && fr.weeks[1].unsure, 'fromRead');
