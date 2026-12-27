// Piano Quest storybook site: a 3D pop-up book whose pages are the game's own painted scenes.
// Scroll drives one timeline G (0 = top, 7 = bottom): the book opens, the game plays inside,
// the layers pull apart, pages turn through the eight lands, and the book closes on its cover.
import {
  WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, PlaneGeometry, BoxGeometry,
  MeshBasicMaterial, MeshLambertMaterial, Texture, CanvasTexture, NearestFilter, LinearFilter, SRGBColorSpace,
  HemisphereLight, DirectionalLight, Vector3, DoubleSide, MathUtils
} from 'three';

const GAME_URL = 'https://ajthereal.github.io/piano-quest/';
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = s => document.querySelector(s);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const back = t => { const c = 1.5; t = clamp(t); return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); };
const lerp = (a, b, t) => a + (b - a) * t;

document.querySelectorAll('[data-play]').forEach(a => { a.href = GAME_URL; });
document.querySelectorAll('[data-game]').forEach(a => { a.href = GAME_URL + a.dataset.game; });

/* ---------- scroll: sections set the length of each chapter ---------- */
const secs = [...document.querySelectorAll('.ch')];
const copies = secs.map(s => s.querySelector('.copy'));
const lens = secs.map(s => +s.dataset.len);
const cum = lens.reduce((a, l, i) => (a.push(a[i] + l), a), [0]);
let vh = innerHeight;
function sizeSections() { vh = innerHeight; secs.forEach((s, i) => { s.style.height = Math.round(lens[i] / 100 * vh) + 'px'; }); }
sizeSections();
function targetG() {
  const max = document.documentElement.scrollHeight - innerHeight;
  const u = max > 0 ? clamp(scrollY / max) : 0, pos = u * cum[cum.length - 1];
  let i = 0; while (i < lens.length - 1 && pos >= cum[i + 1]) i++;
  return i + clamp((pos - cum[i]) / lens[i]);
}

/* ---------- loading ---------- */
const SCENES = ['title', 'meadow1', 'bamboo1', 'neon1', 'coast1', 'volcano1', 'frost1', 'arcade1', 'castle1'];
const LAYERS = ['sky', 'far', 'mid', 'near', 'fg'];
const A = 'assets/';
const SPR = {
  bard: { f: 'sprites/bard/bard_battle_sheet.png', w: 48, h: 48, a: { idle: [0, [450, 400, 450, 110]], cast: [1, [120, 120, 120, 120]], release: [3, [140, 160]], hurt: [4, [70, 200, 200, 160]] } },
  kitten: { f: 'sprites/kitten/kitten_sheet.png', w: 28, h: 24, a: { idle: [0, [700, 420, 600, 420, 130]], cheer: [3, [140, 170, 140, 140]] } },
  bolt: { f: 'fx/fx_note_bolt_sheet.png', w: 16, h: 16, a: { fly: [0, [90, 90, 90, 90]] } },
  spark: { f: 'fx/fx_spell_hit_sheet.png', w: 32, h: 32, a: { burst: [0, [60, 60, 60, 60, 60]] } },
};
const foe = (f, w) => ({ f: `sprites/enemies/${f}_sheet.png`, w, h: w, a: { idle: [0, [230, 230, 230, 230]], attack: [1, [200, 90, 170, 140]], hurt: [2, [70, 160, 160]] } });
Object.assign(SPR, { slime: foe('static_slime', 64), king: foe('noise_king', 128), conductor: foe('conductor', 96), kitsune: foe('kitsune', 96), owl: foe('owl', 96), coraldragon: foe('coraldragon', 96), titan: foe('titan', 96), organist: foe('organist', 96), mecha: foe('mecha', 96) });
// who stands on each page: [scene, foe, foe height]
const PAGES = { title: ['king', 3.3], meadow1: ['slime', 1.9], bamboo1: ['kitsune', 2.5], neon1: ['owl', 2.5], coast1: ['coraldragon', 2.6], volcano1: ['titan', 2.7], frost1: ['organist', 2.6], arcade1: ['mecha', 2.6], castle1: ['king', 3.3] };
const LANDS = SCENES.slice(1);

const imgs = new Map();
function load(url) {
  return new Promise((ok, bad) => { const i = new Image(); i.onload = () => { imgs.set(url, i); ok(); }; i.onerror = () => bad(url); i.src = A + url; });
}
function fail(msg) {
  const f = $('#fail'); f.textContent = msg; f.hidden = false;
  if (!$('.poster')) f.insertAdjacentHTML('beforebegin', `<img class="poster" src="${A}promo/poster_1080x1350.png" alt="Piano Quest: the bard and the Noise King">`);
  $('#stage').style.display = 'none';
  // Without the book, the page becomes a plain scrolling page so every word and button shows.
  document.body.classList.add('flat');
  secs.forEach(s => { s.style.height = ''; });
}

