// Copies the game art this site uses from ../assets into ./assets, so the site folder stands on its own.
import { mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
const scenes = ['title', 'meadow1', 'bamboo1', 'neon1', 'coast1', 'volcano1', 'frost1', 'arcade1', 'castle1'];
const files = [
  ...scenes.flatMap(s => ['sky', 'far', 'mid', 'near', 'fg'].map(l => `scenes/${s}/${l}.png`)),
  'sprites/bard/bard_battle_sheet.png', 'sprites/kitten/kitten_sheet.png',
  ...['static_slime', 'noise_king', 'conductor', 'kitsune', 'owl', 'coraldragon', 'titan', 'organist', 'mecha'].map(e => `sprites/enemies/${e}_sheet.png`),
  'fx/fx_note_bolt_sheet.png', 'fx/fx_spell_hit_sheet.png', 'fx/fx_sparkle_sheet.png',
  'ui/logo.png', 'ui/logo_small.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png', 'promo/poster_1080x1350.png', 'promo/poster_wide_1920x1080.png',
];
let n = 0;
for (const f of files) {
  const from = join('..', 'assets', f), to = join('assets', f);
  if (!existsSync(from)) { console.error('Missing in the game: ' + from); process.exitCode = 1; continue; }
  mkdirSync(dirname(to), { recursive: true }); copyFileSync(from, to); n++;
}
console.log(`Copied ${n} files into site/assets`);
