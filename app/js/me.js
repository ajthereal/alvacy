/* me.js - the coach's own day, numbers, meals and start screen. Stub: builder C writes it.
   Exports meView meNumbersView meMealsView meStartView */
import { html } from './util.js';
import { S } from './shell.js';

const stub = (title, text) => () => ({ html: html`<h1 class="b-display">${title}</h1><p class="b-lede">${text}</p>
  <p class="b-sub">${S.client ? 'Your own record is started.' : 'You have not started your own tracking yet.'}</p>`, opts: { tab: 'me' } });
export const meView = stub('Me.', 'Your own day will be here.');
export const meNumbersView = stub('My numbers.', 'Your own numbers and trends will be here.');
export const meMealsView = stub('My meals.', 'Your own meal photos will be here.');
export const meStartView = stub('Do it with your clients.', 'Choosing how to start will be here.');
