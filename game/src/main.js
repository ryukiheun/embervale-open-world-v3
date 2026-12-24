// EMBERVALE — a pixel 2.5D open-world adventure.
// Logical resolution 640x360, integer pixel movement, one fixed palette,
// one light source (upper-left) for every sprite and shadow in the game.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

const VIEW_W = 640;
const VIEW_H = 360;
canvas.width = VIEW_W;
canvas.height = VIEW_H;
ctx.imageSmoothingEnabled = false;

function resize() {
  const scale = Math.max(1, Math.floor(Math.min(innerWidth / VIEW_W, innerHeight / VIEW_H)));
  canvas.style.width = `${VIEW_W * scale}px`;
  canvas.style.height = `${VIEW_H * scale}px`;
  canvas.style.left = `${Math.floor((innerWidth - VIEW_W * scale) / 2)}px`;
  canvas.style.top = `${Math.floor((innerHeight - VIEW_H * scale) / 2)}px`;
}
addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------- palette
// 40 fixed colors. Everything drawn in EMBERVALE comes from this table.
const PALETTE = {
  ink: '#1a1210', shadow: '#241a20', deep: '#2e2233',
  bark: '#4a2f22', barkLight: '#6e4630', wood: '#8a5a36', woodLight: '#b07f4a',
  sand: '#e0b978', sandLight: '#f2d49b', sandDark: '#c1924f',
  grass: '#5d9c4e', grassLight: '#7fbc63', grassDark: '#41763c', moss: '#2f5d3a',
  pine: '#2e6b4f', pineDark: '#1f4d3a', pineLight: '#4a9468',
  water: '#2e7fa8', waterLight: '#5cb3d6', waterDeep: '#1d5a80', foam: '#cfeef2',
  snow: '#eef3f6', snowShade: '#c3d5e2', ice: '#9fd0e4',
  stone: '#8d8578', stoneLight: '#b5ab99', stoneDark: '#5f584c',
  roof: '#b0483a', roofLight: '#d2694f', wall: '#e8d3ac', wallShade: '#c9ab7c',
  ember: '#ff7a2f', emberLight: '#ffb03a', emberCore: '#ffe08a', lava: '#d63c1e',
  ash: '#4c4448', ashLight: '#6e6468',
  gold: '#f4c542', cream: '#f7ead2', skin: '#f0b98a', cloak: '#7a3b8f',
  cloakLight: '#9c5ab5', steel: '#c8ccd4', danger: '#e0403a', heal: '#57c785',
};
const PALETTE_LIST = Object.values(PALETTE);

// ------------------------------------------------------------------- rng
const params = new URLSearchParams(location.search);
const SEED = (parseInt(params.get('seed') || '1', 10) || 1) >>> 0;
const SHOT = params.get('shot') || '';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(SEED * 2654435761);
// Deterministic 2D hash noise in [0,1) for tile variation.
function hash2(x, y) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(SEED, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const lerp = (a, b, t) => a + (b - a) * t;
const dist2 = (ax, ay, bx, by) => (ax - bx) * (ax - bx) + (ay - by) * (ay - by);

// ------------------------------------------------------------------ world
const TILE = 16;
const WORLD_W = 3200; // 200 tiles
const WORLD_H = 2400; // 150 tiles
const TILES_X = WORLD_W / TILE;
const TILES_Y = WORLD_H / TILE;

const T = {
  GRASS: 0, GRASS_DARK: 1, FOREST: 2, DIRT: 3, ROAD: 4, PLAZA: 5,
  SAND: 6, SNOW: 7, ICE: 8, WATER: 9, WATER_DEEP: 10, BRIDGE: 11,
  STONE: 12, ASH: 13, LAVA: 14,
};
const SOLID_TILES = new Set([T.WATER, T.WATER_DEEP, T.LAVA]);

const LANDMARKS = [
  { id: 'village', name: 'Emberfall Village', x: 560, y: 1180, color: PALETTE.roofLight,
    desc: 'Lanterns, a well, and the last warm bread before the wilds.' },
  { id: 'lake', name: 'Mirror Lake Bridge', x: 1450, y: 1050, color: PALETTE.waterLight,
    desc: 'A long plank bridge over water that reflects the whole sky.' },
  { id: 'forest', name: 'Pinewatch Forest', x: 920, y: 430, color: PALETTE.pineLight,
    desc: 'Old pines and older stones. Something glitters between the trunks.' },
  { id: 'ruins', name: 'Sunscar Ruins', x: 2520, y: 1760, color: PALETTE.sand,
    desc: 'Broken pillars of a desert court that worshipped the noon sun.' },
  { id: 'snow', name: 'Frostmere Snowfield', x: 2560, y: 430, color: PALETTE.snow,
    desc: 'Wind-carved snow under the White Spire. Cold, quiet, bright.' },
  { id: 'rift', name: 'The Ember Rift', x: 1850, y: 2050, color: PALETTE.ember,
    desc: 'A crack in the world that glows. The valley takes its name from it.' },
];
const landmark = (id) => LANDMARKS.find((l) => l.id === id);

// Roads connect every landmark; the bridge road crosses the lake.
const ROADS = [
  [[560, 1180], [900, 1120], [1060, 1050], [1840, 1050], [2150, 1250], [2520, 1760]],
  [[560, 1180], [700, 820], [920, 430]],
  [[1840, 1050], [2200, 760], [2560, 430]],
  [[1060, 1250], [1450, 1650], [1850, 2050]],
  [[2520, 1760], [2200, 1980], [1850, 2050]],
  [[920, 430], [1600, 380], [2560, 430]],
];
function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy || 1;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / len2, 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}
function roadDistance(x, y) {
  let best = Infinity;
  for (const road of ROADS) {
    for (let i = 0; i + 1 < road.length; i++) {
      const d = distToSegment(x, y, road[i][0], road[i][1], road[i + 1][0], road[i + 1][1]);
      if (d < best) best = d;
    }
  }
  return best;
}

// Biome shapes ------------------------------------------------------------
const LAKE = { x: 1450, y: 1050, rx: 400, ry: 270 };
const inEllipse = (x, y, e, pad = 0) =>
  ((x - e.x) / (e.rx + pad)) ** 2 + ((y - e.y) / (e.ry + pad)) ** 2 < 1;
// The rift is a glowing fissure along a bent line in the south.
const RIFT_LINE = [[1500, 2240], [1850, 2050], [2150, 2180]];
function riftDistance(x, y) {
  let best = Infinity;
  for (let i = 0; i + 1 < RIFT_LINE.length; i++) {
    best = Math.min(best, distToSegment(x, y, ...RIFT_LINE[i], ...RIFT_LINE[i + 1]));
  }
  return best;
}
function biomeAt(x, y) {
  if (inEllipse(x, y, LAKE)) return 'lake';
  if (riftDistance(x, y) < 90) return 'rift';
  if (y < 640 && x > 1720 + hash2(x >> 6, y >> 6) * 160) return 'snow';
  if (x > 2020 && y > 1240 + hash2(x >> 6, y >> 6) * 160) return 'desert';
  if (dist2(x, y, 560, 1180) < 300 * 300) return 'village';
  if (y < 820 && x < 1750) return 'forest';
  return 'meadow';
}

// Tile generation ---------------------------------------------------------
const tiles = new Uint8Array(TILES_X * TILES_Y);
const tileIndex = (tx, ty) => ty * TILES_X + tx;
function tileAtPx(x, y) {
  const tx = clamp(Math.floor(x / TILE), 0, TILES_X - 1);
  const ty = clamp(Math.floor(y / TILE), 0, TILES_Y - 1);
  return tiles[tileIndex(tx, ty)];
}
function generateTiles() {
  for (let ty = 0; ty < TILES_Y; ty++) {
    for (let tx = 0; tx < TILES_X; tx++) {
      const x = tx * TILE + 8, y = ty * TILE + 8;
      const n = hash2(tx, ty);
      const biome = biomeAt(x, y);
      let t = T.GRASS;
      if (biome === 'forest') t = n < 0.55 ? T.FOREST : T.GRASS_DARK;
      else if (biome === 'meadow') t = n < 0.18 ? T.GRASS_DARK : T.GRASS;
      else if (biome === 'village') t = n < 0.3 ? T.DIRT : T.GRASS;
      else if (biome === 'desert') t = T.SAND;
      else if (biome === 'snow') t = n < 0.16 ? T.ICE : T.SNOW;
      else if (biome === 'lake') {
        const depth = ((x - LAKE.x) / LAKE.rx) ** 2 + ((y - LAKE.y) / LAKE.ry) ** 2;
        t = depth < 0.45 ? T.WATER_DEEP : T.WATER;
      } else if (biome === 'rift') {
        const d = riftDistance(x, y);
        t = d < 26 + n * 14 ? T.LAVA : d < 58 ? T.ASH : T.DIRT;
      }
      // Village plaza around the well.
      if (dist2(x, y, 560, 1180) < 92 * 92) t = T.PLAZA;
      // Ruin court floor.
      if (dist2(x, y, 2520, 1760) < 150 * 150 && n > 0.12) t = T.STONE;
      // Roads last, so they stay walkable; over water they become bridge.
      const rd = roadDistance(x, y);
      if (rd < 26) {
        if (t === T.WATER || t === T.WATER_DEEP) t = Math.abs(y - LAKE.y) < 30 ? T.BRIDGE : t;
        else if (t !== T.LAVA) t = rd < 17 ? T.ROAD : T.DIRT;
      }
      tiles[tileIndex(tx, ty)] = t;
    }
  }
}
generateTiles();

// ------------------------------------------------------------- objects
// {type,x,y,r,solid,variant,seed} — x,y is the ground point (feet).
const objects = [];
function addObject(type, x, y, opts = {}) {
  objects.push({
    type, x: Math.round(x), y: Math.round(y),
    r: opts.r ?? 10, solid: opts.solid ?? true,
    variant: opts.variant ?? Math.floor(rng() * 4),
    seed: Math.floor(rng() * 1e9),
  });
}
function scatter(type, count, accept, opts = {}) {
  let placed = 0, guard = count * 40;
  while (placed < count && guard-- > 0) {
    const x = 40 + rng() * (WORLD_W - 80);
    const y = 60 + rng() * (WORLD_H - 100);
    const t = tileAtPx(x, y);
    if (SOLID_TILES.has(t) || t === T.ROAD || t === T.BRIDGE || t === T.PLAZA) continue;
    if (roadDistance(x, y) < 44) continue;
    if (!accept(x, y, t)) continue;
    addObject(type, x, y, opts);
    placed++;
  }
}
function buildObjects() {
  // Village: houses ring the plaza, plus well, stalls and lanterns.
  const houses = [[420, 1060], [700, 1060], [400, 1290], [720, 1290], [560, 980], [330, 1180], [800, 1180]];
  houses.forEach(([x, y], i) => addObject('house', x, y, { r: 34, variant: i % 3 }));
  addObject('well', 560, 1180, { r: 18 });
  addObject('stall', 470, 1210, { r: 20 });
  addObject('stall', 655, 1210, { r: 20, variant: 1 });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    addObject('lamp', 560 + Math.cos(a) * 120, 1180 + Math.sin(a) * 120, { r: 6 });
  }
  // Bridge lanterns and rails posts.
  for (let x = 1080; x <= 1820; x += 92) {
    addObject('lamp', x, LAKE.y - 34, { r: 5 });
    addObject('lamp', x + 46, LAKE.y + 34, { r: 5 });
  }
  // Ruins: a ring of pillars, some fallen.
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    addObject(i % 3 === 2 ? 'pillarFallen' : 'pillar',
      2520 + Math.cos(a) * 130, 1760 + Math.sin(a) * 110, { r: 14 });
  }
  addObject('obelisk', 2520, 1700, { r: 16 });
  // Snowfield spire and rift crystals anchor their landmarks.
  addObject('spire', 2560, 400, { r: 30 });
  addObject('crystal', 1850, 1985, { r: 14 });
  addObject('crystal', 1780, 2030, { r: 10, variant: 1 });
  addObject('crystal', 1930, 2040, { r: 10, variant: 2 });
  // Signposts where roads leave the village.
  addObject('sign', 660, 1120, { r: 6 });
  addObject('sign', 640, 1040, { r: 6, variant: 1 });
  addObject('sign', 620, 1300, { r: 6, variant: 2 });

  scatter('pine', 340, (x, y) => biomeAt(x, y) === 'forest', { r: 9 });
  scatter('tree', 150, (x, y) => ['meadow', 'village'].includes(biomeAt(x, y)), { r: 9 });
  scatter('snowPine', 150, (x, y) => biomeAt(x, y) === 'snow', { r: 9 });
  scatter('cactus', 90, (x, y) => biomeAt(x, y) === 'desert', { r: 8 });
  scatter('rock', 130, () => true, { r: 10 });
  scatter('emberRock', 60, (x, y) => biomeAt(x, y) === 'rift', { r: 10 });
  scatter('bush', 170, (x, y) => ['meadow', 'forest', 'village'].includes(biomeAt(x, y)),
    { r: 7, solid: false });
  scatter('flowers', 200, (x, y) => ['meadow', 'village'].includes(biomeAt(x, y)),
    { r: 4, solid: false });
  scatter('reeds', 70, (x, y) => inEllipse(x, y, LAKE, 46) && !inEllipse(x, y, LAKE, -10),
    { r: 4, solid: false });
  objects.sort((a, b) => a.y - b.y);
}
buildObjects();

