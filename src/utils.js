export function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export function dist(ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  return Math.hypot(dx, dy);
}

export function angleTo(ax, ay, bx, by) {
  return Math.atan2(by - ay, bx - ax);
}

/** Diferencia angular firmada en [-PI, PI] */
export function angleDiff(from, to) {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Gira `facing` hacia `targetAng` a velocidad maxRadPerSec; devuelve si quedó alineado */
export function turnToward(facing, targetAng, maxRadPerSec, dt, alignRad = 0.12) {
  const d = angleDiff(facing, targetAng);
  const step = Math.sign(d) * Math.min(Math.abs(d), maxRadPerSec * dt);
  const next = facing + step;
  return { facing: next, aligned: Math.abs(angleDiff(next, targetAng)) <= alignRad };
}

export function moveTowards(x, y, tx, ty, speed, dt) {
  const d = dist(x, y, tx, ty);
  if (d < 1) return { x: tx, y: ty, arrived: true };
  const step = Math.min(d, speed * dt);
  return {
    x: x + ((tx - x) / d) * step,
    y: y + ((ty - y) / d) * step,
    arrived: step >= d,
  };
}

export function uid(prefix = 'id') {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

export function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}
