/* log.js - logging a meal or weight. Stub: builder C writes it. Exports openLogSheet() weighView readingsView */
import { html } from './util.js';
import { sheet, ownTab } from './shell.js';

export function openLogSheet() {
  return sheet(html`<h2 class="sheet-title">What are you <em>logging</em>?</h2>
    <a class="b-card pad" href="#/meals">A meal</a><a class="b-card pad" href="#/weigh">My weight</a>
    <button type="button" class="b-btn ghost" data-act="sheetClose">Close</button>`, { label: 'Log something' });
}
export const weighView = () => ({ html: html`<h1 class="b-display">This week's weight.</h1><p class="b-lede">The weigh-in screen will be here.</p>`, opts: { tab: ownTab('today') } });
export const readingsView = () => ({ html: html`<h1 class="b-display">My readings.</h1><p class="b-lede">Your readings, with edit and delete, will be here.</p>`, opts: { tab: ownTab('progress') } });