function isSolidAt(x, y) {
  if (x < 24 || y < 24 || x > WORLD_W - 24 || y > WORLD_H - 24) return true;
  if (SOLID_TILES.has(tileAtPx(x, y))) return true;
  for (const o of objects) {
    if (!o.solid) continue;
    if (Math.abs(o.x - x) > o.r + 8 || Math.abs(o.y - y) > o.r + 8) continue;
    if (dist2(x, y, o.x, o.y) < o.r * o.r) return true;
  }
  return false;
}

// --------------------------------------------------------------- sprites
// Procedural pixel art on offscreen canvases. Light comes from the
// upper-left: highlights sit north-west, cast shadows fall south-east.
function makeSprite(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const px = (x, y, pw, ph, color) => { g.fillStyle = color; g.fillRect(x | 0, y | 0, pw, ph); };
  const shadow = (cx, cy, rx) => {
    g.fillStyle = 'rgba(26,18,16,0.28)';
    g.beginPath(); g.ellipse(cx + rx * 0.35, cy, rx, rx * 0.32, 0, 0, Math.PI * 2); g.fill();
  };
  draw(g, px, shadow);
  return c;
}
const P = PALETTE;
const SPRITES = {
  pine: makeSprite(36, 56, (g, px, shadow) => {
    shadow(18, 52, 13); px(16, 42, 5, 11, P.bark); px(16, 42, 2, 11, P.barkLight);
    for (let i = 0; i < 4; i++) {
      const w = 30 - i * 6, y = 34 - i * 9;
      px(18 - w / 2, y, w, 9, P.pineDark);
      px(18 - w / 2, y, w * 0.55, 4, P.pine);
      px(18 - w / 2 + 2, y + 1, w * 0.3, 2, P.pineLight);
    }
    px(17, 0, 3, 6, P.pineLight);
  }),
  snowPine: makeSprite(36, 56, (g, px, shadow) => {
    shadow(18, 52, 13); px(16, 42, 5, 11, P.bark);
    for (let i = 0; i < 4; i++) {
      const w = 30 - i * 6, y = 34 - i * 9;
      px(18 - w / 2, y, w, 9, P.pineDark);
      px(18 - w / 2, y, w, 3, P.snow);
      px(18 - w / 2 + 2, y + 3, w * 0.4, 2, P.snowShade);
    }
    px(16, 0, 4, 5, P.snow);
  }),
  tree: makeSprite(42, 52, (g, px, shadow) => {
    shadow(21, 48, 15); px(19, 34, 5, 14, P.bark); px(19, 34, 2, 14, P.barkLight);
    px(14, 26, 4, 10, P.bark); px(26, 24, 4, 10, P.bark);
    const blobs = [[21, 16, 15], [11, 22, 10], [31, 22, 10], [16, 9, 9], [27, 10, 8]];
    for (const [x, y, r] of blobs) {
      g.fillStyle = P.grassDark; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      g.fillStyle = P.grass; g.beginPath(); g.arc(x - 2, y - 2, r * 0.78, 0, 7); g.fill();
      g.fillStyle = P.grassLight; g.beginPath(); g.arc(x - r * 0.35, y - r * 0.4, r * 0.38, 0, 7); g.fill();
    }
    px(12, 18, 3, 3, P.ember); px(28, 14, 3, 3, P.ember); px(21, 24, 3, 3, P.emberLight);
  }),
  cactus: makeSprite(28, 44, (g, px, shadow) => {
    shadow(14, 41, 10);
    px(11, 6, 7, 35, P.pine); px(11, 6, 3, 35, P.pineLight); px(13, 3, 4, 5, P.pine);
    px(3, 16, 5, 12, P.pine); px(3, 16, 2, 12, P.pineLight); px(3, 25, 9, 4, P.pine);
    px(21, 12, 5, 14, P.pine); px(21, 12, 2, 14, P.pineLight); px(17, 22, 9, 4, P.pine);
    px(13, 0, 3, 3, P.roofLight);
  }),
  rock: makeSprite(30, 24, (g, px, shadow) => {
    shadow(15, 21, 12);
    px(4, 12, 22, 9, P.stoneDark); px(7, 6, 16, 9, P.stone);
    px(7, 6, 10, 4, P.stoneLight); px(11, 3, 8, 5, P.stone); px(11, 3, 5, 2, P.stoneLight);
  }),
  emberRock: makeSprite(30, 26, (g, px, shadow) => {
    shadow(15, 23, 12);
    px(4, 13, 22, 10, P.ash); px(7, 6, 16, 10, P.ashLight); px(7, 6, 9, 4, P.stone);
    px(10, 12, 8, 2, P.ember); px(13, 15, 3, 5, P.emberLight); px(19, 10, 4, 2, P.lava);
  }),
  bush: makeSprite(26, 20, (g, px, shadow) => {
    shadow(13, 17, 10);
    for (const [x, y, r] of [[13, 10, 9], [7, 13, 6], [19, 13, 6]]) {
      g.fillStyle = P.moss; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      g.fillStyle = P.grass; g.beginPath(); g.arc(x - 2, y - 2, r * 0.7, 0, 7); g.fill();
    }
    px(9, 7, 2, 2, P.roofLight); px(16, 11, 2, 2, P.gold);
  }),
  flowers: makeSprite(20, 14, (g, px) => {
    px(3, 8, 2, 5, P.grassDark); px(10, 6, 2, 7, P.grassDark); px(16, 9, 2, 4, P.grassDark);
    px(2, 5, 4, 4, P.roofLight); px(9, 3, 4, 4, P.gold); px(15, 6, 4, 4, P.cream);
    px(3, 6, 2, 2, P.cream); px(10, 4, 2, 2, P.ember);
  }),
  reeds: makeSprite(20, 26, (g, px) => {
    for (const [x, h] of [[4, 20], [9, 24], [14, 17]]) {
      px(x, 26 - h, 2, h, P.pine); px(x, 26 - h, 1, h, P.pineLight);
      px(x - 1, 24 - h, 4, 6, P.wood);
    }
  }),
  house: makeSprite(84, 78, (g, px, shadow) => {
    shadow(42, 74, 36);
    px(14, 38, 56, 34, P.wallShade); px(14, 38, 34, 34, P.wall);
    px(14, 38, 56, 4, P.wood);
    for (let i = 0; i < 5; i++) px(10 + i * 3, 34 - i * 6, 64 - i * 6, 7, i % 2 ? P.roof : P.roofLight);
    px(38, 2, 8, 8, P.roof);
    px(37, 50, 11, 22, P.bark); px(37, 50, 4, 22, P.barkLight); px(45, 60, 2, 2, P.gold);
    px(20, 46, 10, 10, P.emberCore); px(20, 46, 10, 3, P.emberLight); px(24, 46, 2, 10, P.wood);
    px(55, 46, 10, 10, P.emberCore); px(59, 46, 2, 10, P.wood);
    px(58, 14, 8, 14, P.stone); px(58, 14, 4, 14, P.stoneLight);
  }),
  well: makeSprite(44, 48, (g, px, shadow) => {
    shadow(22, 44, 17);
    px(8, 30, 28, 13, P.stoneDark); px(8, 30, 28, 5, P.stone); px(8, 30, 14, 5, P.stoneLight);
    px(13, 33, 18, 4, P.waterDeep);
    px(10, 12, 4, 20, P.wood); px(30, 12, 4, 20, P.wood);
    px(4, 6, 36, 7, P.roof); px(4, 6, 20, 3, P.roofLight); px(18, 0, 8, 7, P.roof);
    px(20, 13, 2, 12, P.bark); px(17, 24, 8, 6, P.wood);
  }),
  stall: makeSprite(56, 50, (g, px, shadow) => {
    shadow(28, 47, 23);
    px(8, 28, 40, 16, P.wood); px(8, 28, 40, 4, P.woodLight);
    px(10, 14, 4, 32, P.bark); px(42, 14, 4, 32, P.bark);
    for (let i = 0; i < 6; i++) px(4 + i * 8, 8, 8, 9, i % 2 ? P.cream : P.roof);
    px(4, 8, 48, 3, P.roofLight);
    px(13, 22, 6, 6, P.ember); px(22, 22, 6, 6, P.gold); px(31, 22, 6, 6, P.heal); px(39, 22, 6, 6, P.cloakLight);
  }),
  lamp: makeSprite(16, 40, (g, px, shadow) => {
    shadow(8, 38, 6);
    px(7, 12, 3, 26, P.bark); px(7, 12, 1, 26, P.barkLight);
    px(4, 3, 9, 11, P.ink); px(5, 4, 7, 9, P.emberCore); px(5, 4, 3, 9, P.emberLight);
    px(3, 1, 11, 3, P.roof);
  }),
  sign: makeSprite(30, 36, (g, px, shadow) => {
    shadow(15, 34, 9);
    px(13, 12, 4, 22, P.bark); px(13, 12, 2, 22, P.barkLight);
    px(3, 3, 24, 10, P.wood); px(3, 3, 24, 3, P.woodLight);
    px(6, 7, 14, 2, P.bark); px(6, 10, 9, 2, P.bark);
  }),
  pillar: makeSprite(30, 64, (g, px, shadow) => {
    shadow(15, 61, 12);
    px(7, 54, 16, 7, P.stoneDark); px(9, 14, 12, 42, P.sandDark);
    px(9, 14, 6, 42, P.sand); px(9, 14, 3, 42, P.sandLight);
    px(6, 7, 18, 8, P.sand); px(6, 7, 10, 3, P.sandLight);
    px(12, 24, 6, 2, P.sandDark); px(12, 36, 6, 2, P.sandDark);
  }),
  pillarFallen: makeSprite(52, 26, (g, px, shadow) => {
    shadow(26, 23, 21);
    px(4, 12, 34, 11, P.sandDark); px(4, 12, 34, 5, P.sand); px(4, 12, 20, 3, P.sandLight);
    px(40, 8, 10, 14, P.sand); px(40, 8, 5, 14, P.sandLight);
    px(14, 12, 3, 11, P.sandDark); px(26, 12, 3, 11, P.sandDark);
  }),
  obelisk: makeSprite(34, 84, (g, px, shadow) => {
    shadow(17, 81, 13);
    px(6, 72, 22, 9, P.stoneDark);
    px(11, 16, 12, 58, P.sandDark); px(11, 16, 6, 58, P.sand); px(11, 16, 3, 58, P.sandLight);
    px(14, 4, 6, 13, P.gold); px(14, 4, 3, 13, P.emberCore);
    px(15, 30, 4, 4, P.ember); px(15, 44, 4, 4, P.ember);
  }),
  spire: makeSprite(64, 110, (g, px, shadow) => {
    shadow(32, 106, 24);
    for (let i = 0; i < 9; i++) {
      const w = 52 - i * 5, y = 96 - i * 11;
      px(32 - w / 2, y, w, 12, P.snowShade);
      px(32 - w / 2, y, w * 0.55, 12, P.snow);
      px(32 - w / 2, y, w * 0.3, 4, P.ice);
    }
    px(29, 0, 6, 12, P.snow);
  }),
  crystal: makeSprite(34, 52, (g, px, shadow) => {
    shadow(17, 49, 13);
    px(12, 12, 9, 36, P.ember); px(12, 12, 4, 36, P.emberLight); px(14, 4, 5, 12, P.emberCore);
    px(4, 26, 7, 22, P.lava); px(4, 26, 3, 22, P.ember);
    px(23, 30, 7, 18, P.lava); px(23, 30, 3, 18, P.emberLight);
  }),
};

// ----------------------------------------------------------------- input
const input = {
  keys: new Set(),       // codes currently held
  pressed: new Set(),    // codes pressed this frame (cleared by the loop)
  mouseX: VIEW_W / 2, mouseY: VIEW_H / 2, mouseDown: false, clicked: false,
  anyKey: false,
};
const GAME_KEYS = new Set([
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space',
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'KeyM', 'KeyQ', 'ShiftLeft', 'ShiftRight',
]);
addEventListener('keydown', (e) => {
  if (GAME_KEYS.has(e.code)) e.preventDefault();
  if (!e.repeat) { input.pressed.add(e.code); input.anyKey = true; }
  input.keys.add(e.code);
});
addEventListener('keyup', (e) => input.keys.delete(e.code));
addEventListener('blur', () => { input.keys.clear(); input.mouseDown = false; });
function updateMouse(e) {
  const r = canvas.getBoundingClientRect();
  input.mouseX = clamp(Math.floor(((e.clientX - r.left) / r.width) * VIEW_W), 0, VIEW_W - 1);
  input.mouseY = clamp(Math.floor(((e.clientY - r.top) / r.height) * VIEW_H), 0, VIEW_H - 1);
}
canvas.addEventListener('mousemove', updateMouse);
canvas.addEventListener('mousedown', (e) => { updateMouse(e); input.mouseDown = true; input.clicked = true; });
addEventListener('mouseup', () => { input.mouseDown = false; });
const down = (...codes) => codes.some((c) => input.keys.has(c));
const hit = (...codes) => codes.some((c) => input.pressed.has(c));

