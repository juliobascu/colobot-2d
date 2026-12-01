/**
 * Convierte un mapa ASCII en matriz de tiles.
 * . suelo  , suelo alt  # roca  ~ agua
 */
export function parseAsciiMap(rows) {
  const map = {
    '.': 'ground',
    ',': 'groundAlt',
    '#': 'rock',
    '~': 'water',
  };
  return rows.map((row) => [...row].map((ch) => map[ch] || 'ground'));
}

/** RNG simple reproducible */
function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Planeta procedural grande: bordes de roca, lagos, clusters de roca, suelo mixto.
 * Deja una zona limpia cerca de (clearTx, clearTy) para la nave.
 */
export function generatePlanetMap({
  w = 96,
  h = 72,
  lakes = 12,
  rockClusters = 32,
  altPatches = 40,
  seed = Date.now() & 0xffff,
  clearTx = 6,
  clearTy = 6,
  clearR = 7,
} = {}) {
  const rnd = makeRng(seed);
  const tiles = Array.from({ length: h }, () => Array(w).fill('ground'));

  const set = (x, y, t) => {
    if (y < 0 || x < 0 || y >= h || x >= w) return;
    tiles[y][x] = t;
  };

  // Borde rocoso
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) set(x, y, 'rock');
    }
  }

  // Parches de suelo alt
  for (let i = 0; i < altPatches; i++) {
    const cx = 3 + Math.floor(rnd() * (w - 6));
    const cy = 3 + Math.floor(rnd() * (h - 6));
    const r = 2 + Math.floor(rnd() * 5);
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy <= r * r && rnd() > 0.25) set(cx + dx, cy + dy, 'groundAlt');
      }
    }
  }

  // Clusters de roca
  for (let i = 0; i < rockClusters; i++) {
    const cx = 4 + Math.floor(rnd() * (w - 8));
    const cy = 4 + Math.floor(rnd() * (h - 8));
    // No tapar spawn
    if (Math.hypot(cx - clearTx, cy - clearTy) < clearR + 4) continue;
    const r = 1 + Math.floor(rnd() * 4);
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy <= r * r && rnd() > 0.2) set(cx + dx, cy + dy, 'rock');
      }
    }
  }

  // Lagos
  for (let i = 0; i < lakes; i++) {
    const cx = 5 + Math.floor(rnd() * (w - 10));
    const cy = 5 + Math.floor(rnd() * (h - 10));
    if (Math.hypot(cx - clearTx, cy - clearTy) < clearR + 6) continue;
    const r = 2 + Math.floor(rnd() * 5);
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy <= r * r * (0.7 + rnd() * 0.5)) set(cx + dx, cy + dy, 'water');
      }
    }
  }

  // Zona de aterrizaje despejada
  for (let dy = -clearR; dy <= clearR; dy++) {
    for (let dx = -clearR; dx <= clearR; dx++) {
      if (dx * dx + dy * dy <= clearR * clearR) {
        const t = Math.abs(dx) + Math.abs(dy) > clearR - 1 ? 'groundAlt' : 'ground';
        set(clearTx + dx, clearTy + dy, t);
      }
    }
  }

  // Reponer borde
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) set(x, y, 'rock');
    }
  }

  return tiles;
}

/** Etiquetas de depósitos para UI / marcadores */
export const ORE_META = {
  titaniumOre: {
    short: 'Ti',
    name: 'Titanio',
    color: '#ff8a80',
    minimap: '#ff5252',
  },
  uraniumOre: {
    short: 'U',
    name: 'Uranio',
    color: '#c6ff00',
    minimap: '#aeea00',
  },
  energy: {
    short: 'E',
    name: 'Energía',
    color: '#69f0ae',
    minimap: '#00e676',
  },
};
