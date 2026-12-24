/* guide.js - the measuring guide (7 points with drawings) and the plan page (which product, when, doses). */
import { html, raw, today, addDays, dayNumber } from './util.js?v=3';
import { S, back, isCoach, ownTab } from './shell.js?v=3';
import { buildChecklist, doseText, planMode, isLifestyle, TAPE } from './plan.js?v=3';

export const SC_ORDER = ['waist_p5', 'navel', 'hips_m5', 'hips_m10', 'arm', 'thigh', 'calf'];
export const SC_HELP = {
  waist_p5: ['Stand relaxed and breathe out.', 'Find your navel, then measure 5 cm above it.', 'Keep the tape flat and snug, not tight.'],
  navel: ['Stand relaxed and breathe out.', 'Wrap the tape around your waist level with your navel.', 'Keep the tape flat and snug, not tight.'],
  hips_m5: ['Stand relaxed with your feet together.', 'Measure 5 cm below your navel.', 'Keep the tape level all the way round.'],
  hips_m10: ['Stand relaxed with your feet together.', 'Measure 10 cm below your navel.', 'Keep the tape level all the way round.'],
  arm: ['Let your arm hang relaxed at your side.', 'Find the elbow and measure 12 cm above it.', 'Always use the same arm. Do not squeeze.'],
  thigh: ['Stand with your weight on both feet.', 'Measure 15 cm above the top of your knee.', 'Always use the same leg. Keep the tape level.'],
  calf: ['Stand with your weight on both feet.', 'Measure 10 cm below the bottom of your knee.', 'Always use the same leg. Keep the tape level.'],
};
const MARK = { waist_p5: [106, 70, 130], navel: [120, 68, 132], hips_m5: [132, 66, 134], hips_m10: [144, 64, 136], arm: [96, 36, 62], thigh: [186, 74, 126], calf: [226, 76, 122] };
export function bodySvg(f) {
  const [y, x1, x2] = MARK[f];
  return raw(`<svg class="body-svg" viewBox="0 0 200 260" aria-hidden="true"><g fill="none" stroke="#172554" stroke-opacity=".45" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><circle cx="100" cy="28" r="16"/><path d="M72 58q28-8 56 0l10 62q-8 22-12 42H74q-4-20-12-42z"/><path d="M66 62L44 138M134 62l22 76"/><path d="M76 162l4 92h16l4-92M104 162l4 92h16l4-92" transform="translate(-4 0)"/></g><line x1="${x1}" x2="${x2}" y1="${y}" y2="${y}" stroke="#EA580C" stroke-width="3" stroke-dasharray="5 4" stroke-linecap="round"/><circle cx="${x1}" cy="${y}" r="4" fill="#EA580C"/><circle cx="${x2}" cy="${y}" r="4" fill="#EA580C"/></svg>`);
}

export const guideView = () => ({ html: html`
  ${back(isCoach() ? '#/me' : '#/coach', isCoach() ? 'Me' : 'Coach')}
  <h1 class="b-display flow-title">How to <em>measure</em></h1>
  <p class="b-lede pull">Seven points. Same time of day, tape flat, not tight.</p>
  ${SC_ORDER.map((f, i) => html`<section class="b-card pad guide-point">${bodySvg(f)}<div class="grow"><h2 class="b-label"><b>${i + 1}. ${TAPE.find((t) => t.f === f).label}</b></h2>
    <ul>${SC_HELP[f].map((s) => html`<li class="b-sub">${s}</li>`)}</ul></div></section>`)}`, opts: { tab: ownTab('coach') } });

export function planPageView() {
  const c = S.client;
  const groups = buildChecklist(c);
  const day = dayNumber(c);
  const program = planMode(c) === 'program' && !isLifestyle(c);
  const later = program && day <= 15;
  return { html: html`
    ${back('#/coach', 'Coach')}
    <h1 class="b-display flow-title">Which product, <em>when</em></h1>
    <p class="b-lede pull">${program ? `Your doses for today, day ${day}.` : groups.some((g) => g.items.length) ? 'Your daily products.' : 'Your plan has no products. Just log your food and weight.'}${(c.plan || {}).cold_water ? ' Cold water only.' : ''}</p>
    ${groups.map((g) => html`<h2 class="lab">${g.name}</h2><ul class="b-card">${g.items.map((i) => html`<li class="b-row"><span class="grow"><b class="row-t">${i.name}</b><span class="b-sub block">${doseText(i)}</span></span></li>`)}
      ${g.notes.map((n) => html`<li class="b-row note-row"><span class="grow"><b class="row-t">${n.name === g.name ? 'Your plate' : n.name}</b><span class="b-sub block">${n.dose.replace('Photograph it in Meals.', 'Take a photo of it.').replace(/^plate /, '')}</span></span></li>`)}</ul>`)}
    ${later ? html`<p class="b-sub">${day <= 7 ? 'From day 8 some doses go up. ' : ''}${buildChecklist(c, addDays(today(), 16 - day)).some((g) => g.items.some((i) => i.name === 'Jumpstart')) ? '' : 'Jumpstart ends after day 15.'}</p>` : ''}`, opts: { tab: 'coach' } };
}