// ------------------------------------------------------------------ state
const cam = { x: 0, y: 0, shake: 0, shakeX: 0, shakeY: 0 };
const player = {
  x: 560, y: 1264, r: 10, dirX: 0, dirY: -1, aimX: 560, aimY: 1100,
  speed: 122, hp: 60, maxHp: 60, level: 1, xp: 0, xpNext: 40, gold: 25,
  attackCd: 0, swing: 0, combo: 0, comboTimer: 0, hurtCd: 0, walkPhase: 0,
  moving: false, mounted: false, stamina: 100, dead: 0,
};
const horse = { x: 664, y: 1288, r: 13, dirX: -1, dirY: 0, walkPhase: 0, wanderT: 0, tx: 664, ty: 1288 };
const mira = { x: 606, y: 1146, name: 'Elder Mira', bob: 0 };
const gate = { x: 1850, y: 1936, r: 34, open: false, openAnim: 0 };
const treasure = { x: 1850, y: 2226, r: 18, opened: false };

const SHARD_SPOTS = [
  { id: 'forest', x: 920, y: 372, label: 'Pinewatch shard' },
  { id: 'lake', x: 1846, y: 1050, label: 'Mirror Lake shard' },
  { id: 'snow', x: 2496, y: 486, label: 'Frostmere shard' },
  { id: 'ruins', x: 2520, y: 1626, label: 'Sunscar shard' },
  { id: 'rift', x: 1690, y: 1962, label: 'Ember Rift shard' },
];
const shards = SHARD_SPOTS.map((s) => ({ ...s, taken: false, bob: rng() * 6 }));

const G = {
  time: 0, started: false, won: false, kills: 0, goldEarned: 0,
  quest: 0, // 0 talk to Mira · 1 shards · 2 seal gate · 3 golem · 4 treasure · 5 done
  dialog: null, banner: null, bannerT: 0, toast: '', toastT: 0,
  hitstop: 0, discovered: new Set(['village']), sfx: [],
};
const particles = [];
const floaters = [];   // damage numbers / pickups text
const pickups = [];    // {kind:'gold'|'xp'|'heart',x,y,vx,vy,value,t}
const projectiles = []; // enemy fireballs / golem rocks

function announce(text) { statusEl.textContent = text; }
function toast(text, seconds = 3.2) { G.toast = text; G.toastT = seconds; announce(text); }
function banner(title, sub = '') { G.banner = { title, sub }; G.bannerT = 3.4; announce(`${title}. ${sub}`); }
function sfx(name) { G.sfx.push(name); }
function shake(amount) { cam.shake = Math.max(cam.shake, amount); }
function hitstop(ms) { G.hitstop = Math.max(G.hitstop, ms / 1000); }

function burst(x, y, colors, count = 14, speed = 90, life = 0.55, size = 3, gravity = 160) {
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2;
    const v = speed * (0.35 + rng() * 0.85);
    particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.35,
      life: life * (0.6 + rng() * 0.7), maxLife: life,
      color: colors[Math.floor(rng() * colors.length)],
      size: 1 + Math.floor(rng() * size), gravity,
    });
  }
}
function floater(x, y, text, color = P.cream, big = false) {
  floaters.push({ x: Math.round(x + (rng() - 0.5) * 14), y: Math.round(y), text, color, big, t: 0, life: big ? 1.15 : 0.85 });
}

// --------------------------------------------------------------- movement
function blockedAt(x, y, r) {
  if (isSolidAt(x, y)) return true;
  if (!gate.open && dist2(x, y, gate.x, gate.y) < (gate.r + r * 0.4) ** 2) return true;
  // Sample the feet circle so corners do not clip trees and walls.
  return isSolidAt(x - r * 0.7, y) || isSolidAt(x + r * 0.7, y) ||
         isSolidAt(x, y - r * 0.45) || isSolidAt(x, y + r * 0.45);
}
function moveEntity(e, dx, dy) {
  const nx = Math.round(e.x + dx);
  if (!blockedAt(nx, e.y, e.r)) e.x = nx;
  const ny = Math.round(e.y + dy);
  if (!blockedAt(e.x, ny, e.r)) e.y = ny;
}

// ---------------------------------------------------------------- enemies
const ENEMY_TYPES = {
  slime:    { hp: 22, speed: 46, dmg: 6,  xp: 12, gold: [2, 6],   r: 11, aggro: 190, color: P.heal },
  wolf:     { hp: 34, speed: 88, dmg: 9,  xp: 20, gold: [3, 8],   r: 12, aggro: 250, color: P.stone },
  scorpion: { hp: 42, speed: 64, dmg: 12, xp: 28, gold: [6, 14],  r: 12, aggro: 220, color: P.sandDark },
  skeleton: { hp: 52, speed: 58, dmg: 13, xp: 36, gold: [8, 18],  r: 11, aggro: 240, color: P.cream },
  imp:      { hp: 38, speed: 72, dmg: 11, xp: 34, gold: [7, 16],  r: 11, aggro: 300, color: P.ember },
  golem:    { hp: 620, speed: 42, dmg: 24, xp: 300, gold: [180, 240], r: 30, aggro: 520, color: P.ashLight },
};
const enemies = [];
function spawnEnemy(type, x, y) {
  const base = ENEMY_TYPES[type];
  const scale = 1 + Math.max(0, (Math.hypot(x - 560, y - 1180) - 500) / 2600);
  const e = {
    type, x: Math.round(x), y: Math.round(y), r: base.r,
    hp: Math.round(base.hp * scale), maxHp: Math.round(base.hp * scale),
    speed: base.speed, dmg: Math.round(base.dmg * scale), xp: base.xp,
    gold: base.gold, aggro: base.aggro, state: 'idle', stateT: rng() * 2,
    tx: x, ty: y, attackCd: 0, flash: 0, knockX: 0, knockY: 0,
    walkPhase: rng() * 6, boss: type === 'golem', phase: 1, slamT: 0, summonT: 0,
  };
  enemies.push(e);
  return e;
}
function enemyTypeFor(x, y) {
  const b = biomeAt(x, y);
  if (b === 'snow' || b === 'forest') return rng() < 0.55 ? 'wolf' : 'slime';
  if (b === 'desert') return rng() < 0.6 ? 'scorpion' : 'skeleton';
  if (b === 'rift') return rng() < 0.7 ? 'imp' : 'skeleton';
  return rng() < 0.7 ? 'slime' : 'wolf';
}
function populateEnemies() {
  let placed = 0, guard = 4000;
  while (placed < 78 && guard-- > 0) {
    const x = 90 + rng() * (WORLD_W - 180);
    const y = 110 + rng() * (WORLD_H - 220);
    if (dist2(x, y, 560, 1180) < 430 ** 2) continue;      // village stays safe
    if (roadDistance(x, y) < 58 || blockedAt(x, y, 12)) continue;
    if (biomeAt(x, y) === 'lake') continue;
    spawnEnemy(enemyTypeFor(x, y), x, y);
    placed++;
  }
  const boss = spawnEnemy('golem', 1850, 2118);
  boss.state = 'dormant';
}
populateEnemies();

// ----------------------------------------------------------------- combat
function gainXp(amount) {
  player.xp += amount;
  while (player.xp >= player.xpNext) {
    player.xp -= player.xpNext;
    player.level++;
    player.xpNext = Math.round(player.xpNext * 1.45 + 12);
    player.maxHp += 12;
    player.hp = player.maxHp;
    banner(`LEVEL ${player.level}`, 'Health restored · sword arm stronger');
    burst(player.x, player.y - 18, [P.gold, P.emberCore, P.cream], 42, 130, 0.9, 3, 60);
    floater(player.x, player.y - 52, 'LEVEL UP!', P.gold, true);
    shake(3); sfx('levelup');
  }
}
function dropLoot(e) {
  const gold = e.gold[0] + Math.floor(rng() * (e.gold[1] - e.gold[0] + 1));
  for (let i = 0; i < Math.min(6, 1 + Math.floor(gold / 8)); i++) {
    pickups.push({ kind: 'gold', x: e.x, y: e.y - 8, vx: (rng() - 0.5) * 130, vy: -40 - rng() * 70, value: Math.ceil(gold / Math.min(6, 1 + Math.floor(gold / 8))), t: 0 });
  }
  for (let i = 0; i < 3; i++) {
    pickups.push({ kind: 'xp', x: e.x, y: e.y - 10, vx: (rng() - 0.5) * 110, vy: -50 - rng() * 60, value: Math.ceil(e.xp / 3), t: 0 });
  }
  if (rng() < 0.22 || e.boss) {
    pickups.push({ kind: 'heart', x: e.x, y: e.y - 12, vx: (rng() - 0.5) * 60, vy: -80, value: e.boss ? 60 : 18, t: 0 });
  }
}
function killEnemy(e, finisher) {
  G.kills++;
  burst(e.x, e.y - 14, [ENEMY_TYPES[e.type].color, P.cream, P.gold, P.ember], e.boss ? 90 : 30, e.boss ? 190 : 130, 0.8, 4);
  floater(e.x, e.y - 46, e.boss ? 'GOLEM SHATTERED!' : 'KO!', P.gold, true);
  dropLoot(e);
  shake(e.boss ? 10 : 5);
  hitstop(finisher ? 110 : 65);           // finisher freeze
  sfx(e.boss ? 'bossdie' : 'kill');
  if (e.boss && G.quest === 3) {
    G.quest = 4;
    banner('THE SEAL IS BROKEN', 'Claim the Emberheart treasure beyond the rift');
  }
}
function damageEnemy(e, amount, dirX, dirY, heavy) {
  e.hp -= amount;
  e.flash = 0.14;
  e.state = e.boss ? 'chase' : 'chase';
  const knock = e.boss ? 14 : heavy ? 190 : 115;
  e.knockX += dirX * knock;
  e.knockY += dirY * knock;
  burst(e.x, e.y - 16, [P.cream, P.gold, ENEMY_TYPES[e.type].color], heavy ? 20 : 11, heavy ? 150 : 105, 0.45, 3);
  floater(e.x, e.y - 38, `${amount}`, heavy ? P.emberCore : P.cream, heavy);
  sfx(heavy ? 'heavy' : 'hit');
  if (e.hp <= 0) killEnemy(e, true);
  else if (heavy) { hitstop(65); shake(4); }  // heavy third-hit freeze
}
function hurtPlayer(amount, fromX, fromY) {
  if (player.hurtCd > 0 || player.dead > 0) return;
  player.hp -= amount;
  player.hurtCd = 0.75;
  const a = Math.atan2(player.y - fromY, player.x - fromX);
  moveEntity(player, Math.cos(a) * 22, Math.sin(a) * 22);
  burst(player.x, player.y - 18, [P.danger, P.cream], 16, 110, 0.5, 3);
  floater(player.x, player.y - 48, `-${amount}`, P.danger, true);
  shake(6); hitstop(45); sfx('hurt');
  if (player.hp <= 0) {
    player.dead = 2.2;
    banner('THE VALE CLAIMS YOU', 'You wake at Emberfall Village…');
    burst(player.x, player.y - 16, [P.cloakLight, P.cream], 46, 140, 1, 3, 40);
  }
}
function playerAttack() {
  if (player.attackCd > 0 || player.mounted || player.dead > 0) return;
  player.attackCd = 0.34;
  player.swing = 0.18;
  player.combo = player.comboTimer > 0 ? (player.combo + 1) % 3 : 0;
  player.comboTimer = 0.85;
  const heavy = player.combo === 2;
  const aimA = Math.atan2(player.aimY - player.y, player.aimX - player.x);
  player.dirX = Math.cos(aimA); player.dirY = Math.sin(aimA);
  sfx('swing');
  let hitAny = false;
  for (const e of [...enemies]) {
    if (e.hp <= 0 || e.state === 'dormant') continue;
    const d = Math.hypot(e.x - player.x, e.y - player.y);
    if (d > 82 + e.r) continue;
    const ea = Math.atan2(e.y - player.y, e.x - player.x);
    let diff = Math.abs(ea - aimA);
    if (diff > Math.PI) diff = Math.PI * 2 - diff;
    if (diff > 1.25 && d > 34) continue;
    const base = 13 + player.level * 3;
    const dmg = Math.round((heavy ? base * 1.9 : base) * (0.88 + rng() * 0.28));
    damageEnemy(e, dmg, Math.cos(ea), Math.sin(ea), heavy);
    hitAny = true;
  }
  if (hitAny && !heavy) shake(2);
  // Chopping grass and bushes feels good too.
  for (const o of objects) {
    if ((o.type === 'bush' || o.type === 'flowers') &&
        dist2(o.x, o.y, player.x + player.dirX * 42, player.y + player.dirY * 42) < 34 ** 2) {
      burst(o.x, o.y - 8, [P.grassLight, P.heal, P.cream], 8, 80, 0.5, 2);
      if (rng() < 0.3) pickups.push({ kind: 'gold', x: o.x, y: o.y - 8, vx: (rng() - 0.5) * 70, vy: -70, value: 1 + Math.floor(rng() * 3), t: 0 });
    }
  }
}