let renderer;
try { renderer = new WebGLRenderer({ canvas: $('#stage'), antialias: true, alpha: true, powerPreference: 'high-performance' }); }
catch (e) { renderer = null; }

const urls = [...SCENES.flatMap(s => LAYERS.map(l => `scenes/${s}/${l}.png`)), ...new Set(Object.values(SPR).map(s => s.f)), 'ui/logo.png'];
const results = await Promise.allSettled([...urls.map(load), document.fonts.load('italic 40px Instrument'), document.fonts.load('40px Instrument'), document.fonts.load('26px Jersey')]);
$('#loading').classList.add('done');
const missing = results.filter(r => r.status === 'rejected').map(r => r.reason).filter(r => typeof r === 'string');
if (!renderer) fail('This browser could not draw the 3D storybook, so here is a picture of the game instead. Everything below still works.');
else if (missing.length) fail(`Some pictures of the game did not load (${missing.length}), so the storybook is hidden. Please reload the page.`);
else start();

/* ---------- the 3D book ---------- */
function start() {
  const r = renderer;
  r.setPixelRatio(Math.min(devicePixelRatio, 2));
  r.outputColorSpace = SRGBColorSpace;
  const scene = new Scene();
  const cam = new PerspectiveCamera(30, 1, 0.1, 200);
  scene.add(new HemisphereLight(0xfff6e8, 0x7d6c58, 2.0));
  const sun = new DirectionalLight(0xffefd6, 1.5); sun.position.set(-5, 12, 7); scene.add(sun);

  const pix = url => { const t = new Texture(imgs.get(url)); t.magFilter = t.minFilter = NearestFilter; t.generateMipmaps = false; t.colorSpace = SRGBColorSpace; t.needsUpdate = true; return t; };
  const canvasTex = (w, h, draw, filter = LinearFilter) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.minFilter = t.magFilter = filter; t.anisotropy = 4; return t; };
  const grain = (x, w, h, a = 0.05) => { const d = x.getImageData(0, 0, w, h); for (let i = 0; i < d.data.length; i += 4) { const n = (Math.random() - 0.5) * 255 * a; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n; } x.putImageData(d, 0, 0); };

  // page paper, darker toward the spine
  const paper = side => canvasTex(512, 512, (x, w, h) => {
    x.fillStyle = '#fbf6ec'; x.fillRect(0, 0, w, h); grain(x, w, h, 0.035);
    const g = side > 0 ? x.createLinearGradient(0, 0, w * 0.22, 0) : x.createLinearGradient(w, 0, w * 0.78, 0);
    g.addColorStop(0, 'rgba(120,90,50,.28)'); g.addColorStop(1, 'rgba(120,90,50,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
  });
  const edges = canvasTex(64, 256, (x, w, h) => { for (let y = 0; y < h; y += 2) { x.fillStyle = y % 4 ? '#efe6d4' : '#e0d3bb'; x.fillRect(0, y, w, 2); } });
  const cloth = canvasTex(256, 256, (x, w, h) => { x.fillStyle = '#1f474f'; x.fillRect(0, 0, w, h); x.globalAlpha = .08; for (let i = 0; i < w; i += 3) { x.fillStyle = i % 6 ? '#000' : '#fff'; x.fillRect(i, 0, 1, h); x.fillRect(0, i, w, 1); } x.globalAlpha = 1; grain(x, w, h, 0.05); });
  const cover = canvasTex(1040, 1456, (x, w, h) => {
    x.fillStyle = '#1f474f'; x.fillRect(0, 0, w, h);
    x.globalAlpha = .07; for (let i = 0; i < w; i += 4) { x.fillStyle = i % 8 ? '#000' : '#fff'; x.fillRect(i, 0, 1, h); } for (let i = 0; i < h; i += 4) { x.fillStyle = i % 8 ? '#000' : '#fff'; x.fillRect(0, i, w, 1); } x.globalAlpha = 1;
    grain(x, w, h, 0.05);
    x.strokeStyle = '#d9a441'; x.lineWidth = 6; x.strokeRect(54, 54, w - 108, h - 108); x.lineWidth = 2; x.strokeRect(78, 78, w - 156, h - 156);
    x.imageSmoothingEnabled = false; const L = imgs.get('ui/logo.png'); const s = 2.9; x.drawImage(L, (w - L.width * s) / 2, 330, L.width * s, L.height * s);
    x.fillStyle = '#e9c071'; x.textAlign = 'center'; x.font = 'italic 76px Instrument'; x.fillText('The Stolen Songs', w / 2, 760);
    const B = imgs.get(SPR.bard.f); x.drawImage(B, 0, 0, 48, 48, w / 2 - 168, 860, 336, 336);
    x.font = '40px Instrument'; x.fillStyle = '#d9a441'; x.fillText('A piano adventure', w / 2, h - 150);
  });
  cover.anisotropy = 8;

  // book: right half (back board + page block) stays; left half (cover + left pages) swings on the spine
  const PW = 5, PD = 7, HY = 0.14;
  const book = new Group(); scene.add(book);
  const lam = o => new MeshLambertMaterial(o);
  const clothM = lam({ map: cloth }), edgeM = lam({ map: edges });
  const block = side => { const m = new Mesh(new BoxGeometry(PW, 0.34, PD), [edgeM, edgeM, lam({ map: paper(side) }), edgeM, edgeM, edgeM]); m.position.set(side * PW / 2, -0.17, 0); return m; };
  const board = (side, outer) => { const m = new Mesh(new BoxGeometry(PW + 0.25, 0.14, PD + 0.4), [clothM, clothM, clothM, outer ? lam({ map: cover }) : clothM, clothM, clothM]); m.position.set(side * (PW + 0.25) / 2 - side * 0.05, -0.41, 0); return m; };
  book.add(block(1), board(1, false));
  const spine = new Mesh(new BoxGeometry(0.5, 0.2, PD + 0.4), clothM); spine.position.set(0, -0.44, 0); book.add(spine);
  const hinge = new Group(); hinge.position.y = HY; book.add(hinge);
  const leftHalf = new Group(); leftHalf.position.y = -HY; hinge.add(leftHalf);
  leftHalf.add(block(-1)); const front = board(-1, true); leftHalf.add(front);
  front.geometry.rotateY(Math.PI); // so the cover art reads upright when the book is closed and seen from the front
  const shadowT = canvasTex(256, 256, (x, w, h) => { const g = x.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w / 2); g.addColorStop(0, 'rgba(70,45,20,.55)'); g.addColorStop(1, 'rgba(70,45,20,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h); });
  const floor = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map: shadowT, transparent: true, depthWrite: false }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -0.5; scene.add(floor);

  // the turning leaf, bent along its length
  const SEG = 24;
  const leafGeo = new PlaneGeometry(PW, PD, SEG, 1); leafGeo.rotateX(-Math.PI / 2); leafGeo.translate(PW / 2, 0, 0);
  const leafX0 = Array.from({ length: leafGeo.attributes.position.count }, (_, i) => leafGeo.attributes.position.getX(i));
  const leaf = new Mesh(leafGeo, lam({ map: paper(1) })); leaf.visible = false; hinge.add(leaf);
  // the back of the turning leaf names the land that is coming
  const NAMES = { meadow1: 'Melody Meadow', bamboo1: 'Bamboo Isles', neon1: 'Neon Alley', coast1: 'Carnival Coast', volcano1: 'Volcano Stage', frost1: 'Frost Cathedral', arcade1: 'Starlight Arcade', castle1: "Noise King's Castle" };
  const leafBackM = lam({ side: 1 }); const leafBack = new Mesh(leafGeo, leafBackM); leaf.add(leafBack);
  const backTex = {};
  const titleTex = id => backTex[id] || (backTex[id] = canvasTex(512, 716, (x, w, h) => {
    x.fillStyle = '#fbf6ec'; x.fillRect(0, 0, w, h); grain(x, w, h, 0.035);
    const g = x.createLinearGradient(w, 0, w * 0.8, 0); g.addColorStop(0, 'rgba(120,90,50,.25)'); g.addColorStop(1, 'rgba(120,90,50,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h);
    x.save(); x.translate(w / 2, h / 2); x.scale(-1, 1);
    x.textAlign = 'center'; x.fillStyle = '#b0452c'; x.font = '26px Jersey'; x.fillText('CHAPTER ' + (LANDS.indexOf(id) + 1), 0, -52);
    x.fillStyle = '#1d1626'; x.font = `italic ${NAMES[id].length > 15 ? 50 : 62}px Instrument`; x.fillText(NAMES[id], 0, 12);
    x.strokeStyle = '#d9a441'; x.lineWidth = 2; x.beginPath(); x.moveTo(-60, 44); x.lineTo(60, 44); x.stroke(); x.restore();
  }));
  function turnLeaf(th) {
    leaf.visible = th > 0.001 && th < Math.PI - 0.001;
    if (!leaf.visible) return;
    const p = leafGeo.attributes.position, step = PW / SEG, cols = [];
    let x = 0, y = 0.02; cols.push([x, y]);
    for (let s = 1; s <= SEG; s++) { const a = th - 0.55 * Math.sin(th) * Math.pow(s / SEG, 1.3); x += step * Math.cos(a); y += step * Math.sin(a); cols.push([x, y]); }
    for (let i = 0; i < p.count; i++) { const s = Math.round(leafX0[i] / step); p.setX(i, cols[s][0]); p.setY(i, cols[s][1] - HY + 0.08); }
    p.needsUpdate = true; leafGeo.computeVertexNormals();
  }

  /* ---------- sprites ---------- */
  class Sprite {
    constructor(key, height) {
      this.d = SPR[key]; const t = pix(this.d.f); const W = t.image.width, H = t.image.height;
      t.repeat.set(this.d.w / W, this.d.h / H); this.t = t; this.H = H; this.W = W;
      this.mesh = new Mesh(new PlaneGeometry(height * this.d.w / this.d.h, height), new MeshBasicMaterial({ map: t, transparent: true, alphaTest: 0.08, side: DoubleSide }));
      this.play('idle' in this.d.a ? 'idle' : Object.keys(this.d.a)[0]);
    }
    play(name, loop = true, then = null) { if (!this.d.a[name]) return; this.anim = name; this.loop = loop; this.then = then; this.t0 = performance.now(); this.frame(0); }
    frame(n) { const [row] = this.d.a[this.anim]; this.t.offset.set(n * this.d.w / this.W, 1 - (row + 1) * this.d.h / this.H); }
    update(now) {
      const [, du] = this.d.a[this.anim]; const total = du.reduce((a, b) => a + b, 0);
      let e = RM ? 0 : now - this.t0;
      if (!this.loop && e >= total) { if (this.then) { const n = this.then; this.then = null; this.play(n); } else this.frame(du.length - 1); return; }
      e %= total; let n = 0; while (e >= du[n]) { e -= du[n]; n++; } this.frame(n);
    }
  }

  /* ---------- the pop-up: five layers on hinges, plus the actors ---------- */
  const POP = [{ z: -2.75, w: 9.7 }, { z: -1.75, w: 9.3 }, { z: -0.75, w: 8.9 }, { z: 0.35, w: 8.5 }, { z: 1.45, w: 8.1 }];
  const contact = canvasTex(8, 64, (x, w, h) => { const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(60,35,15,.5)'); g.addColorStop(1, 'rgba(60,35,15,0)'); x.fillStyle = g; x.fillRect(0, 0, w, h); });
  const pop = new Group(); book.add(pop);
  const layers = POP.map((L, i) => {
    const h = L.w * 9 / 16, hg = new Group(); hg.position.set(0, 0, L.z); pop.add(hg);
    const face = new Mesh(new PlaneGeometry(L.w, h), new MeshBasicMaterial({ transparent: true, alphaTest: 0.04, side: DoubleSide }));
    face.geometry.translate(0, h / 2, 0); hg.add(face);
    const sh = new Mesh(face.geometry, new MeshBasicMaterial({ color: 0x3a2410, transparent: true, opacity: 0.22, alphaTest: 0.04, depthWrite: false }));
    sh.position.set(0.12, -0.06, -0.07); hg.add(sh);
    const ground = new Mesh(new PlaneGeometry(L.w * 0.96, 0.7), new MeshBasicMaterial({ map: contact, transparent: true, depthWrite: false, opacity: 0.5 }));
    ground.rotation.x = -Math.PI / 2; ground.position.set(0, 0.004 + i * 0.002, L.z + 0.36); pop.add(ground);
    return { hg, face, sh, ground, h, base: L.z };
  });
  const actor = (x, z) => { const hg = new Group(); hg.position.set(x, 0, z); pop.add(hg); return hg; };
  const slots = { left: actor(-2.1, 0.95), right: actor(2.15, 0.85), pet: actor(-3.2, 1.2) };
  const bard = new Sprite('bard', 1.45); bard.mesh.geometry.translate(0, 0.72, 0); slots.left.add(bard.mesh);
  const kitten = new Sprite('kitten', 0.62); kitten.mesh.geometry.translate(0, 0.3, 0); slots.pet.add(kitten.mesh);
  const foes = {};
  for (const [id, [key, hh]] of Object.entries(PAGES)) if (!foes[key]) { const s = new Sprite(key, hh); s.mesh.geometry.translate(0, hh / 2 - (key === 'king' ? 0.1 : 0.02), 0); s.mesh.visible = false; slots.right.add(s.mesh); foes[key] = s; }
  const bolt = new Sprite('bolt', 0.55); bolt.mesh.visible = false; pop.add(bolt.mesh);
  const spark = new Sprite('spark', 1.5); spark.mesh.visible = false; pop.add(spark.mesh);

  let shown = null, foe = null;
  const tex = {};
  for (const s of SCENES) tex[s] = LAYERS.map(l => pix(`scenes/${s}/${l}.png`));
  function showPage(id) {
    if (shown === id) return; shown = id;
    layers.forEach((L, i) => { L.face.material.map = tex[id][i]; L.sh.material.map = tex[id][i]; L.face.material.needsUpdate = L.sh.material.needsUpdate = true; });
    const [key, hh] = PAGES[id]; if (foe) foe.mesh.visible = false; foe = foes[key]; foe.mesh.visible = true; foe.play('idle');
    slots.right.position.x = key === 'king' ? 2.35 : 2.15;
  }
  // o: 0 folded flat, 1 standing. spread: how far the layers pull apart (0..1)
  function setPop(o, spread) {
    layers.forEach((L, i) => {
      const r = RM ? (o > 0.5 ? 1 : 0) : back((o - i * 0.09) / 0.62);
      L.hg.rotation.x = -(1 - clamp(r, 0, 1.2)) * Math.PI / 2 * 0.985;
      L.hg.scale.y = 0.25 + 0.75 * clamp(r, 0, 1.1);
      L.hg.position.set(spread * (i - 2) * -0.55, (1 - clamp(r)) * i * 0.012 + spread * (i - 2) * 0.05, L.base + spread * (i - 2) * 1.35);
      L.ground.material.opacity = 0.5 * clamp(r) * (1 - spread);
      L.sh.material.opacity = 0.22 * clamp(r);
      L.face.visible = L.sh.visible = r > 0.01;
    });
    const ra = RM ? (o > 0.5 ? 1 : 0) : back((o - 0.5) / 0.5);
    for (const [k, s] of Object.entries(slots)) {
      s.rotation.x = -(1 - clamp(ra, 0, 1.2)) * Math.PI / 2; s.visible = ra > 0.02;
      s.position.z = { left: 0.95, right: 0.85, pet: 1.2 }[k] + spread * 2 * 1.35;
      s.position.x = ({ left: -2.1, right: foe && foe.d === SPR.king ? 2.35 : 2.15, pet: -3.2 }[k]) + spread * 2 * -0.55;
    }
  }

  /* ---------- HTML pieces anchored to the book ---------- */
  const labelsEl = $('#labels');
  labelsEl.innerHTML = `
    <div class="staff" id="staff"><div class="lbl">Now play</div><svg viewBox="0 0 150 62" id="staffSvg"></svg><div class="say" id="say"></div></div>
    ${[['01', 'Reads real notes on the staff', 1], ['02', 'Plays in time with a band', 2], ['03', 'Right hand, left hand, then both', 3], ['04', 'Six reading levels, at their own pace', 4]].map(([n, t, i]) => `<div class="tag ${i % 2 ? '' : 'r'}" data-l="${i}"><i>${n}</i><b></b><span>${t}</span></div>`).join('')}`;
  const staffEl = $('#staff'), sayEl = $('#say'), staffSvg = $('#staffSvg'), tags = [...document.querySelectorAll('.tag')];
  const NOTES = [{ n: 'E', y: 50, say: "That's E, the bottom line." }, { n: 'G', y: 40, say: "That's G, the second line." }, { n: 'F', y: 45, say: "That's F, the first space." }, { n: 'A', y: 35, say: "That's A, the second space." }];
  function drawStaff(cur, miss) {
    let s = '<g stroke="#1d1626" stroke-width="1">' + [0, 1, 2, 3, 4].map(i => `<line x1="2" x2="148" y1="${10 + i * 10}" y2="${10 + i * 10}"/>`).join('') + '</g>';
    s += '<path d="M14 54c-6-6 2-14 8-10s2 14-6 12-8-14 2-26l6-6c4-5 2-12-2-10s-4 12 0 22l4 22c1 5-6 7-8 3" fill="none" stroke="#1d1626" stroke-width="2.2" stroke-linecap="round"/>';
    NOTES.forEach((q, i) => {
      const x = 46 + i * 27, c = i === cur ? (miss ? '#c0392b' : '#d98b12') : i < cur ? '#1d1626' : 'rgba(29,22,38,.35)';
      s += `<ellipse cx="${x}" cy="${q.y}" rx="5.6" ry="4.2" transform="rotate(-20 ${x} ${q.y})" fill="${c}"/><line x1="${x + 5}" y1="${q.y - 1}" x2="${x + 5}" y2="${q.y - 26}" stroke="${c}" stroke-width="1.5"/>`;
    });
    staffSvg.innerHTML = s;
    sayEl.textContent = cur < 0 ? '' : miss ? 'Oops. The monster laughs.' : NOTES[cur].say;
  }

  /* ---------- the keyboard strip ---------- */
  const keysEl = $('#keys'); let keyEls = [], keyC4 = 0;
  function buildKeys() {
    const n = Math.max(15, Math.round(innerWidth / 34)); keyC4 = Math.floor(n / 2) - 3;
    keysEl.innerHTML = Array.from({ length: n }, (_, i) => { const d = ((i - keyC4) % 7 + 7) % 7; return `<span class="${[0, 1, 3, 4, 5].includes(d) && i < n - 1 ? 'b' : ''}"></span>`; }).join('');
    keyEls = [...keysEl.children];
  }
  buildKeys();
  const WHITE = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 };
  const lightKey = (i, ms = 380) => { const k = keyEls[i]; if (!k) return; k.classList.add('on'); clearTimeout(k._t); k._t = setTimeout(() => k.classList.remove('on'), ms); };
  const chord = () => { if (RM) return; const b = keyC4 + Math.floor(Math.random() * 3); [0, 2, 4].forEach(o => lightKey(b + o, 500)); };

  /* ---------- camera keyframes along G ---------- */
  // [G, target x, y, z, distance, elevation, azimuth, canvas opacity]
  const KEYS = [
    [0.00, 2.6, 0.0, 0.0, 1.05, 62, -24, 1], [0.12, 2.6, 0.0, 0.0, 1.05, 62, -24, 1], [0.82, 0, 1.5, 0, 1.0, 30, -10, 1], [1.05, 0, 1.5, 0, 1.0, 30, -10, 1],
    [1.42, 0, 1.9, 0.6, 0.8, 15, 0, 1], [2.02, 0, 1.9, 0.6, 0.8, 15, 0, 1], [2.10, 0, 1.8, 0, 0.98, 15, 0, 1], [2.45, 0.4, 1.9, 0.4, 1.06, 20, 56, 1],
    [2.80, 0.4, 1.9, 0.4, 1.06, 20, 56, 1], [3.02, 0, 1.9, 0, 0.84, 22, -8, 1], [4.00, 0, 1.9, 0, 0.84, 22, -8, 1], [4.60, 0, 1.4, 0, 1.1, 34, 12, 0.55],
    [5.00, 0, 1.4, 0, 1.14, 36, 2, 0.08], [5.92, 0, 1.4, 0, 1.15, 38, -6, 0.08], [6.15, 2.6, 0, 0, 1.0, 66, -14, 1], [6.55, 2.6, 0, 0, 1.0, 70, -14, 1], [7, 2.6, 0, 0, 1.0, 70, -14, 1],
  ];
  function rigAt(G) {
    let i = 0; while (i < KEYS.length - 2 && G > KEYS[i + 1][0]) i++;
    const a = KEYS[i], b = KEYS[i + 1], t = ease(clamp((G - a[0]) / (b[0] - a[0])));
    return a.map((v, k) => lerp(v, b[k], t));
  }

  /* ---------- page plan: which land, and page turns ---------- */
  const TURNS = [[1.05, 1.38, 'title', 'meadow1'], ...LANDS.slice(0, -1).map((id, k) => [3 + (k + 0.62) / 8, 3 + (k + 1) / 8, id, LANDS[k + 1]])];
  function pageAt(G) {
    for (const [a, b, from, to] of TURNS) if (G >= a && G <= b) { const u = (G - a) / (b - a); return { id: u < 0.5 ? from : to, u }; }
    let id = 'title'; for (const [, b, , to] of TURNS) if (G > b) id = to; return { id, u: -1 };
  }

  /* ---------- size ---------- */
  // On a phone the book sits in the space between the words and the keys, which differs per chapter.
  let W = 1, H = 1, baseD = 20, portrait = true, bottoms = [], keysH = 64, stage = { top: 0, bot: 1 }, stageNow = null;
  function resize() {
    W = innerWidth; H = innerHeight; portrait = !(W / H >= 1 && W >= 760);
    r.setSize(W, H, false); cam.aspect = W / H;
    keysH = keysEl.getBoundingClientRect().height || 64;
    bottoms = copies.map(c => c.getBoundingClientRect().bottom - 14);
    stageNow = null;
  }
  function frameStage(ch) {
    let top = portrait ? Math.min(bottoms[ch] + 8, H * 0.6) : H * 0.08, bot = H - keysH - (portrait ? 6 : 20);
    if (portrait && (ch === 4 || ch === 5)) top = H * 0.42;
    if (!stageNow) stageNow = { top, bot }; else { stageNow.top += (top - stageNow.top) * 0.08; stageNow.bot += (bot - stageNow.bot) * 0.08; }
    const tan = Math.tan(MathUtils.degToRad(cam.fov / 2)), fracH = (stageNow.bot - stageNow.top) / H;
    const fracW = portrait ? 1.04 : 0.56;
    baseD = Math.max(11 / (fracW * 2 * tan * cam.aspect), 6.2 / (Math.max(0.25, fracH) * 2 * tan));
    const cy = (stageNow.top + stageNow.bot) / 2 / H;
    if (portrait) cam.setViewOffset(W, H, 0, -(cy - 0.5) * H, W, H); else cam.setViewOffset(W, H, -(0.66 - 0.5) * W, -(cy - 0.5) * H, W, H);
    cam.updateProjectionMatrix();
  }
  resize();
  let lastW = innerWidth;
  addEventListener('resize', () => { resize(); if (Math.abs(innerWidth - lastW) > 40) { lastW = innerWidth; sizeSections(); buildKeys(); } });

  /* ---------- battle loop for the "How it plays" chapter ---------- */
  let cycle = -1, noteIdx = -1, battleOn = false;
  const P = 1300;
  function battle(now, on) {
    if (!on) { if (battleOn) { battleOn = false; bolt.mesh.visible = spark.mesh.visible = false; bard.play('idle'); foe.play('idle'); drawStaff(-1); } return; }
    if (!battleOn) { battleOn = true; cycle = -1; }
    if (RM) { if (cycle !== 0) { cycle = 0; drawStaff(1, false); bard.play('cast'); bolt.mesh.visible = true; } placeBolt(0.5); return; }
    const c = Math.floor(now / P), e = now % P;
    if (c !== cycle) {
      cycle = c; noteIdx = (noteIdx + 1) % 5;
      if (noteIdx === 4) { drawStaff(3, true); foe.play('attack', false, 'idle'); bard.play('hurt', false, 'idle'); lightKey(keyC4 + WHITE.B, 300); }
      else { drawStaff(noteIdx, false); bard.play('cast', false, 'release'); lightKey(keyC4 + WHITE[NOTES[noteIdx].n]); }
      kitten.play(noteIdx === 3 ? 'cheer' : 'idle', noteIdx !== 3, 'idle');
    }
    const hit = noteIdx !== 4;
    bolt.mesh.visible = hit && e > 300 && e < 820; if (bolt.mesh.visible) { placeBolt((e - 300) / 520); bolt.update(now); }
    if (hit && e >= 820 && e < 820 + 300) { if (!spark.mesh.visible) { spark.mesh.visible = true; spark.play('burst', false); foe.play('hurt', false, 'idle'); } }
    else spark.mesh.visible = false;
    if (spark.mesh.visible) { const p = new Vector3(); slots.right.getWorldPosition(p); pop.worldToLocal(p); spark.mesh.position.set(p.x - 0.2, 1.1, p.z + 0.15); spark.update(now); }
    if (noteIdx === 4) bard.update(now);
  }
  function placeBolt(u) {
    const a = new Vector3(), b = new Vector3(); slots.left.getWorldPosition(a); slots.right.getWorldPosition(b); pop.worldToLocal(a); pop.worldToLocal(b);
    bolt.mesh.position.set(lerp(a.x + 0.5, b.x - 0.4, u), 1.0 + Math.sin(u * Math.PI) * 0.9, lerp(a.z, b.z, u) + 0.1);
  }

  /* ---------- frame ---------- */
  const proj = new Vector3();
  const screen = (v) => { proj.copy(v).project(cam); return [(proj.x + 1) / 2 * W, (1 - proj.y) / 2 * H, proj.z]; };
  let G = RM ? targetG() : 0, lastPage = null, lastCh = -1, prev = performance.now();
  const bar = $('#bar'), hint = $('#hint'), landNo = $('#landNo'), landLis = [...document.querySelectorAll('#lands li')];

  function frame(now) {
    const dt = Math.min(0.05, (now - prev) / 1000); prev = now;
    const tg = targetG();
    G = RM ? tg : G + (tg - G) * (1 - Math.pow(0.0009, dt));
    if (Math.abs(tg - G) < 0.0005) G = tg;

    // copy
    const ch = Math.min(secs.length - 1, Math.floor(G + 0.02));
    if (ch !== lastCh) { copies.forEach((c, i) => c.classList.toggle('on', i === ch)); lastCh = ch; }
    bar.classList.toggle('on', G > 0.9 && G < 6.2);
    hint.style.opacity = G > 0.06 ? 0 : 1;

    // book opening and closing
    const openB = smooth(0.14, 0.78, G) * (1 - smooth(6.05, 6.55, G));
    hinge.rotation.z = -Math.PI * (1 - (RM ? (openB > 0.5 ? 1 : 0) : ease(openB)));
    const pg = pageAt(G);
    if (pg.id !== lastPage) { showPage(pg.id); if (lastPage) chord(); lastPage = pg.id; }
    let o = clamp((openB - 0.3) / 0.7);
    let th = 0;
    if (pg.u >= 0) {
      const u = pg.u; const to = TURNS.find(([a, b]) => G >= a && G <= b)[3];
      if (leafBackM.map !== titleTex(to)) { leafBackM.map = titleTex(to); leafBackM.needsUpdate = true; } o = Math.min(o, u < 0.5 ? 1 - smooth(0, 0.3, u) : smooth(0.5, 0.92, u));
      th = Math.PI * (RM ? (u > 0.5 ? 1 : 0) : ease(clamp((u - 0.12) / 0.72)));
      if (u < 0.12 || u > 0.84) th = 0;
    }
    turnLeaf(th);
    const spread = RM ? (G > 2.25 && G < 2.85 ? 1 : 0) : smooth(2.06, 2.42, G) * (1 - smooth(2.8, 2.98, G));
    setPop(o, spread);
    floor.scale.set(lerp(7.5, 15, openB), 1, 10.5); floor.position.x = lerp(2.6, 0, openB);

    // lands copy
    if (G >= 3 && G < 4.05) {
      const k = Math.min(7, Math.floor((G - 3) * 8 + 0.19));
      landNo.textContent = k + 1; landLis.forEach((li, i) => li.classList.toggle('on', i === k));
    }

    // actors
    const playing = G > 1.38 && G < 2.06 && o > 0.95;
    battle(now, playing);
    if (!playing || noteIdx !== 4) bard.update(now);
    foe.update(now); kitten.update(now);

    // camera
    frameStage(ch);
    const k = rigAt(G); const sway = RM ? 0 : Math.sin(now / 2600) * 1.2;
    const el = MathUtils.degToRad(k[5]), az = MathUtils.degToRad(k[6] + sway), d = baseD * k[4];
    cam.position.set(k[1] + d * Math.cos(el) * Math.sin(az), k[2] + d * Math.sin(el), k[3] + d * Math.cos(el) * Math.cos(az));
    cam.lookAt(k[1], k[2], k[3]);
    r.domElement.style.opacity = k[7];

    // staff card above the duel
    const sOn = playing ? 1 : 0;
    staffEl.style.opacity = sOn;
    if (sOn) {
      const p = new Vector3(portrait ? -1.6 : -2.6, 4.6, 0.8); pop.localToWorld(p); const [x, y] = screen(p);
      staffEl.style.transform = `translate(${Math.max(12, Math.min(W - 184, x - 86))}px,${Math.max(12, y - 60)}px) rotate(-2deg)`;
    }
    // labels on the pulled-apart layers
    const tagOp = spread > 0.6 ? (spread - 0.6) / 0.4 : 0;
    if (tagOp > 0) {
      const pos = tags.map(t => {
        const i = +t.dataset.l, L = layers[i], right = !t.classList.contains('r');
        const p = new Vector3(right ? -POP[i].w * 0.32 : POP[i].w * 0.3, L.h * [0, 0.9, 0.7, 0.45, 0.3][i], 0); L.face.localToWorld(p);
        const [x, y] = screen(p); const wEl = t.offsetWidth;
        return { t, x: Math.max(6, Math.min(W - wEl - 6, right ? x - wEl + 6 : x - 6)), y: y - 12 };
      }).sort((a, b) => a.y - b.y);
      for (let n = 1; n < pos.length; n++) pos[n].y = Math.max(pos[n].y, pos[n - 1].y + 36);
      pos.forEach(q => { q.t.style.transform = `translate(${q.x}px,${q.y}px)`; });
    }
    tags.forEach(t => { t.style.opacity = tagOp; });

    r.render(scene, cam);
    requestAnimationFrame(frame);
  }
  drawStaff(-1);
  requestAnimationFrame(frame);
}
