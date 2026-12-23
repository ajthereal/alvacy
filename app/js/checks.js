/* checks.js - the one number check used by every form that saves body numbers. Pure logic.
   parseNum(value) -> number | null (empty) | NaN (not a number); comma decimals work
   checkNumber(field, value, last) -> {ok, hard, msg, fix, value}
     ok    true: save without asking
     hard  true: cannot be saved (same limits as the database). false with ok false: needs one tap to accept
     fix   a tenth of the value when that is close to `last` (button "Use 72.0"), else null ("Yes, it is right" when not hard)
     value the parsed number (null when empty)
   fields: weight body_fat visceral bmi bmr body_age muscle waist_p5 navel hips_m5 hips_m10 arm thigh calf antioxidant */
const LIMITS = {
  weight: [20, 350, 'Weight', 'kg'], body_fat: [2, 75, 'Body fat', '%'], visceral: [0, 60, 'Visceral fat', ''], bmi: [8, 90, 'BMI', ''],
  bmr: [400, 6000, 'BMR', 'kcal'], body_age: [5, 120, 'Body age', ''], muscle: [3, 75, 'Muscle', '%'],
  waist_p5: [20, 250, 'Waist', 'cm'], navel: [20, 250, 'Waist', 'cm'], hips_m5: [20, 250, 'Waist', 'cm'], hips_m10: [20, 250, 'Waist', 'cm'],
  arm: [8, 100, 'Arm', 'cm'], thigh: [15, 150, 'Thigh', 'cm'], calf: [10, 100, 'Calf', 'cm'], antioxidant: [0, 100000, 'Antioxidant score', ''],
};
const CM = ['waist_p5', 'navel', 'hips_m5', 'hips_m10', 'arm', 'thigh', 'calf'];

export function parseNum(v) {
  const s = String(v ?? '').trim().replace(',', '.');
  if (!s) return null;
  return /^\d+(\.\d*)?$|^\.\d+$/.test(s) ? Number(s) : NaN;
}
function far(field, v, last) {
  if (last === null) return false;
  if (field === 'weight') return Math.abs(v - last) > last * 0.08;
  if (field === 'body_fat' || field === 'muscle') return Math.abs(v - last) > 6;
  return CM.includes(field) && Math.abs(v - last) > 12;
}
export function checkNumber(field, value, last) {
  const v = parseNum(value);
  const res = (ok, hard, msg, fix = null) => ({ ok, hard, msg, fix, value: Number.isNaN(v) ? null : v });
  if (v === null) return res(true, false, '');
  if (Number.isNaN(v)) return res(false, true, 'Please type a number, such as 72.4.');
  const [lo, hi, label, unit] = LIMITS[field] || [0, Infinity, 'This', ''];
  const prev = parseNum(last); const l = prev === null || Number.isNaN(prev) ? null : prev;
  const out = v < lo || v > hi;
  const odd = far(field, v, l) || (field === 'weight' && v > 200);
  if (!out && !odd) return res(true, false, '');
  const tenth = Math.round(v) / 10;
  const fix = l !== null && tenth >= lo && tenth <= hi && !far(field, tenth, l) ? tenth : null;
  const shown = `${v}${unit === '%' ? '%' : unit ? ' ' + unit : ''}`;
  if (far(field, v, l) && (!out || fix !== null)) return res(false, out, `${shown}? That is far from last time.`, fix);
  if (out) return res(false, true, `${shown}? ${label} has to be between ${lo} and ${hi}${unit === '%' ? '%' : unit ? ' ' + unit : ''}.`, fix);
  return res(false, false, `${shown}? Please check that this is right.`, fix);
}