// ----------------------------------------------------------------- quests
function shardsHeld() { return shards.filter((s) => s.taken).length; }
function objectiveText() {
  switch (G.quest) {
    case 0: return 'Speak with Elder Mira by the village well';
    case 1: return `Recover Ember Shards  ${shardsHeld()} / 5`;
    case 2: return 'Carry the shards to the Ember Seal Gate';
    case 3: return 'Defeat the Ember Golem';
    case 4: return 'Claim the Emberheart treasure';
    default: return 'Embervale is safe — roam free, hero';
  }
}
function startDialog(name, lines, onDone) {
  G.dialog = { name, lines, index: 0, onDone };
  announce(`${name}: ${lines[0]}`);
}
function advanceDialog() {
  if (!G.dialog) return;
  G.dialog.index++;
  sfx('talk');
  if (G.dialog.index >= G.dialog.lines.length) {
    const done = G.dialog.onDone;
    G.dialog = null;
    if (done) done();
  } else {
    announce(`${G.dialog.name}: ${G.dialog.lines[G.dialog.index]}`);
  }
}
function talkToMira() {
  if (G.quest === 0) {
    startDialog('Elder Mira', [
      'You came. Good. The Ember Rift is waking, and its golem stirs behind the Seal Gate.',
      'Five Ember Shards were scattered across the vale — forest, lake, snow, ruins, and the rift itself.',
      'Bring them to the gate south-east of the lake. Take my horse, Bramble. Press Q to whistle for him.',
      'Follow the roads, watch the map with M, and mind the wolves after the bridge.',
    ], () => {
      G.quest = 1;
      banner('QUEST: THE FIVE EMBER SHARDS', 'Pinewatch · Mirror Lake · Frostmere · Sunscar · the Rift');
      gainXp(15); sfx('quest');
    });
  } else if (G.quest === 1) {
    startDialog('Elder Mira', [
      `You carry ${shardsHeld()} of the five shards. The map (M) marks what remains.`,
      'Bramble is faster than any wolf. Ride, but dismount to fight.',
    ]);
  } else if (G.quest === 5) {
    startDialog('Elder Mira', ['The vale sleeps soundly again, thanks to you. The lanterns are lit in your honor.']);
  } else {
    startDialog('Elder Mira', ['The gate waits south-east of Mirror Lake. May the embers guide you.']);
  }
}
function collectShard(shard) {
  shard.taken = true;
  burst(shard.x, shard.y - 22, [P.ember, P.emberLight, P.emberCore, P.cream], 46, 150, 0.9, 3, 50);
  floater(shard.x, shard.y - 58, 'EMBER SHARD!', P.emberCore, true);
  shake(3); hitstop(55); sfx('shard');
  gainXp(35);
  if (shardsHeld() >= 5 && G.quest === 1) {
    G.quest = 2;
    banner('ALL FIVE SHARDS RECOVERED', 'Take them to the Ember Seal Gate, south-east of the lake');
  } else {
    toast(`${shard.label} recovered — ${shardsHeld()} / 5`);
  }
}
function openGate() {
  gate.open = true;
  G.quest = 3;
  banner('THE SEAL GATE OPENS', 'Something enormous is waking up…');
  burst(gate.x, gate.y - 40, [P.ember, P.emberCore, P.stoneLight], 80, 190, 1.1, 4, 120);
  shake(9); hitstop(90); sfx('gate'); gainXp(50);
  const boss = enemies.find((e) => e.boss);
  if (boss) boss.state = 'chase';
}
function openTreasure() {
  treasure.opened = true;
  G.quest = 5;
  G.won = true;
  player.gold += 500; G.goldEarned += 500;
  banner('THE EMBERHEART IS YOURS!', `+500 gold · Level ${player.level} · ${G.kills} foes defeated`);
  burst(treasure.x, treasure.y - 24, [P.gold, P.emberCore, P.cream, P.heal], 110, 210, 1.3, 4, 130);
  shake(6); hitstop(110); sfx('treasure'); gainXp(120);
}

// ------------------------------------------------------------- interaction
function nearestInteract() {
  if (dist2(player.x, player.y, mira.x, mira.y) < 62 ** 2) return { kind: 'mira', label: 'E — Talk to Elder Mira' };
  if (!gate.open && dist2(player.x, player.y, gate.x, gate.y) < 96 ** 2) {
    return { kind: 'gate', label: shardsHeld() >= 5 ? 'E — Set the five shards into the Seal Gate' : `The Seal Gate needs 5 shards (${shardsHeld()}/5)` };
  }
  if (G.quest === 4 && !treasure.opened && dist2(player.x, player.y, treasure.x, treasure.y) < 70 ** 2) {
    return { kind: 'treasure', label: 'E — Open the Emberheart chest' };
  }
  if (dist2(player.x, player.y, horse.x, horse.y) < 58 ** 2) {
    return { kind: 'horse', label: player.mounted ? 'E — Dismount' : 'E — Ride Bramble' };
  }
  return null;
}
function doInteract() {
  const near = nearestInteract();
  if (!near) return;
  if (near.kind === 'mira') talkToMira();
  else if (near.kind === 'gate' && shardsHeld() >= 5 && G.quest >= 1) openGate();
  else if (near.kind === 'treasure') openTreasure();
  else if (near.kind === 'horse') {
    player.mounted = !player.mounted;
    if (player.mounted) { horse.x = player.x; horse.y = player.y; }
    toast(player.mounted ? 'Riding Bramble — Shift to gallop, E to dismount' : 'Dismounted');
    burst(player.x, player.y - 6, [P.sand, P.cream], 12, 70, 0.45, 2);
    sfx('horse');
  }
}

// ---------------------------------------------------------------- updates
function updatePlayer(dt) {
  if (player.dead > 0) {
    player.dead -= dt;
    if (player.dead <= 0) {
      player.x = 560; player.y = 1264; player.hp = player.maxHp;
      player.gold = Math.max(0, player.gold - 20);
      player.mounted = false;
      toast('You wake in Emberfall Village (-20 gold)');
    }
    return;
  }
  player.attackCd = Math.max(0, player.attackCd - dt);
  player.swing = Math.max(0, player.swing - dt);
  player.hurtCd = Math.max(0, player.hurtCd - dt);
  player.comboTimer = Math.max(0, player.comboTimer - dt);
  if (player.comboTimer === 0) player.combo = 0;

  let mx = (down('KeyD', 'ArrowRight') ? 1 : 0) - (down('KeyA', 'ArrowLeft') ? 1 : 0);
  let my = (down('KeyS', 'ArrowDown') ? 1 : 0) - (down('KeyW', 'ArrowUp') ? 1 : 0);
  const len = Math.hypot(mx, my) || 1;
  mx /= len; my /= len;
  player.moving = mx !== 0 || my !== 0;
  const sprinting = down('ShiftLeft', 'ShiftRight') && player.stamina > 1 && player.moving;
  if (sprinting) player.stamina = Math.max(0, player.stamina - dt * (player.mounted ? 16 : 26));
  else player.stamina = Math.min(100, player.stamina + dt * 20);
  const speed = player.mounted ? (sprinting ? 292 : 218) : (sprinting ? 176 : player.speed);
  if (player.moving) {
    moveEntity(player, mx * speed * dt, my * speed * dt);
    player.walkPhase += dt * (player.mounted ? 13 : 10);
    if (player.mounted && Math.floor(player.walkPhase * 2) !== Math.floor((player.walkPhase - dt * 13) * 2)) {
      burst(player.x - mx * 12, player.y + 4, [P.sand, P.cream], 3, 42, 0.4, 2, 90);
      sfx('hoof');
    }
  }
  // Aim follows the mouse in world space; facing follows aim when fighting.
  player.aimX = cam.x + input.mouseX;
  player.aimY = cam.y + input.mouseY;
  if (!player.moving || input.mouseDown) {
    const a = Math.atan2(player.aimY - player.y, player.aimX - player.x);
    player.dirX = Math.cos(a); player.dirY = Math.sin(a);
  } else if (player.moving) {
    player.dirX = mx; player.dirY = my;
  }
  if (player.mounted) {
    horse.x = player.x; horse.y = player.y;
    horse.dirX = player.dirX; horse.dirY = player.dirY;
    horse.walkPhase = player.walkPhase;
  }
  if ((input.clicked || hit('Space')) && !G.dialog) playerAttack();
  if (hit('KeyE')) { if (G.dialog) advanceDialog(); else doInteract(); }
  if (input.clicked && G.dialog) advanceDialog();
  if (hit('KeyQ') && !player.mounted) {
    horse.x = player.x + 44; horse.y = player.y + 18;
    if (blockedAt(horse.x, horse.y, horse.r)) { horse.x = player.x - 44; horse.y = player.y + 18; }
    burst(horse.x, horse.y - 8, [P.cream, P.sand], 16, 80, 0.5, 2);
    toast('Bramble trots to your side');
    sfx('whistle');
  }
  // Shards are picked up by walking into their light.
  for (const shard of shards) {
    if (!shard.taken && G.quest >= 1 && dist2(player.x, player.y, shard.x, shard.y) < 40 ** 2) collectShard(shard);
  }
  // Landmark discovery.
  for (const lm of LANDMARKS) {
    if (!G.discovered.has(lm.id) && dist2(player.x, player.y, lm.x, lm.y) < 240 ** 2) {
      G.discovered.add(lm.id);
      banner(lm.name.toUpperCase(), lm.desc);
      gainXp(10); sfx('discover');
    }
  }
}
function updateHorse(dt) {
  if (player.mounted) return;
  horse.wanderT -= dt;
  const dHome = Math.hypot(horse.x - player.x, horse.y - player.y);
  if (dHome > 520) { horse.tx = player.x + 70; horse.ty = player.y + 30; }
  else if (horse.wanderT <= 0) {
    horse.wanderT = 2.5 + rng() * 3;
    horse.tx = horse.x + (rng() - 0.5) * 150;
    horse.ty = horse.y + (rng() - 0.5) * 110;
  }
  const dx = horse.tx - horse.x, dy = horse.ty - horse.y;
  const d = Math.hypot(dx, dy);
  if (d > 8) {
    const sp = dHome > 520 ? 210 : 42;
    moveEntity(horse, (dx / d) * sp * dt, (dy / d) * sp * dt);
    horse.dirX = dx / d; horse.dirY = dy / d;
    horse.walkPhase += dt * 8;
  }
}
function updateEnemy(e, dt) {
  e.flash = Math.max(0, e.flash - dt);
  e.attackCd = Math.max(0, e.attackCd - dt);
  e.stateT -= dt;
  if (e.state === 'dormant') return;
  const dx = player.x - e.x, dy = player.y - e.y;
  const dist = Math.hypot(dx, dy);
  if (dist > 780 && !e.boss) return; // far enemies sleep
  // Knockback decays fast and reads as impact.
  if (Math.abs(e.knockX) > 1 || Math.abs(e.knockY) > 1) {
    moveEntity(e, e.knockX * dt, e.knockY * dt);
    e.knockX *= Math.pow(0.0001, dt); e.knockY *= Math.pow(0.0001, dt);
  }
  if (e.boss) updateBoss(e, dt, dist, dx, dy);
  if (e.state !== 'chase' && dist < e.aggro && player.dead <= 0) e.state = 'chase';
  if (e.state === 'chase') {
    if (dist > e.aggro * 1.9 && !e.boss) e.state = 'idle';
    const reach = e.r + player.r + (e.boss ? 26 : 8);
    if (e.type === 'imp' && dist > 150 && dist < 330 && e.attackCd <= 0) {
      e.attackCd = 1.9;
      const a = Math.atan2(dy, dx);
      projectiles.push({ x: e.x, y: e.y - 20, vx: Math.cos(a) * 215, vy: Math.sin(a) * 215, r: 7, dmg: e.dmg, t: 0, kind: 'fire' });
      sfx('fireball');
    } else if (dist > reach) {
      moveEntity(e, (dx / dist) * e.speed * dt, (dy / dist) * e.speed * dt);
      e.walkPhase += dt * 9;
    } else if (e.attackCd <= 0 && !e.boss) {
      e.attackCd = 0.95;
      hurtPlayer(e.dmg, e.x, e.y);
    }
  } else if (e.stateT <= 0) {
    e.stateT = 2 + rng() * 3;
    e.tx = e.x + (rng() - 0.5) * 170;
    e.ty = e.y + (rng() - 0.5) * 130;
  } else {
    const wx = e.tx - e.x, wy = e.ty - e.y, wd = Math.hypot(wx, wy);
    if (wd > 10) {
      moveEntity(e, (wx / wd) * e.speed * 0.35 * dt, (wy / wd) * e.speed * 0.35 * dt);
      e.walkPhase += dt * 6;
    }
  }
}
function updateBoss(e, dt, dist, dx, dy) {
  const frac = e.hp / e.maxHp;
  const newPhase = frac < 0.33 ? 3 : frac < 0.66 ? 2 : 1;
  if (newPhase > e.phase) {
    e.phase = newPhase;
    e.speed += 12;
    banner(newPhase === 2 ? 'THE GOLEM CRACKS OPEN' : 'THE GOLEM BURNS BRIGHTER', 'Its core is exposed — keep striking!');
    burst(e.x, e.y - 40, [P.ember, P.emberCore, P.ashLight], 60, 180, 0.9, 4);
    shake(8); hitstop(80); sfx('bossphase');
  }
  e.slamT -= dt; e.summonT -= dt;
  if (dist < 150 && e.slamT <= 0) {
    e.slamT = e.phase === 3 ? 2.2 : 3.1;
    e.slamming = 0.55; // telegraph, rendered as a growing ring
    sfx('slamwarn');
  }
  if (e.slamming > 0) {
    e.slamming -= dt;
    if (e.slamming <= 0) {
      burst(e.x, e.y, [P.ashLight, P.ember, P.sand], 70, 230, 0.8, 4, 220);
      shake(11); hitstop(60); sfx('slam');
      if (dist < 138) hurtPlayer(e.dmg, e.x, e.y);
    }
  }
  if (e.phase >= 2 && e.summonT <= 0) {
    e.summonT = 11;
    for (let i = 0; i < 2; i++) {
      const imp = spawnEnemy('imp', e.x + (i ? 110 : -110), e.y + 40);
      imp.state = 'chase';
      burst(imp.x, imp.y - 16, [P.ember, P.emberCore], 26, 120, 0.7, 3);
    }
    toast('The golem calls ember imps!');
  }
  if (dist > 300 && e.attackCd <= 0) {
    e.attackCd = 2.6;
    const a = Math.atan2(dy, dx);
    projectiles.push({ x: e.x, y: e.y - 54, vx: Math.cos(a) * 190, vy: Math.sin(a) * 190, r: 11, dmg: 16, t: 0, kind: 'rock' });
    sfx('throw');
  }
}
function updateProjectiles(dt) {
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    p.t += dt; p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.kind === 'fire' && rng() < 0.7) {
      particles.push({ x: p.x, y: p.y, vx: (rng() - 0.5) * 30, vy: -24, life: 0.32, maxLife: 0.32, color: rng() < 0.5 ? P.ember : P.emberLight, size: 2, gravity: -40 });
    }
    let dead = p.t > 3.2 || isSolidAt(p.x, p.y + 14);
    if (!dead && dist2(p.x, p.y, player.x, player.y - 16) < (p.r + 12) ** 2) {
      hurtPlayer(p.dmg, p.x - p.vx * 0.1, p.y - p.vy * 0.1);
      dead = true;
    }
    if (dead) {
      burst(p.x, p.y, p.kind === 'fire' ? [P.ember, P.emberLight] : [P.stone, P.ashLight], 12, 90, 0.45, 3);
      projectiles.splice(i, 1);
    }
  }
}
function updatePickups(dt) {
  for (let i = pickups.length - 1; i >= 0; i--) {
    const p = pickups[i];
    p.t += dt;
    const dx = player.x - p.x, dy = (player.y - 14) - p.y;
    const d = Math.hypot(dx, dy);
    if (p.t > 0.45 && d < 120) { // magnet
      const pull = 420 * (1 - d / 140);
      p.vx += (dx / (d || 1)) * pull * dt * 4;
      p.vy += (dy / (d || 1)) * pull * dt * 4;
    } else {
      p.vy += 300 * dt;
      if (p.y > player.y + 26) { p.y = player.y + 26; p.vy *= -0.35; p.vx *= 0.7; }
    }
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (d < 22 && p.t > 0.3) {
      if (p.kind === 'gold') { player.gold += p.value; G.goldEarned += p.value; floater(player.x, player.y - 44, `+${p.value}g`, P.gold); sfx('coin'); }
      else if (p.kind === 'xp') { gainXp(p.value); }
      else { player.hp = Math.min(player.maxHp, player.hp + p.value); floater(player.x, player.y - 44, `+${p.value} HP`, P.heal, true); sfx('heal'); }
      burst(p.x, p.y, [P.gold, P.cream], 6, 60, 0.35, 2, 40);
      pickups.splice(i, 1);
    } else if (p.t > 25) pickups.splice(i, 1);
  }
}
function updateFx(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) { particles.splice(i, 1); continue; }
    p.vy += p.gravity * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
  }
  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i];
    f.t += dt; f.y -= dt * (f.big ? 34 : 44);
    if (f.t > f.life) floaters.splice(i, 1);
  }
  cam.shake = Math.max(0, cam.shake - dt * 26);
  cam.shakeX = Math.round((rng() - 0.5) * 2 * cam.shake);
  cam.shakeY = Math.round((rng() - 0.5) * 2 * cam.shake);
  G.bannerT = Math.max(0, G.bannerT - dt);
  G.toastT = Math.max(0, G.toastT - dt);
  gate.openAnim = Math.min(1, gate.openAnim + dt * (gate.open ? 0.5 : 0));
  mira.bob += dt * 2.4;
  for (const s of shards) s.bob += dt * 3;
}
function updateCamera() {
  cam.x = clamp(Math.round(player.x - VIEW_W / 2), 0, WORLD_W - VIEW_W);
  cam.y = clamp(Math.round(player.y - VIEW_H / 2), 0, WORLD_H - VIEW_H);
}
function updateGame(rawDt) {
  const dt = Math.min(rawDt, 1 / 20);
  if (G.hitstop > 0) { // freeze the world, keep the shake alive
    G.hitstop -= rawDt;
    cam.shakeX = Math.round((rng() - 0.5) * 2 * cam.shake);
    cam.shakeY = Math.round((rng() - 0.5) * 2 * cam.shake);
    input.pressed.clear(); input.clicked = false; input.anyKey = false;
    return;
  }
  G.time += dt;
  if (!G.dialog) {
    updatePlayer(dt);
    updateHorse(dt);
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      if (e.hp <= 0) { enemies.splice(i, 1); continue; }
      updateEnemy(e, dt);
    }
    updateProjectiles(dt);
    updatePickups(dt);
  } else {
    if (hit('KeyE') || input.clicked) advanceDialog();
  }
  updateFx(dt);
  updateCamera();
  input.pressed.clear();
  input.clicked = false;
  input.anyKey = false;
}

