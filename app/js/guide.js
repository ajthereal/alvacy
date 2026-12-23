/* guide.js - measuring guide and plan page. Stub: builder C writes it. Exports guideView planPageView */
import { html } from './util.js';
import { ownTab } from './shell.js';
export const guideView = () => ({ html: html`<h1 class="b-display">Measuring guide.</h1><p class="b-lede">The seven measuring points will be here.</p>`, opts: { tab: ownTab('coach') } });
export const planPageView = () => ({ html: html`<h1 class="b-display">Your plan.</h1><p class="b-lede">Which product, when, will be here.</p>`, opts: { tab: 'coach' } });
