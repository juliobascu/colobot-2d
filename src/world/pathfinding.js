import { CONFIG } from '../config.js';

/**
 * A* sobre tiles caminables (no rock / no water).
 * Devuelve waypoints en coordenadas de mundo (centros de tile).
 */
export function findPath(world, fromX, fromY, toX, toY) {
  const ts = world.tileSize;
  const start = {
    tx: Math.floor(fromX / ts),
    ty: Math.floor(fromY / ts),
  };
  const goal = {
    tx: Math.floor(toX / ts),
    ty: Math.floor(toY / ts),
  };

  if (!world.inBounds(goal.tx, goal.ty) || !walkable(world, goal.tx, goal.ty)) {
    return [];
  }
  if (start.tx === goal.tx && start.ty === goal.ty) {
    return [{ x: toX, y: toY }];
  }

  const key = (tx, ty) => `${tx},${ty}`;
  const open = new Map();
  const came = new Map();
  const gScore = new Map();
  const fScore = new Map();

  const sk = key(start.tx, start.ty);
  open.set(sk, start);
  gScore.set(sk, 0);
  fScore.set(sk, heuristic(start, goal));

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];

  let guard = 0;
  while (open.size && guard++ < 8000) {
    let currentKey = null;
    let bestF = Infinity;
    for (const [k, node] of open) {
      const f = fScore.get(k) ?? Infinity;
      if (f < bestF) {
        bestF = f;
        currentKey = k;
      }
    }
    const current = open.get(currentKey);
    open.delete(currentKey);

    if (current.tx === goal.tx && current.ty === goal.ty) {
      const path = reconstruct(came, current, key);
      return path.map((n) => ({
        x: n.tx * ts + ts / 2,
        y: n.ty * ts + ts / 2,
      }));
    }

    for (const [dx, dy] of dirs) {
      const nx = current.tx + dx;
      const ny = current.ty + dy;
      if (!world.inBounds(nx, ny) || !walkable(world, nx, ny)) continue;
      // evitar cortar esquinas por diagonales
      if (dx !== 0 && dy !== 0) {
        if (!walkable(world, current.tx + dx, current.ty) || !walkable(world, current.tx, current.ty + dy)) {
          continue;
        }
      }
      const nk = key(nx, ny);
      const step = dx !== 0 && dy !== 0 ? 1.414 : 1;
      const tentative = (gScore.get(currentKey) ?? Infinity) + step;
      if (tentative < (gScore.get(nk) ?? Infinity)) {
        came.set(nk, current);
        gScore.set(nk, tentative);
        fScore.set(nk, tentative + heuristic({ tx: nx, ty: ny }, goal));
        if (!open.has(nk)) open.set(nk, { tx: nx, ty: ny });
      }
    }
  }
  return [];
}

function walkable(world, tx, ty) {
  const t = world.tiles[ty][tx];
  return t !== 'rock' && t !== 'water';
}

function heuristic(a, b) {
  const dx = Math.abs(a.tx - b.tx);
  const dy = Math.abs(a.ty - b.ty);
  return dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy);
}

function reconstruct(came, current, keyFn) {
  const path = [current];
  let k = keyFn(current.tx, current.ty);
  while (came.has(k)) {
    current = came.get(k);
    path.push(current);
    k = keyFn(current.tx, current.ty);
  }
  path.reverse();
  return path;
}

export function followPath(unit, dt, world) {
  if (!unit.path?.length) return { arrived: true };
  const target = unit.path[0];
  const r = world.moveUnit(unit, target.x, target.y, dt);
  if (r.arrived || Math.hypot(unit.x - target.x, unit.y - target.y) < 8) {
    unit.path.shift();
  }
  return { arrived: unit.path.length === 0 };
}