// Screenshot staging: ?shot=start|play|end&seed=1 poses a real game state.
function stageShot() {
  if (!SHOT) return;
  G.started = true;
  if (SHOT === 'start') {
    player.x = 560; player.y = 1288; player.dirY = -1;
  } else if (SHOT === 'play') {
    G.quest = 1; shards[0].taken = true; shards[1].taken = true;
    player.x = 1450; player.y = 1050; player.level = 4; player.gold = 186;
    player.hp = 72; player.maxHp = 84; player.swing = 0.14; player.combo = 2;
    for (const [type, x, y] of [['wolf', 1545, 1018], ['wolf', 1520, 1096], ['slime', 1370, 1108]]) {
      const e = spawnEnemy(type, x, y); e.state = 'chase'; e.hp = Math.ceil(e.maxHp * 0.55);
    }
    burst(1510, 1030, [P.gold, P.cream, P.ember], 26, 140, 0.7, 3);
    floater(1545, 972, '38', P.emberCore, true);
    floater(1520, 1050, 'KO!', P.gold, true);
  } else if (SHOT === 'end') {
    G.quest = 3; gate.open = true; gate.openAnim = 1;
    shards.forEach((s) => { s.taken = true; });
    player.x = 1850; player.y = 2168; player.level = 7; player.gold = 642;
    player.hp = 96; player.maxHp = 120; player.swing = 0.15; player.combo = 2;
    const boss = enemies.find((e) => e.boss);
    if (boss) { boss.state = 'chase'; boss.hp = Math.round(boss.maxHp * 0.38); boss.phase = 2; boss.slamming = 0.4; }
    burst(1850, 2060, [P.ember, P.emberCore, P.cream], 44, 180, 0.9, 4);
    floater(1850, 1996, '74', P.emberCore, true);
  }
  updateCamera();
}
stageShot();

// ------------------------------------------------------------------ audio
// All sound is synthesized with WebAudio — no external files.
let audioCtx = null, masterGain = null, muted = false, nextNoteAt = 0, noteStep = 0;
function unlockAudio() {
  if (audioCtx) { if (audioCtx.state === 'suspended') audioCtx.resume(); return; }
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = 0.16;
    masterGain.connect(audioCtx.destination);
  } catch { audioCtx = null; }
}
addEventListener('pointerdown', unlockAudio);
addEventListener('keydown', (e) => {
  unlockAudio();
  if (e.code === 'KeyN') { muted = !muted; if (masterGain) masterGain.gain.value = muted ? 0 : 0.16; }
});
function tone(freq, dur = 0.12, type = 'square', vol = 0.5, slideTo = null, delay = 0) {
  if (!audioCtx || muted) return;
  const t = audioCtx.currentTime + delay;
  const osc = audioCtx.createOscillator(), g = audioCtx.createGain();
  osc.type = type; osc.frequency.setValueAtTime(freq, t);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(g); g.connect(masterGain);
  osc.start(t); osc.stop(t + dur + 0.02);
}
function noiseBurst(dur = 0.15, vol = 0.4, freq = 900) {
  if (!audioCtx || muted) return;
  const t = audioCtx.currentTime;
  const len = Math.max(1, Math.floor(audioCtx.sampleRate * dur));
  const buffer = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = audioCtx.createBufferSource(); src.buffer = buffer;
  const filter = audioCtx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = freq;
  const g = audioCtx.createGain(); g.gain.value = vol;
  src.connect(filter); filter.connect(g); g.connect(masterGain);
  src.start(t);
}
function playSfx(name) {
  switch (name) {
    case 'swing': noiseBurst(0.09, 0.18, 2400); break;
    case 'hit': tone(190, 0.08, 'square', 0.35, 90); noiseBurst(0.06, 0.2, 1400); break;
    case 'heavy': tone(120, 0.16, 'square', 0.55, 55); noiseBurst(0.14, 0.4, 900); break;
    case 'kill': tone(520, 0.1, 'square', 0.3, 880); tone(880, 0.14, 'square', 0.25, 1320, 0.07); break;
    case 'hurt': tone(220, 0.16, 'sawtooth', 0.4, 110); break;
    case 'coin': tone(1240, 0.07, 'square', 0.22); tone(1860, 0.1, 'square', 0.18, null, 0.05); break;
    case 'heal': [523, 659, 784].forEach((f, i) => tone(f, 0.16, 'sine', 0.35, null, i * 0.07)); break;
    case 'levelup': [392, 523, 659, 784, 1046].forEach((f, i) => tone(f, 0.2, 'square', 0.3, null, i * 0.08)); break;
    case 'quest': [440, 587, 880].forEach((f, i) => tone(f, 0.22, 'triangle', 0.45, null, i * 0.1)); break;
    case 'shard': [880, 1174, 1568].forEach((f, i) => tone(f, 0.28, 'sine', 0.4, null, i * 0.09)); break;
    case 'gate': tone(73, 0.9, 'sawtooth', 0.5, 49); noiseBurst(0.8, 0.35, 300); break;
    case 'treasure': [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.3, 'square', 0.3, null, i * 0.1)); break;
    case 'discover': tone(659, 0.18, 'triangle', 0.35); tone(988, 0.26, 'triangle', 0.3, null, 0.11); break;
    case 'talk': tone(660, 0.05, 'square', 0.14, 760); break;
    case 'horse': case 'whistle': tone(1568, 0.12, 'sine', 0.3, 2093); tone(2093, 0.16, 'sine', 0.25, 1568, 0.13); break;
    case 'hoof': noiseBurst(0.045, 0.1, 500); break;
    case 'fireball': tone(340, 0.22, 'sawtooth', 0.22, 90); break;
    case 'throw': noiseBurst(0.18, 0.2, 700); break;
    case 'slamwarn': tone(98, 0.4, 'sawtooth', 0.3, 147); break;
    case 'slam': tone(55, 0.5, 'sine', 0.8, 32); noiseBurst(0.45, 0.55, 260); break;
    case 'bossphase': tone(110, 0.6, 'sawtooth', 0.45, 220); noiseBurst(0.5, 0.3, 600); break;
    case 'bossdie': [392, 330, 262, 196].forEach((f, i) => tone(f, 0.34, 'square', 0.35, null, i * 0.16)); noiseBurst(0.9, 0.45, 400); break;
    default: break;
  }
}
const MELODY = [392, 440, 523, 587, 659, 587, 523, 440, 349, 392, 440, 523, 494, 440, 392, 330];
function updateMusic() {
  if (!audioCtx || muted || !G.started || G.dialog) return;
  const now = audioCtx.currentTime;
  if (now < nextNoteAt) return;
  nextNoteAt = now + 0.46;
  const f = MELODY[noteStep % MELODY.length];
  tone(f, 0.42, 'triangle', 0.12);
  if (noteStep % 4 === 0) tone(f / 2, 1.6, 'sine', 0.1);
  noteStep++;
}

// --------------------------------------------------------------- rendering
let mapOpen = false, winDismissed = false, winT = 0;
const TILE_COLORS = {
  [T.GRASS]: P.grass, [T.GRASS_DARK]: P.grassDark, [T.FOREST]: P.moss,
  [T.DIRT]: P.wood, [T.ROAD]: P.sand, [T.PLAZA]: P.stoneLight,
  [T.SAND]: P.sand, [T.SNOW]: P.snow, [T.ICE]: P.ice,
  [T.WATER]: P.water, [T.WATER_DEEP]: P.waterDeep, [T.BRIDGE]: P.wood,
  [T.STONE]: P.stone, [T.ASH]: P.ash, [T.LAVA]: P.lava,
};
function rect(x, y, w, h, color) { ctx.fillStyle = color; ctx.fillRect(Math.round(x), Math.round(y), w, h); }
function text(str, x, y, size = 11, color = P.cream, align = 'left', bold = true) {
  ctx.font = `${bold ? 'bold ' : ''}${size}px ui-monospace, Menlo, Consolas, monospace`;
  ctx.textAlign = align; ctx.textBaseline = 'top';
  ctx.fillStyle = P.ink; ctx.fillText(str, x + 1, y + 1);
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}
function panel(x, y, w, h, alpha = 0.78) {
  ctx.fillStyle = `rgba(26,18,16,${alpha})`; ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = P.woodLight; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
  ctx.strokeStyle = P.ink; ctx.lineWidth = 1; ctx.strokeRect(x + 4, y + 4, w - 8, h - 8);
}
function shadowEllipse(x, y, rx) {
  ctx.fillStyle = 'rgba(26,18,16,0.3)';
  ctx.beginPath(); ctx.ellipse(x + rx * 0.35, y, rx, rx * 0.32, 0, 0, Math.PI * 2); ctx.fill();
}
function drawTiles() {
  const x0 = Math.max(0, Math.floor(cam.x / TILE)), x1 = Math.min(TILES_X - 1, Math.floor((cam.x + VIEW_W) / TILE));
  const y0 = Math.max(0, Math.floor(cam.y / TILE)), y1 = Math.min(TILES_Y - 1, Math.floor((cam.y + VIEW_H) / TILE));
  const t = G.time;
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      const tile = tiles[tileIndex(tx, ty)];
      const sx = tx * TILE - cam.x + cam.shakeX, sy = ty * TILE - cam.y + cam.shakeY;
      const n = hash2(tx, ty), n2 = hash2(tx + 91, ty + 47);
      rect(sx, sy, TILE, TILE, TILE_COLORS[tile]);
      if (tile === T.GRASS || tile === T.GRASS_DARK || tile === T.FOREST) {
        if (n < 0.5) rect(sx + 2 + n2 * 10, sy + 3 + n * 9, 2, 4, tile === T.FOREST ? P.pineLight : P.grassLight);
        if (n > 0.86) rect(sx + 4 + n2 * 8, sy + 5, 2, 2, P.cream);
      } else if (tile === T.ROAD || tile === T.DIRT) {
        if (n < 0.45) rect(sx + 2 + n2 * 10, sy + 3 + n * 10, 3, 2, tile === T.ROAD ? P.sandDark : P.barkLight);
      } else if (tile === T.PLAZA || tile === T.STONE) {
        rect(sx, sy, TILE, 1, P.stoneDark); rect(sx, sy, 1, TILE, P.stoneDark);
        if (n < 0.3) rect(sx + 3 + n2 * 8, sy + 4, 4, 2, P.stone);
      } else if (tile === T.SAND) {
        if (n < 0.55) rect(sx + 1, sy + 4 + n2 * 8, 9, 2, P.sandLight);
        if (n > 0.8) rect(sx + 5, sy + 11, 5, 2, P.sandDark);
      } else if (tile === T.SNOW || tile === T.ICE) {
        if (n < 0.4) rect(sx + 2 + n2 * 11, sy + 3 + n * 10, 3, 2, tile === T.SNOW ? P.snowShade : P.foam);
        if (tile === T.ICE && n > 0.7) rect(sx + 2, sy + 8, 11, 1, P.foam);
      } else if (tile === T.WATER || tile === T.WATER_DEEP) {
        const wave = Math.floor(t * 1.6 + tx * 0.7 + ty) % 3;
        if (n < 0.5) rect(sx + 2 + wave * 3, sy + 4 + n2 * 8, 7, 2, tile === T.WATER ? P.waterLight : P.water);
        if (n > 0.9) rect(sx + 6, sy + 7, 4, 1, P.foam);
      } else if (tile === T.BRIDGE) {
        rect(sx, sy, TILE, 3, P.bark); rect(sx, sy + TILE - 3, TILE, 3, P.bark);
        rect(sx + 2, sy + 3, 3, TILE - 6, P.woodLight); rect(sx + 8, sy + 3, 3, TILE - 6, P.woodLight);
        rect(sx, sy + 3, TILE, 1, P.woodLight);
      } else if (tile === T.ASH) {
        if (n < 0.5) rect(sx + 2 + n2 * 10, sy + 4 + n * 8, 3, 2, P.ashLight);
        if (n > 0.88) rect(sx + 6, sy + 7, 3, 2, P.ember);
      } else if (tile === T.LAVA) {
        const pulse = 0.5 + 0.5 * Math.sin(t * 3 + tx * 1.7 + ty * 2.3);
        rect(sx + 2, sy + 3 + n2 * 7, 11, 3, pulse > 0.55 ? P.ember : P.emberLight);
        if (n > 0.55) rect(sx + 5 + n2 * 6, sy + 8, 4, 2, P.emberCore);
      }
    }
  }
}
function drawSpriteAt(sprite, x, y) {
  ctx.drawImage(sprite, Math.round(x - sprite.width / 2 - cam.x + cam.shakeX),
    Math.round(y - sprite.height + 6 - cam.y + cam.shakeY));
}
function drawShard(s) {
  if (s.taken) return;
  const x = s.x - cam.x + cam.shakeX, y = s.y - cam.y + cam.shakeY;
  const bob = Math.round(Math.sin(s.bob) * 4);
  shadowEllipse(x, y + 4, 11);
  const glow = ctx.createRadialGradient(x, y - 24 + bob, 2, x, y - 24 + bob, 34);
  glow.addColorStop(0, 'rgba(255,176,58,0.5)'); glow.addColorStop(1, 'rgba(255,122,47,0)');
  ctx.fillStyle = glow; ctx.fillRect(x - 34, y - 58 + bob, 68, 68);
  rect(x - 5, y - 38 + bob, 10, 22, P.ember);
  rect(x - 5, y - 38 + bob, 5, 22, P.emberLight);
  rect(x - 3, y - 46 + bob, 6, 10, P.emberCore);
  rect(x - 2, y - 32 + bob, 4, 8, P.cream);
  rect(x - 11, y - 22 + bob, 4, 12, P.lava); rect(x + 8, y - 20 + bob, 4, 10, P.lava);
}
function drawGate() {
  const x = gate.x - cam.x + cam.shakeX, y = gate.y - cam.y + cam.shakeY;
  shadowEllipse(x, y + 8, 46);
  // Seal door sinks into the earth as it opens.
  const sink = Math.round(gate.openAnim * 64);
  if (gate.openAnim < 1) {
    rect(x - 30, y - 76 + sink, 60, 76, P.deep);
    rect(x - 30, y - 76 + sink, 28, 76, P.shadow);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
      const filled = i < shardsHeld() || gate.open;
      rect(x + Math.cos(a) * 19 - 4, y - 42 + Math.sin(a) * 19 + sink - 4, 8, 8, filled ? P.emberCore : P.ash);
    }
    rect(x - 3, y - 48 + sink, 6, 14, gate.open ? P.emberCore : P.ember);
  }
  for (const side of [-1, 1]) {
    rect(x + side * 40 - 9, y - 92, 18, 94, P.stoneDark);
    rect(x + side * 40 - 9, y - 92, 9, 94, P.stone);
    rect(x + side * 40 - 12, y - 100, 24, 12, P.stoneLight);
    rect(x + side * 40 - 3, y - 112, 6, 14, P.ember);
    rect(x + side * 40 - 2, y - 116, 4, 6, P.emberCore);
  }
  rect(x - 52, y - 104, 104, 10, P.stoneDark);
  rect(x - 52, y - 104, 52, 4, P.stoneLight);
}
function drawTreasure() {
  const x = treasure.x - cam.x + cam.shakeX, y = treasure.y - cam.y + cam.shakeY;
  shadowEllipse(x, y + 6, 22);
  if (!treasure.opened) {
    const glow = ctx.createRadialGradient(x, y - 16, 2, x, y - 16, 42);
    glow.addColorStop(0, 'rgba(244,197,66,0.45)'); glow.addColorStop(1, 'rgba(244,197,66,0)');
    ctx.fillStyle = glow; ctx.fillRect(x - 42, y - 58, 84, 84);
  }
  rect(x - 20, y - 18, 40, 20, P.bark);
  rect(x - 20, y - 18, 40, 5, P.woodLight);
  if (treasure.opened) {
    rect(x - 20, y - 34, 40, 10, P.wood); rect(x - 20, y - 34, 40, 3, P.woodLight);
    rect(x - 14, y - 22, 28, 6, P.gold); rect(x - 6, y - 26, 12, 6, P.emberCore);
  } else {
    rect(x - 20, y - 28, 40, 12, P.wood); rect(x - 20, y - 28, 40, 4, P.woodLight);
    rect(x - 4, y - 22, 8, 12, P.gold); rect(x - 2, y - 17, 4, 5, P.ink);
  }
  rect(x - 20, y - 18, 4, 20, P.gold); rect(x + 16, y - 18, 4, 20, P.gold);
}
function drawHorse() {
  const x = horse.x - cam.x + cam.shakeX, y = horse.y - cam.y + cam.shakeY;
  const flip = horse.dirX < 0 ? -1 : 1;
  const trot = Math.sin(horse.walkPhase) * 3;
  shadowEllipse(x, y + 5, 24);
  ctx.save(); ctx.translate(x, y); ctx.scale(flip, 1);
  rect(-20, -30, 40, 17, P.bark); rect(-20, -30, 40, 6, P.barkLight);
  rect(14, -42, 17, 13, P.bark); rect(14, -42, 17, 5, P.barkLight);
  rect(27, -34, 8, 7, P.barkLight); rect(24, -39, 3, 3, P.ink);
  rect(12, -48, 5, 8, P.bark); rect(8, -44, 8, 18, P.ink); // mane
  rect(-27, -34, 8, 20, P.ink); // tail
  rect(-11, -36, 20, 8, P.roof); rect(-11, -36, 20, 3, P.roofLight); // saddle blanket
  rect(-6, -39, 11, 5, P.wood);
  for (const [lx, ph] of [[-16, 0], [-8, 1], [10, 1], [17, 0]]) {
    rect(lx, -14 + (ph ? trot : -trot), 5, 15, P.bark);
    rect(lx, -2 + (ph ? trot : -trot), 6, 3, P.ink);
  }
  ctx.restore();
}
function drawHero() {
  const x = player.x - cam.x + cam.shakeX, y = player.y - cam.y + cam.shakeY;
  if (player.hurtCd > 0 && Math.floor(G.time * 18) % 2 === 0 && player.dead <= 0) ctx.globalAlpha = 0.45;
  shadowEllipse(x, y + 4, 12);
  const lift = player.mounted ? 30 : 0;
  const step = player.moving && !player.mounted ? Math.sin(player.walkPhase) * 4 : 0;
  const bob = player.moving ? Math.abs(Math.sin(player.walkPhase)) * -2 : Math.sin(G.time * 2.4) * 1;
  const baseY = y - lift + bob;
  if (!player.mounted) {
    rect(x - 7, baseY - 12 + Math.max(0, step), 5, 12, P.deep);
    rect(x + 3, baseY - 12 + Math.max(0, -step), 5, 12, P.deep);
    rect(x - 8, baseY - 2 + Math.max(0, step), 7, 3, P.bark);
    rect(x + 2, baseY - 2 + Math.max(0, -step), 7, 3, P.bark);
  }
  // Cloak, tunic, hood — light from the upper-left.
  rect(x - 9, baseY - 30, 18, 20, P.cloak);
  rect(x - 9, baseY - 30, 8, 20, P.cloakLight);
  rect(x - 5, baseY - 26, 10, 13, P.wood);
  rect(x - 5, baseY - 17, 10, 3, P.bark);
  rect(x - 2, baseY - 17, 4, 3, P.gold);
  rect(x - 7, baseY - 42, 14, 13, P.cloak);
  rect(x - 7, baseY - 42, 7, 13, P.cloakLight);
  rect(x - 5, baseY - 38, 10, 9, P.skin);
  const lookX = Math.round(player.dirX * 2), lookY = Math.round(player.dirY * 1);
  rect(x - 3 + lookX, baseY - 34 + lookY, 2, 2, P.ink);
  rect(x + 2 + lookX, baseY - 34 + lookY, 2, 2, P.ink);
  rect(x - 6, baseY - 45, 12, 5, P.cloakLight);
  rect(x + 5, baseY - 43, 4, 4, P.ember); // ember clasp
  // Sword arm follows the aim; a swing draws a bright arc.
  const aimA = Math.atan2(player.dirY, player.dirX);
  const handX = x + Math.cos(aimA) * 11, handY = baseY - 22 + Math.sin(aimA) * 7;
  if (player.swing > 0) {
    const p = 1 - player.swing / 0.18;
    const a0 = aimA - 1.15 + p * 2.3;
    ctx.strokeStyle = player.combo === 2 ? P.emberCore : P.cream;
    ctx.lineWidth = player.combo === 2 ? 6 : 4;
    ctx.beginPath(); ctx.arc(x, baseY - 20, 40, a0 - 0.7, a0); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,176,58,0.55)'; ctx.lineWidth = 10;
    ctx.beginPath(); ctx.arc(x, baseY - 20, 38, a0 - 0.45, a0); ctx.stroke();
  }
  ctx.strokeStyle = P.steel; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(handX, handY);
  ctx.lineTo(handX + Math.cos(aimA) * 17, handY + Math.sin(aimA) * 17); ctx.stroke();
  rect(handX - 2, handY - 2, 4, 4, P.gold);
  ctx.globalAlpha = 1;
}
function drawMira() {
  const x = mira.x - cam.x + cam.shakeX, y = mira.y - cam.y + cam.shakeY;
  const bob = Math.round(Math.sin(mira.bob) * 1.5);
  shadowEllipse(x, y + 4, 11);
  rect(x - 9, y - 28 + bob, 18, 28, P.deep);
  rect(x - 9, y - 28 + bob, 8, 28, P.cloak);
  rect(x - 6, y - 40 + bob, 12, 13, P.skin);
  rect(x - 7, y - 44 + bob, 14, 7, P.cream); // silver hair
  rect(x - 7, y - 38 + bob, 3, 12, P.cream); rect(x + 4, y - 38 + bob, 3, 12, P.cream);
  rect(x - 3, y - 33 + bob, 2, 2, P.ink); rect(x + 2, y - 33 + bob, 2, 2, P.ink);
  rect(x + 12, y - 46 + bob, 3, 46, P.wood); // staff
  rect(x + 10, y - 52 + bob, 7, 8, P.ember); rect(x + 12, y - 50 + bob, 3, 4, P.emberCore);
  if (G.quest === 0) {
    const bounce = Math.round(Math.sin(G.time * 5) * 3);
    text('!', x, y - 72 + bounce, 18, P.gold, 'center');
  }
  if (dist2(player.x, player.y, mira.x, mira.y) < 130 ** 2) text('Elder Mira', x, y - 62, 10, P.cream, 'center');
}
function drawEnemy(e) {
  const x = e.x - cam.x + cam.shakeX, y = e.y - cam.y + cam.shakeY;
  const flash = e.flash > 0;
  const step = Math.sin(e.walkPhase) * 3;
  const c = (color) => (flash ? P.cream : color);
  if (e.boss) {
    shadowEllipse(x, y + 8, 42);
    if (e.slamming > 0) {
      const p = 1 - e.slamming / 0.55;
      ctx.strokeStyle = P.danger; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(x, y + 4, 138 * p, 138 * p * 0.42, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(224,64,58,0.35)';
      ctx.beginPath(); ctx.ellipse(x, y + 4, 138, 58, 0, 0, Math.PI * 2); ctx.stroke();
    }
    rect(x - 30, y - 34 + Math.max(0, step), 17, 34, c(P.ash));
    rect(x + 14, y - 34 + Math.max(0, -step), 17, 34, c(P.ash));
    rect(x - 42, y - 92, 84, 62, c(P.ashLight));
    rect(x - 42, y - 92, 40, 62, c(P.stone));
    rect(x - 58, y - 84, 18, 52, c(P.ash)); rect(x + 40, y - 84, 18, 52, c(P.ash));
    rect(x - 60, y - 36, 22, 16, c(P.stoneDark)); rect(x + 38, y - 36, 22, 16, c(P.stoneDark));
    rect(x - 20, y - 122, 40, 34, c(P.stone));
    rect(x - 20, y - 122, 18, 34, c(P.stoneLight));
    rect(x - 13, y - 106, 8, 6, P.ember); rect(x + 6, y - 106, 8, 6, P.ember);
    rect(x - 10, y - 94, 20, 4, P.ink);
    // Glowing core cracks widen per phase.
    rect(x - 8, y - 74, 16, 20, P.ember);
    rect(x - 5, y - 70, 10, 12, P.emberCore);
    rect(x - 26, y - 64, 18, 4, P.ember); rect(x + 9, y - 58, 20, 4, P.ember);
    if (e.phase >= 2) { rect(x - 34, y - 46, 24, 4, P.emberLight); rect(x + 14, y - 80, 22, 4, P.emberLight); }
    if (e.phase >= 3) { rect(x - 3, y - 118, 6, 24, P.ember); rect(x - 40, y - 88, 5, 30, P.ember); }
    return;
  }
  shadowEllipse(x, y + 4, e.r + 2);
  if (e.type === 'slime') {
    const squash = Math.round(Math.abs(Math.sin(e.walkPhase)) * 4);
    rect(x - 13, y - 16 + squash, 26, 16 - squash, c(P.heal));
    rect(x - 13, y - 16 + squash, 13, 6, c(P.grassLight));
    rect(x - 6, y - 11 + squash, 3, 4, P.ink); rect(x + 4, y - 11 + squash, 3, 4, P.ink);
  } else if (e.type === 'wolf') {
    const flip = player.x < e.x ? -1 : 1;
    ctx.save(); ctx.translate(x, y); ctx.scale(flip, 1);
    rect(-16, -22, 30, 13, c(P.stoneDark)); rect(-16, -22, 30, 5, c(P.stone));
    rect(10, -28, 14, 11, c(P.stone)); rect(21, -22, 7, 5, c(P.stoneLight));
    rect(12, -33, 4, 6, c(P.stoneDark)); rect(19, -33, 4, 6, c(P.stoneDark));
    rect(17, -24, 3, 3, P.danger);
    rect(-22, -26, 8, 5, c(P.stoneDark));
    for (const [lx, ph] of [[-13, 0], [-5, 1], [6, 1], [12, 0]]) rect(lx, -10 + (ph ? step : -step), 4, 11, c(P.stoneDark));
    ctx.restore();
  } else if (e.type === 'scorpion') {
    rect(x - 14, y - 14, 28, 12, c(P.sandDark)); rect(x - 14, y - 14, 28, 4, c(P.sand));
    rect(x - 24, y - 20, 11, 9, c(P.sandDark)); rect(x + 14, y - 20, 11, 9, c(P.sandDark));
    rect(x - 3, y - 30, 6, 18, c(P.sandDark)); rect(x - 4, y - 36, 8, 8, c(P.ember));
    for (let i = 0; i < 3; i++) { rect(x - 18, y - 8 + i * 4, 8, 3, c(P.bark)); rect(x + 11, y - 8 + i * 4, 8, 3, c(P.bark)); }
    rect(x - 5, y - 10, 3, 3, P.danger); rect(x + 3, y - 10, 3, 3, P.danger);
  } else if (e.type === 'skeleton') {
    rect(x - 6, y - 14 + Math.max(0, step), 4, 14, c(P.cream));
    rect(x + 3, y - 14 + Math.max(0, -step), 4, 14, c(P.cream));
    rect(x - 8, y - 30, 16, 17, c(P.cream));
    rect(x - 8, y - 26, 16, 2, c(P.stone)); rect(x - 8, y - 21, 16, 2, c(P.stone));
    rect(x - 7, y - 44, 14, 14, c(P.cream));
    rect(x - 5, y - 38, 4, 5, P.ink); rect(x + 2, y - 38, 4, 5, P.ink);
    rect(x - 4, y - 31, 9, 2, P.stoneDark);
    rect(x + 9, y - 30, 4, 16, c(P.cream));
    ctx.strokeStyle = c(P.steel); ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(x + 11, y - 16); ctx.lineTo(x + 22, y - 26); ctx.stroke();
  } else if (e.type === 'imp') {
    const hover = Math.round(Math.sin(G.time * 6 + e.walkPhase) * 4);
    rect(x - 16, y - 34 + hover, 12, 7, c(P.lava)); rect(x + 5, y - 34 + hover, 12, 7, c(P.lava));
    rect(x - 8, y - 30 + hover, 16, 20, c(P.ember));
    rect(x - 8, y - 30 + hover, 8, 20, c(P.emberLight));
    rect(x - 7, y - 42 + hover, 14, 13, c(P.ember));
    rect(x - 9, y - 50 + hover, 4, 9, c(P.ink)); rect(x + 5, y - 50 + hover, 4, 9, c(P.ink));
    rect(x - 4, y - 36 + hover, 3, 3, P.emberCore); rect(x + 2, y - 36 + hover, 3, 3, P.emberCore);
    rect(x - 3, y - 12 + hover, 6, 8, c(P.lava));
  }
  if (e.hp < e.maxHp) {
    const w = 34;
    rect(x - w / 2 - 1, y - 56, w + 2, 6, P.ink);
    rect(x - w / 2, y - 55, Math.round(w * clamp(e.hp / e.maxHp, 0, 1)), 4, e.hp / e.maxHp > 0.35 ? P.heal : P.danger);
  }
}
function questTarget() {
  if (G.quest === 0) return mira;
  if (G.quest === 1) {
    let best = null, bd = Infinity;
    for (const s of shards) if (!s.taken) { const d = dist2(player.x, player.y, s.x, s.y); if (d < bd) { bd = d; best = s; } }
    return best;
  }
  if (G.quest === 2) return gate;
  if (G.quest === 3) return enemies.find((e) => e.boss) || gate;
  if (G.quest === 4) return treasure;
  return null;
}
function drawWorld() {
  drawTiles();
  const drawables = [];
  for (const o of objects) {
    if (o.x < cam.x - 90 || o.x > cam.x + VIEW_W + 90 || o.y < cam.y - 130 || o.y > cam.y + VIEW_H + 60) continue;
    drawables.push({ y: o.y, draw: () => drawSpriteAt(SPRITES[o.type], o.x, o.y) });
  }
  for (const s of shards) drawables.push({ y: s.y, draw: () => drawShard(s) });
  drawables.push({ y: gate.y, draw: drawGate });
  drawables.push({ y: treasure.y, draw: drawTreasure });
  drawables.push({ y: mira.y, draw: drawMira });
  drawables.push({ y: player.mounted ? player.y - 1 : horse.y, draw: drawHorse });
  for (const e of enemies) {
    if (e.x < cam.x - 120 || e.x > cam.x + VIEW_W + 120 || e.y < cam.y - 160 || e.y > cam.y + VIEW_H + 80) continue;
    drawables.push({ y: e.y, draw: () => drawEnemy(e) });
  }
  drawables.push({ y: player.y, draw: drawHero });
  drawables.sort((a, b) => a.y - b.y);
  for (const d of drawables) d.draw();

  for (const p of pickups) {
    const x = p.x - cam.x + cam.shakeX, y = p.y - cam.y + cam.shakeY;
    if (p.kind === 'gold') { rect(x - 4, y - 4, 8, 8, P.gold); rect(x - 2, y - 2, 3, 3, P.emberCore); }
    else if (p.kind === 'xp') { rect(x - 3, y - 5, 6, 10, P.waterLight); rect(x - 1, y - 3, 2, 4, P.foam); }
    else { rect(x - 6, y - 5, 5, 5, P.danger); rect(x + 1, y - 5, 5, 5, P.danger); rect(x - 4, y - 1, 9, 6, P.danger); rect(x - 2, y - 4, 2, 2, P.cream); }
  }
  for (const p of projectiles) {
    const x = p.x - cam.x + cam.shakeX, y = p.y - cam.y + cam.shakeY;
    if (p.kind === 'fire') {
      rect(x - 7, y - 7, 14, 14, P.lava); rect(x - 5, y - 5, 10, 10, P.ember); rect(x - 2, y - 2, 5, 5, P.emberCore);
    } else {
      rect(x - 10, y - 9, 20, 17, P.stoneDark); rect(x - 10, y - 9, 12, 7, P.stoneLight);
    }
  }
  for (const p of particles) {
    ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
    rect(p.x - cam.x + cam.shakeX, p.y - cam.y + cam.shakeY, p.size, p.size, p.color);
  }
  ctx.globalAlpha = 1;
  for (const f of floaters) {
    ctx.globalAlpha = clamp(1.4 - f.t / f.life, 0, 1);
    text(f.text, f.x - cam.x + cam.shakeX, f.y - cam.y + cam.shakeY, f.big ? 17 : 12, f.color, 'center');
  }
  ctx.globalAlpha = 1;
  // Quest marker: bounce over the target, or point from the screen edge.
  const target = questTarget();
  if (target && G.started && !G.dialog) {
    const tx = target.x - cam.x, ty = target.y - cam.y;
    const bounce = Math.round(Math.sin(G.time * 5) * 3);
    if (tx > 24 && tx < VIEW_W - 24 && ty > 40 && ty < VIEW_H - 24) {
      text('▼', tx, ty - 86 + bounce, 15, P.gold, 'center');
    } else {
      const cx = clamp(tx, 26, VIEW_W - 26), cy = clamp(ty, 52, VIEW_H - 40);
      const a = Math.atan2(ty - VIEW_H / 2, tx - VIEW_W / 2);
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(a);
      ctx.fillStyle = P.gold;
      ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(-7, -8); ctx.lineTo(-7, 8); ctx.closePath(); ctx.fill();
      ctx.restore();
      const meters = Math.round(Math.hypot(target.x - player.x, target.y - player.y) / 16);
      text(`${meters}m`, cx, cy + 10, 10, P.gold, 'center');
    }
  }
  // Soft vignette keeps the eye on the hero.
  const vig = ctx.createRadialGradient(VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.42, VIEW_W / 2, VIEW_H / 2, VIEW_H * 0.95);
  vig.addColorStop(0, 'rgba(26,18,16,0)'); vig.addColorStop(1, 'rgba(26,18,16,0.34)');
  ctx.fillStyle = vig; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
}

// -------------------------------------------------------------------- HUD
const minimapCanvas = document.createElement('canvas');
minimapCanvas.width = TILES_X; minimapCanvas.height = TILES_Y;
{
  const g = minimapCanvas.getContext('2d');
  for (let ty = 0; ty < TILES_Y; ty++) for (let tx = 0; tx < TILES_X; tx++) {
    g.fillStyle = TILE_COLORS[tiles[tileIndex(tx, ty)]];
    g.fillRect(tx, ty, 1, 1);
  }
}
function drawMinimap(x, y, w, h, big = false) {
  panel(x - 4, y - 4, w + 8, h + 8, big ? 0.92 : 0.72);
  ctx.drawImage(minimapCanvas, x, y, w, h);
  const sx = (wx) => x + (wx / WORLD_W) * w, sy = (wy) => y + (wy / WORLD_H) * h;
  for (const lm of LANDMARKS) {
    const known = G.discovered.has(lm.id);
    rect(sx(lm.x) - 2, sy(lm.y) - 2, 5, 5, known ? lm.color : P.ashLight);
    if (big) text(known ? lm.name : '???', sx(lm.x) + 6, sy(lm.y) - 5, 10, known ? P.cream : P.ashLight);
  }
  if (G.quest === 1) for (const s of shards) if (!s.taken) rect(sx(s.x) - 2, sy(s.y) - 2, 5, 5, P.emberCore);
  const target = questTarget();
  if (target) {
    const pulse = 3 + Math.round(Math.sin(G.time * 6) * 1.5);
    ctx.strokeStyle = P.gold; ctx.lineWidth = 2;
    ctx.strokeRect(sx(target.x) - pulse - 2, sy(target.y) - pulse - 2, pulse * 2 + 4, pulse * 2 + 4);
  }
  // Player arrow.
  ctx.save(); ctx.translate(sx(player.x), sy(player.y));
  ctx.rotate(Math.atan2(player.dirY, player.dirX));
  ctx.fillStyle = P.cream;
  ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(-4, -4); ctx.lineTo(-4, 4); ctx.closePath(); ctx.fill();
  ctx.restore();
  if (!big) { // viewport box
    ctx.strokeStyle = 'rgba(247,234,210,0.5)'; ctx.lineWidth = 1;
    ctx.strokeRect(sx(cam.x), sy(cam.y), (VIEW_W / WORLD_W) * w, (VIEW_H / WORLD_H) * h);
  }
}
function bar(x, y, w, h, frac, color, label) {
  rect(x - 1, y - 1, w + 2, h + 2, P.ink);
  rect(x, y, w, h, P.deep);
  rect(x, y, Math.round(w * clamp(frac, 0, 1)), h, color);
  rect(x, y, Math.round(w * clamp(frac, 0, 1)), Math.max(2, h / 3), 'rgba(247,234,210,0.35)');
  if (label) text(label, x + w / 2, y - 1, 10, P.cream, 'center');
}
function drawHUD() {
  // Vitals, top-left.
  panel(8, 8, 196, 62, 0.72);
  text(`Lv ${player.level}`, 16, 13, 14, P.gold);
  text('EMBERVALE', 66, 14, 11, P.cream);
  bar(16, 32, 178, 11, player.hp / player.maxHp, player.hp / player.maxHp > 0.3 ? P.heal : P.danger,
    `${Math.ceil(player.hp)} / ${player.maxHp}`);
  bar(16, 47, 110, 6, player.xp / player.xpNext, P.waterLight);
  bar(132, 47, 62, 6, player.stamina / 100, P.emberLight);
  text('XP', 16, 55, 8, P.waterLight); text('STAMINA', 132, 55, 8, P.emberLight);
  // Gold + shards, top-right above the minimap.
  panel(VIEW_W - 140, 8, 132, 30, 0.72);
  rect(VIEW_W - 130, 16, 11, 11, P.gold); rect(VIEW_W - 127, 18, 4, 4, P.emberCore);
  text(`${player.gold}`, VIEW_W - 114, 14, 14, P.gold);
  for (let i = 0; i < 5; i++) {
    const x = VIEW_W - 72 + i * 13;
    rect(x, 15, 8, 13, i < shardsHeld() ? P.ember : P.ash);
    if (i < shardsHeld()) rect(x + 2, 12, 4, 5, P.emberCore);
  }
  drawMinimap(VIEW_W - 140, 46, 132, 99);
  // Quest tracker.
  panel(8, 76, 252, 40, 0.66);
  text('◆ QUEST', 16, 81, 10, P.gold);
  text(objectiveText(), 16, 95, 11, P.cream);
  const target = questTarget();
  if (target) {
    const meters = Math.round(Math.hypot(target.x - player.x, target.y - player.y) / 16);
    text(`${meters}m`, 244, 81, 10, P.emberLight, 'right');
  }
  // Controls, bottom-left.
  panel(8, VIEW_H - 34, 372, 26, 0.55);
  text('WASD move · Mouse aim · Click attack · E interact · Shift sprint · Q horse · M map · N mute',
    14, VIEW_H - 27, 9, P.cream, 'left', false);
  // Interact prompt.
  const near = !G.dialog && player.dead <= 0 ? nearestInteract() : null;
  if (near) {
    const w = Math.max(170, near.label.length * 7 + 24);
    panel(VIEW_W / 2 - w / 2, VIEW_H - 76, w, 28, 0.85);
    text(near.label, VIEW_W / 2, VIEW_H - 68, 12, P.emberCore, 'center');
  }
  if (G.toastT > 0) {
    ctx.globalAlpha = clamp(G.toastT, 0, 1);
    panel(VIEW_W / 2 - 190, 52, 380, 28, 0.8);
    text(G.toast, VIEW_W / 2, 60, 12, P.cream, 'center');
    ctx.globalAlpha = 1;
  }
  // Boss bar.
  const boss = enemies.find((e) => e.boss);
  if (boss && boss.state !== 'dormant' && dist2(player.x, player.y, boss.x, boss.y) < 620 ** 2) {
    panel(VIEW_W / 2 - 190, VIEW_H - 118, 380, 36, 0.8);
    text('THE EMBER GOLEM', VIEW_W / 2, VIEW_H - 113, 12, P.emberLight, 'center');
    bar(VIEW_W / 2 - 176, VIEW_H - 96, 352, 10, boss.hp / boss.maxHp, P.lava,
      `${Math.ceil(boss.hp)} / ${boss.maxHp}`);
  }
  // Location / quest banner.
  if (G.banner && G.bannerT > 0) {
    const a = clamp(Math.min(G.bannerT, 3.4 - G.bannerT + 0.4), 0, 1);
    ctx.globalAlpha = a;
    const lift = Math.round((1 - a) * 8);
    text(G.banner.title, VIEW_W / 2, 104 - lift, 24, P.cream, 'center');
    rect(VIEW_W / 2 - 90, 134 - lift, 180, 2, P.gold);
    if (G.banner.sub) text(G.banner.sub, VIEW_W / 2, 141 - lift, 11, P.emberCore, 'center');
    ctx.globalAlpha = 1;
  }
  // Dialog box.
  if (G.dialog) {
    panel(52, VIEW_H - 118, VIEW_W - 104, 104, 0.92);
    rect(68, VIEW_H - 104, 34, 34, P.cloak);
    rect(76, VIEW_H - 98, 18, 18, P.skin);
    rect(74, VIEW_H - 102, 22, 8, P.cream);
    text(G.dialog.name, 114, VIEW_H - 104, 14, P.gold);
    const line = G.dialog.lines[G.dialog.index];
    const words = line.split(' ');
    let row = '', rowY = VIEW_H - 82;
    ctx.font = 'bold 12px ui-monospace, Menlo, Consolas, monospace';
    for (const word of words) {
      if (ctx.measureText(`${row} ${word}`).width > VIEW_W - 190 && row) {
        text(row, 114, rowY, 12, P.cream); row = word; rowY += 17;
      } else row = row ? `${row} ${word}` : word;
    }
    if (row) text(row, 114, rowY, 12, P.cream);
    text('E / Click ▸', VIEW_W - 70, VIEW_H - 34, 10, P.emberLight, 'right');
  }
  // Aim reticle.
  ctx.strokeStyle = P.cream; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(input.mouseX, input.mouseY, 7, 0, Math.PI * 2); ctx.stroke();
  rect(input.mouseX - 1, input.mouseY - 1, 2, 2, P.emberCore);
}
function drawBigMap() {
  ctx.fillStyle = 'rgba(26,18,16,0.72)'; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  panel(28, 18, VIEW_W - 56, VIEW_H - 36, 0.94);
  text('EMBERVALE — MAP', VIEW_W / 2, 28, 18, P.gold, 'center');
  drawMinimap(48, 58, 380, 270, true);
  text('◆ QUEST', 448, 62, 11, P.gold);
  const words = objectiveText().split(' ');
  let row = '', rowY = 80;
  ctx.font = 'bold 11px ui-monospace, Menlo, Consolas, monospace';
  for (const word of words) {
    if (ctx.measureText(`${row} ${word}`).width > 128 && row) { text(row, 448, rowY, 11, P.cream); row = word; rowY += 16; }
    else row = row ? `${row} ${word}` : word;
  }
  if (row) text(row, 448, rowY, 11, P.cream);
  text(`Shards  ${shardsHeld()} / 5`, 448, rowY + 30, 11, P.emberLight);
  text(`Gold    ${player.gold}`, 448, rowY + 50, 11, P.gold);
  text(`Level   ${player.level}`, 448, rowY + 70, 11, P.cream);
  text(`Foes    ${G.kills}`, 448, rowY + 90, 11, P.cream);
  text('M / Esc — close', VIEW_W / 2, VIEW_H - 42, 11, P.ashLight, 'center');
}
function formatTime(seconds) {
  const m = Math.floor(seconds / 60), s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}
function drawOverlays() {
  if (!G.started) {
    ctx.fillStyle = 'rgba(20,14,12,0.58)'; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    text('EMBERVALE', VIEW_W / 2, 62, 52, P.emberCore, 'center');
    rect(VIEW_W / 2 - 150, 124, 300, 3, P.gold);
    text('Five shards. One seal. A golem waking under the rift.', VIEW_W / 2, 138, 13, P.cream, 'center');
    text('Cross the vale on foot or horseback — village, lake bridge, pine forest,', VIEW_W / 2, 168, 11, P.cream, 'center', false);
    text('snowfield, desert ruins and the Ember Rift itself.', VIEW_W / 2, 184, 11, P.cream, 'center', false);
    panel(VIEW_W / 2 - 210, 212, 420, 74, 0.85);
    text('WASD / Arrows — move        Mouse — aim, Click / Space — attack', VIEW_W / 2, 222, 11, P.cream, 'center', false);
    text('E — talk / ride / open        Shift — sprint        Q — whistle for Bramble', VIEW_W / 2, 242, 11, P.cream, 'center', false);
    text('M — map        N — mute', VIEW_W / 2, 262, 11, P.cream, 'center', false);
    const pulse = 0.65 + 0.35 * Math.sin(G.time * 4);
    ctx.globalAlpha = pulse;
    text('▶  CLICK OR PRESS ANY KEY TO BEGIN', VIEW_W / 2, 306, 15, P.gold, 'center');
    ctx.globalAlpha = 1;
    return;
  }
  if (player.dead > 0) {
    ctx.fillStyle = 'rgba(60,10,10,0.45)'; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    text('YOU FALL…', VIEW_W / 2, 128, 36, P.danger, 'center');
    text('The lanterns of Emberfall pull you back.', VIEW_W / 2, 176, 13, P.cream, 'center');
    return;
  }
  if (G.won && !winDismissed && winT > 1.1) {
    ctx.fillStyle = 'rgba(20,14,12,0.62)'; ctx.fillRect(0, 0, VIEW_H, VIEW_H);
    ctx.fillStyle = 'rgba(20,14,12,0.62)'; ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    text('✦ VICTORY ✦', VIEW_W / 2, 66, 40, P.gold, 'center');
    text('The Emberheart is yours and the vale is safe.', VIEW_W / 2, 120, 14, P.cream, 'center');
    panel(VIEW_W / 2 - 170, 150, 340, 108, 0.9);
    text(`Time        ${formatTime(G.time)}`, VIEW_W / 2 - 110, 166, 13, P.cream);
    text(`Level       ${player.level}`, VIEW_W / 2 - 110, 190, 13, P.cream);
    text(`Foes felled ${G.kills}`, VIEW_W / 2 - 110, 214, 13, P.cream);
    text(`Gold earned ${G.goldEarned}`, VIEW_W / 2 - 110, 238, 13, P.gold);
    text('Click or press Enter to keep roaming', VIEW_W / 2, 282, 12, P.emberCore, 'center');
  }
}

// ------------------------------------------------------------------- loop
let lastTs = performance.now();
function frame(ts) {
  requestAnimationFrame(frame);
  const rawDt = Math.min((ts - lastTs) / 1000, 0.1);
  lastTs = ts;
  while (G.sfx.length) playSfx(G.sfx.shift());
  updateMusic();
  if (!G.started) {
    G.time += rawDt; // title screen stays alive behind the overlay
    updateFx(rawDt);
    updateCamera();
    if (input.clicked || input.anyKey) {
      G.started = true;
      unlockAudio();
      banner('EMBERFALL VILLAGE', 'Elder Mira waits by the well');
      sfx('quest');
    }
    input.pressed.clear(); input.clicked = false; input.anyKey = false;
  } else if (mapOpen) {
    if (hit('KeyM') || hit('Escape')) mapOpen = false;
    input.pressed.clear(); input.clicked = false; input.anyKey = false;
  } else {
    if (hit('KeyM')) mapOpen = true;
    if (G.won) {
      winT += rawDt;
      if (!winDismissed && winT > 1.1 && (input.clicked || hit('Enter'))) {
        winDismissed = true;
        input.clicked = false;
      }
    }
    updateGame(rawDt);
  }
  drawWorld();
  if (G.started) drawHUD();
  if (mapOpen) drawBigMap();
  drawOverlays();
}
updateCamera();
requestAnimationFrame(frame);
