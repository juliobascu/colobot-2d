import { CONFIG } from '../config.js';
import { clamp } from '../utils.js';

export class Renderer {
  constructor(canvas, assets) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.assets = assets;
    this.camera = { x: 0, y: 0 };
    this.cameraFocus = null; // {x,y} pan libre (minimapa)
    this.followUnit = true;
    this.minimapHit = null;
  }

  resize() {
    const parent = this.canvas.parentElement;
    const w = parent?.clientWidth || CONFIG.canvasWidth;
    const h = parent?.clientHeight || CONFIG.canvasHeight;
    this.canvas.width = w;
    this.canvas.height = h;
    this.ctx.imageSmoothingEnabled = false;
  }

  follow(target, world, dt) {
    const tw = this.canvas.width;
    const th = this.canvas.height;
    let desiredX;
    let desiredY;
    if (!this.followUnit && this.cameraFocus) {
      desiredX = this.cameraFocus.x - tw / 2;
      desiredY = this.cameraFocus.y - th / 2;
    } else {
      desiredX = target.x - tw / 2;
      desiredY = target.y - th / 2;
    }
    const maxX = Math.max(0, world.w - tw);
    const maxY = Math.max(0, world.h - th);
    const tx = clamp(desiredX, 0, maxX);
    const ty = clamp(desiredY, 0, maxY);
    const t = 1 - Math.exp(-CONFIG.cameraLerp * dt);
    this.camera.x += (tx - this.camera.x) * t;
    this.camera.y += (ty - this.camera.y) * t;
  }

  /** Centra la cámara en una posición del mundo (clic minimapa) */
  panTo(wx, wy, world) {
    const tw = this.canvas.width;
    const th = this.canvas.height;
    this.cameraFocus = { x: wx, y: wy };
    this.followUnit = false;
    this.camera.x = clamp(wx - tw / 2, 0, Math.max(0, world.w - tw));
    this.camera.y = clamp(wy - th / 2, 0, Math.max(0, world.h - th));
  }

  resumeFollow() {
    this.followUnit = true;
    this.cameraFocus = null;
  }

  /** Si (sx,sy) cae en el minimapa, devuelve coords de mundo */
  hitMinimap(sx, sy, world) {
    const m = this.minimapHit;
    if (!m || !world) return null;
    if (sx < m.x0 || sy < m.y0 || sx > m.x0 + m.mw || sy > m.y0 + m.mh) return null;
    const wx = ((sx - m.x0) / m.mw) * world.w;
    const wy = ((sy - m.y0) / m.mh) * world.h;
    return { x: wx, y: wy };
  }

  render(world) {
    const ctx = this.ctx;
    const { width, height } = this.canvas;
    const ui = this.assets.getUi();
    const ts = world.tileSize;
    const t = world.time;
    this.assets.time = t;
    ctx.imageSmoothingEnabled = false;

    ctx.fillStyle = ui.fog || '#05070b';
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.translate(-Math.floor(this.camera.x), -Math.floor(this.camera.y));

    const x0 = Math.max(0, Math.floor(this.camera.x / ts) - 1);
    const y0 = Math.max(0, Math.floor(this.camera.y / ts) - 1);
    const x1 = Math.min(world.tiles[0].length, Math.ceil((this.camera.x + width) / ts) + 1);
    const y1 = Math.min(world.tiles.length, Math.ceil((this.camera.y + height) / ts) + 1);

    for (let ty = y0; ty < y1; ty++) {
      for (let tx = x0; tx < x1; tx++) {
        if (!world.isExplored(tx, ty)) continue;
        const key = world.tiles[ty][tx];
        this.assets.drawTile(ctx, key, tx * ts, ty * ts, ts, t);
        if (!world.isVisible(tx, ty)) {
          ctx.fillStyle = ui.fogMemory || '#00000099';
          ctx.fillRect(tx * ts, ty * ts, ts, ts);
        }
      }
    }

    for (const b of world.buildings) {
      if (!b.seen && !world.isWorldExplored(b.x, b.y)) continue;
      const dim = !world.isWorldVisible(b.x, b.y);
      if (dim) ctx.globalAlpha = 0.55;
      this.assets.draw(ctx, 'buildings', b.kind, b.x, b.y, null, 0, t);
      if (!dim) this.#drawBuildingFx(ctx, b, t);
      if (b.busy > 0 && !dim) {
        ctx.fillStyle = ui.accent;
        ctx.fillRect(b.x - 28, b.y - 48, 56 * Math.min(1, 1 - b.busy / 5), 5);
        ctx.strokeStyle = '#000';
        ctx.strokeRect(b.x - 28, b.y - 48, 56, 5);
      }
      // Barra de extracción del Derrick
      if (!dim && b.kind === 'derrick') {
        const spot = world.oreSpots?.find((s) => s.id === b.spotId);
        const alive = spot && spot.amount > 0;
        const p = alive ? b.extractProgress || 0 : 0;
        ctx.fillStyle = '#1a1a1a';
        ctx.fillRect(b.x - 28, b.y - 50, 56, 7);
        ctx.fillStyle = b.blocked ? '#ff7043' : '#ffca28';
        ctx.fillRect(b.x - 28, b.y - 50, 56 * p, 7);
        ctx.strokeStyle = b.blocked ? '#ff5252' : '#ff9f43';
        ctx.lineWidth = 1;
        ctx.strokeRect(b.x - 28, b.y - 50, 56, 7);
        ctx.fillStyle = b.blocked ? '#ff8a80' : '#ffe082';
        ctx.font = '9px Consolas, monospace';
        ctx.textAlign = 'center';
        if (!alive) ctx.fillText('AGOTADO', b.x, b.y - 54);
        else if (b.blocked) ctx.fillText('BLOQUEADO', b.x, b.y - 54);
        else ctx.fillText(`EXTRAER ${Math.round(p * 100)}%`, b.x, b.y - 54);
        if (alive) {
          ctx.fillStyle = '#b8ffb0';
          ctx.fillText(`×${spot.amount}`, b.x, b.y + 40);
        }
      }
      // etiquetas de almacén / fábrica / estación / convertidor
      if (!dim && (b.kind === 'storagePad' || b.kind === 'storageCrate')) {
        const cap = this.assets.getEntry('buildings', b.kind)?.capacity ?? 20;
        ctx.fillStyle = '#ffea00';
        ctx.font = '11px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`${b.stored || 0}/${cap}`, b.x, b.y + 36);
      }
      if (!dim && b.kind === 'botFactory') {
        const max = b.inventoryMax ?? 10;
        ctx.fillStyle = '#ce93d8';
        ctx.font = '10px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`Ti ${b.inventory || 0}/${max}`, b.x, b.y + 38);
        if (b.busy > 0) {
          ctx.fillStyle = '#fff59d';
          ctx.fillText('FABRICANDO…', b.x, b.y - 52);
        }
      }
      if (!dim && b.kind === 'converter') {
        const qMax = 5;
        if ((b.inputQueue || 0) > 0 || b.busy > 0) {
          ctx.fillStyle = '#ffca28';
          ctx.font = '10px Consolas, monospace';
          ctx.textAlign = 'center';
          ctx.fillText(
            b.busy > 0 ? `Trabajo · cola ${b.inputQueue || 0}` : `Cola ${b.inputQueue}/${qMax}`,
            b.x,
            b.y + 38
          );
        }
      }
      if (!dim && b.kind === 'powerStation') {
        const max = b.batteryMax || 5;
        const pct = Math.max(0, Math.min(1, (b.battery || 0) / max));
        ctx.fillStyle = '#222';
        ctx.fillRect(b.x - 24, b.y + 32, 48, 6);
        ctx.fillStyle = pct < 0.2 ? '#ff5252' : '#69f0ae';
        ctx.fillRect(b.x - 24, b.y + 32, 48 * pct, 6);
        ctx.strokeStyle = '#39ff1466';
        ctx.strokeRect(b.x - 24, b.y + 32, 48, 6);
        ctx.fillStyle = '#b8ffb0';
        ctx.font = '9px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          `BAT ${(b.battery || 0).toFixed(1)}/${max} · ✦${b.panelCount || 0}`,
          b.x,
          b.y + 48
        );
      }
      if (!dim && b.kind === 'solarPanel') {
        const pulse = 0.4 + 0.4 * Math.sin(t * 3 + b.x);
        ctx.fillStyle = `rgba(255, 238, 88, ${pulse})`;
        ctx.beginPath();
        ctx.arc(b.x, b.y - 18, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      if (!dim && b.kind === 'repairCenter') {
        ctx.strokeStyle = 'rgba(105, 240, 174, 0.25)';
        ctx.beginPath();
        ctx.arc(b.x, b.y, 80, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#69f0ae';
        ctx.font = '9px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('REPAIR', b.x, b.y + 40);
      }
      if (!dim && b.kind === 'powerStation' && b.onEnergySpot) {
        ctx.fillStyle = '#69f0ae';
        ctx.font = '9px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('GEO E', b.x, b.y + 56);
      }
      if (!dim && b.kind === 'lightningConductor') {
        const range = 170;
        const pulse = 0.15 + 0.1 * Math.sin(t * 4);
        ctx.strokeStyle = `rgba(255, 238, 88, ${pulse})`;
        ctx.beginPath();
        ctx.arc(b.x, b.y, range, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#ffee58';
        ctx.font = '9px Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.fillText('ROD', b.x, b.y + 40);
      }
      if (!dim && b.floatMsg) {
        const a = Math.min(1, b.floatMsg.life / 0.35);
        ctx.globalAlpha = a;
        ctx.fillStyle = 'rgba(2,8,5,0.88)';
        ctx.font = '11px Consolas, monospace';
        ctx.textAlign = 'center';
        const tw = Math.max(40, ctx.measureText(b.floatMsg.text).width + 12);
        ctx.fillRect(b.x - tw / 2, b.y - 58, tw, 16);
        ctx.strokeStyle = '#39ff14';
        ctx.strokeRect(b.x - tw / 2, b.y - 58, tw, 16);
        ctx.fillStyle = '#39ff14';
        ctx.fillText(b.floatMsg.text, b.x, b.y - 46);
        ctx.globalAlpha = 1;
      }
      if (!dim && world.selectedBuildingId === b.id) {
        ctx.strokeStyle = '#ff9f43';
        ctx.lineWidth = 2;
        ctx.strokeRect(b.x - 32, b.y - 32, 64, 64);
      }
      if (!dim) this.#hpBar(ctx, b.x, b.y - 42, b.hp, b.maxHp, 48);
      if (!dim && b.kind === 'defenseTower') this.#drawTowerCannon(ctx, b, t);
      ctx.globalAlpha = 1;
    }

    for (const item of world.items) {
      if (!world.isWorldVisible(item.x, item.y)) continue;
      this.assets.draw(ctx, 'items', item.kind, item.x, item.y, null, 0, t);
      this.#drawItemGlow(ctx, item, t);
    }

    for (const m of world.markers || []) {
      if (!world.isWorldExplored(m.x, m.y)) continue;
      this.assets.draw(ctx, 'items', m.kind || 'oreMarker', m.x, m.y, null, 0, t);
      this.#drawOreMarkerLabel(ctx, m, t);
    }

    for (const nest of world.nests || []) {
      if (nest.hp <= 0) continue;
      if (!nest.seen && !world.isWorldExplored(nest.x, nest.y)) continue;
      const dim = !world.isWorldVisible(nest.x, nest.y);
      if (dim) ctx.globalAlpha = 0.5;
      this.#drawNest(ctx, nest, t);
      if (!dim) this.#hpBar(ctx, nest.x, nest.y - 36, nest.hp, nest.maxHp, 44);
      ctx.globalAlpha = 1;
    }

    for (const a of world.aliens) {
      if (!world.isWorldVisible(a.x, a.y)) continue;
      this.assets.draw(ctx, 'aliens', a.kind, a.x, a.y, null, 0, t, (() => {
        const c = Math.cos(a.facing);
        if (Math.abs(c) > 0.25) a._flipH = c > 0;
        return !!a._flipH;
      })());
      this.#hpBar(ctx, a.x, a.y - 28, a.hp, a.maxHp, 40);
    }

    for (const u of world.units) {
      if (u.hp <= 0) continue;
      if (u.id !== world.selectedId && !world.isWorldVisible(u.x, u.y)) continue;
      // Solo espejo horizontal (sprites miran a la izquierda por defecto)
      const c = Math.cos(u.facing);
      if (Math.abs(c) > 0.25) u._flipH = c > 0;
      const flipH = !!u._flipH;
      this.assets.draw(ctx, 'units', u.kind, u.x, u.y, null, 0, t, flipH);
      if (u.carrying) {
        this.assets.draw(ctx, 'items', u.carrying.kind, u.x + 18, u.y - 20, 24, 0, t);
      }
      this.#hpBar(ctx, u.x, u.y - 34, u.hp, u.maxHp, 40);
      if (u.kind !== 'astronaut') {
        this.#energyBar(ctx, u.x, u.y - 28, u.energy ?? 1, 40);
      }
      if (u.id === world.selectedId) {
        ctx.strokeStyle = ui.accent;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(u.x, u.y, 30, 0, Math.PI * 2);
        ctx.stroke();
        // Línea de mira al objetivo de combate
        if (u.kind === 'shooter' && u.combatTargetId) {
          const tgt =
            world.aliens.find((a) => a.id === u.combatTargetId) ||
            world.nests?.find((n) => n.id === u.combatTargetId);
          if (tgt && tgt.hp > 0) {
            ctx.strokeStyle = 'rgba(255, 82, 82, 0.55)';
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(u.x, u.y);
            ctx.lineTo(tgt.x, tgt.y);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }
      }
      if (u.kind === 'shooter' && (u.muzzleFlash || 0) > 0) {
        const ang = u.facing || 0;
        ctx.fillStyle = `rgba(255, 224, 102, ${u.muzzleFlash * 8})`;
        ctx.beginPath();
        ctx.arc(u.x + Math.cos(ang) * 24, u.y + Math.sin(ang) * 24, 5, 0, Math.PI * 2);
        ctx.fill();
      }
      if (u.shieldOn && u.kind === 'shooter') {
        const pulse = 0.35 + 0.25 * Math.sin(t * 6);
        ctx.strokeStyle = `rgba(130, 177, 255, ${pulse})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(u.x, u.y, 34, 0, Math.PI * 2);
        ctx.stroke();
      }
      if ((u.nuclearLeft || 0) > 0) {
        const pulse = 0.4 + 0.3 * Math.sin(t * 5);
        ctx.fillStyle = `rgba(198, 255, 0, ${pulse})`;
        ctx.beginPath();
        ctx.arc(u.x + 18, u.y - 18, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      if ((u.kind === 'shooter' || u.kind === 'phazer') && (u.heat || 0) > 0.05) {
        const hw = 36;
        ctx.fillStyle = '#222';
        ctx.fillRect(u.x - hw / 2, u.y - 36, hw, 3);
        ctx.fillStyle = (u.overheatLock || 0) > 0 ? '#ff1744' : '#ff9100';
        ctx.fillRect(u.x - hw / 2, u.y - 36, hw * Math.min(1, u.heat), 3);
      }
      if (u.cbot?.running) {
        const blink = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 8));
        ctx.fillStyle = `rgba(57,255,20,${blink})`;
        ctx.beginPath();
        ctx.arc(u.x + 18, u.y - 18, 4, 0, Math.PI * 2);
        ctx.fill();
        const pname = u.cbot.programName || 'CBOT';
        ctx.fillStyle = '#39ff14';
        ctx.font = '10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`▶ ${pname}`.slice(0, 22), u.x, u.y - 44);
      }
      if (u.speech?.text) {
        this.#drawSpeech(ctx, u.x, u.y - 58, u.speech.text, u.speech.life);
      }
    }

    for (const p of world.projectiles) {
      if (!world.isWorldVisible(p.x, p.y)) continue;
      ctx.fillStyle = '#ffe066';
      ctx.fillRect(p.x - 3, p.y - 3, 6, 6);
    }

    for (const p of world.particles) {
      if (!world.isWorldVisible(p.x, p.y)) continue;
      ctx.globalAlpha = Math.max(0, p.life * 2);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - 3, p.y - 3, 6, 6);
      ctx.globalAlpha = 1;
    }

    for (const ping of world.radarPings) {
      const alpha = Math.max(0, ping.life / 3.5);
      const isDep = ping.kind === 'deposit';
      ctx.strokeStyle = isDep
        ? `rgba(255, 82, 82, ${alpha})`
        : `rgba(78, 205, 196, ${alpha})`;
      ctx.lineWidth = 2;
      const r = 12 + (3.5 - Math.min(3.5, ping.life)) * 28;
      ctx.beginPath();
      ctx.arc(ping.x, ping.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = isDep
        ? `rgba(255, 82, 82, ${alpha})`
        : `rgba(255, 212, 59, ${alpha})`;
      ctx.fillRect(ping.x - 4, ping.y - 4, 8, 8);
      if (isDep) {
        ctx.fillStyle = `rgba(255, 234, 167, ${alpha})`;
        ctx.font = '10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText('DEPÓSITO', ping.x, ping.y - r - 6);
      }
    }

    if (world.buildMode && world._ghost) {
      const ok = world.canPlaceAt(world._ghost.x, world._ghost.y, world.buildMode);
      ctx.globalAlpha = 0.55;
      this.assets.draw(ctx, 'buildings', world.buildMode, world._ghost.x, world._ghost.y);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = ok ? '#69f0ae' : '#ff5252';
      ctx.lineWidth = 2;
      ctx.strokeRect(world._ghost.x - 28, world._ghost.y - 28, 56, 56);
    }

    // círculo de visión de la unidad seleccionada (ayuda)
    const sel = world.selected;
    if (sel && sel.hp > 0) {
      const tiles = sel.kind === 'astronaut' ? CONFIG.visionTiles : CONFIG.botVisionTiles;
      ctx.strokeStyle = 'rgba(0,229,255,0.25)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(sel.x, sel.y, tiles * ts, 0, Math.PI * 2);
      ctx.stroke();
    }

    // marcador del tutorial
    const marker = world.tutorial?.marker;
    if (marker) {
      const pulse = 0.5 + 0.5 * Math.sin(world.time * 4);
      ctx.strokeStyle = `rgba(0,229,255,${0.4 + pulse * 0.5})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(marker.x, marker.y, 18 + pulse * 8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = `rgba(0,229,255,${0.3 + pulse * 0.3})`;
      ctx.beginPath();
      ctx.arc(marker.x, marker.y, 8, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    if (world.storm?.active) {
      const flash = 0.08 + 0.06 * Math.sin(t * 18);
      ctx.fillStyle = `rgba(120, 160, 220, ${flash})`;
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#e0f7fa';
      ctx.font = 'bold 14px Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        `⚡ TORMENTA · ${Math.ceil(world.storm.left)}s · rayos ${world.storm.strikes || 0}`,
        width / 2,
        28
      );
    }

    this.#drawShipChrome(world, width, height);
    this.#drawMinimap(world, width, height);
  }

  /** Marcos y etiquetas estilo consola de nave */
  #drawShipChrome(world, width, height) {
    const ctx = this.ctx;
    const green = 'rgba(57, 255, 20, 0.85)';
    const dim = 'rgba(57, 255, 20, 0.3)';
    const amber = 'rgba(255, 159, 67, 0.9)';
    const L = 22;

    ctx.save();
    ctx.strokeStyle = green;
    ctx.lineWidth = 1.5;
    const corners = [
      [6, 6, 1, 1],
      [width - 6, 6, -1, 1],
      [6, height - 6, 1, -1],
      [width - 6, height - 6, -1, -1],
    ];
    for (const [x, y, sx, sy] of corners) {
      ctx.beginPath();
      ctx.moveTo(x, y + sy * L);
      ctx.lineTo(x, y);
      ctx.lineTo(x + sx * L, y);
      ctx.stroke();
    }

    ctx.fillStyle = green;
    ctx.font = '10px Consolas, monospace';
    ctx.fillText('PX 01 // VIEWPORT', 12, 16);
    ctx.fillStyle = amber;
    ctx.fillText(`T+${Math.floor(world.time).toString().padStart(4, '0')}`, 12, height - 10);
    ctx.fillStyle = dim;
    ctx.fillText('SCAN 1.0s', width / 2 - 28, height - 10);

    const sel = world.selected || world.player;
    if (sel && sel.kind !== 'astronaut') {
      const pct = Math.round((sel.energy ?? 1) * 100);
      const bx = 12;
      const by = 24;
      ctx.fillStyle = 'rgba(2, 8, 5, 0.75)';
      ctx.fillRect(bx, by, 110, 22);
      ctx.strokeStyle = green;
      ctx.strokeRect(bx, by, 110, 22);
      ctx.fillStyle = amber;
      ctx.font = '9px Consolas, monospace';
      ctx.fillText('FUEL', bx + 5, by + 10);
      ctx.fillStyle = green;
      ctx.fillText(`${pct}%`, bx + 80, by + 10);
      ctx.fillStyle = '#020805';
      ctx.fillRect(bx + 5, by + 13, 100, 5);
      ctx.fillStyle = pct < 25 ? '#ff3b3b' : '#39ff14';
      ctx.fillRect(bx + 5, by + 13, 100 * (pct / 100), 5);
    }

    ctx.restore();
  }

  #drawMinimap(world, width, height) {
    const ctx = this.ctx;
    const mw = 160;
    const mh = 120;
    const pad = 12;
    const x0 = width - mw - pad;
    const y0 = height - mh - pad;
    const sx = mw / world.w;
    const sy = mh / world.h;
    this.minimapHit = { x0, y0, mw, mh };

    ctx.fillStyle = '#020805ee';
    ctx.fillRect(x0 - 4, y0 - 18, mw + 8, mh + 26);
    ctx.strokeStyle = '#39ff1488';
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 - 4, y0 - 18, mw + 8, mh + 26);
    ctx.fillStyle = '#ff9f43';
    ctx.font = '9px Consolas, monospace';
    ctx.fillText('SECTOR MAP · clic para ir', x0, y0 - 6);

    ctx.fillStyle = '#05070bcc';
    ctx.fillRect(x0 - 2, y0 - 2, mw + 4, mh + 4);
    ctx.strokeStyle = '#39ff1466';
    ctx.strokeRect(x0 - 2, y0 - 2, mw + 4, mh + 4);

    const rows = world.tiles.length;
    const cols = world.tiles[0].length;
    const ts = world.tileSize;
    for (let ty = 0; ty < rows; ty++) {
      for (let tx = 0; tx < cols; tx++) {
        if (!world.isExplored(tx, ty)) continue;
        const key = world.tiles[ty][tx];
        ctx.fillStyle =
          key === 'water' ? '#1976d2' : key === 'rock' ? '#6d4c41' : world.isVisible(tx, ty) ? '#43a047' : '#1b5e20';
        ctx.fillRect(x0 + tx * ts * sx, y0 + ty * ts * sy, Math.max(1, ts * sx), Math.max(1, ts * sy));
      }
    }

    for (const b of world.buildings) {
      if (!b.seen && !world.isWorldExplored(b.x, b.y)) continue;
      ctx.fillStyle = '#90caf9';
      ctx.fillRect(x0 + b.x * sx - 1, y0 + b.y * sy - 1, 3, 3);
    }
    for (const u of world.units) {
      if (u.hp <= 0) continue;
      ctx.fillStyle = u.id === world.selectedId ? '#00e5ff' : '#ffee58';
      ctx.fillRect(x0 + u.x * sx - 1, y0 + u.y * sy - 1, 3, 3);
    }
    for (const m of world.markers || []) {
      const isU = m.oreKind === 'uraniumOre';
      ctx.fillStyle = isU ? '#aeea00' : '#ff5252';
      ctx.fillRect(x0 + m.x * sx - 1, y0 + m.y * sy - 1, 3, 3);
    }
    for (const nest of world.nests || []) {
      if (nest.hp <= 0 || (!nest.seen && !world.isWorldExplored(nest.x, nest.y))) continue;
      ctx.fillStyle = '#6d4c41';
      ctx.fillRect(x0 + nest.x * sx - 2, y0 + nest.y * sy - 2, 4, 4);
    }

    // Pings de radar (mismo que en el viewport)
    for (const ping of world.radarPings || []) {
      const px = x0 + ping.x * sx;
      const py = y0 + ping.y * sy;
      const lifeMax = 3.5;
      const alpha = Math.max(0.25, Math.min(1, ping.life / lifeMax));
      const isDep = ping.kind === 'deposit';
      const pulse = 2 + (lifeMax - Math.min(lifeMax, ping.life)) * 3;
      ctx.strokeStyle = isDep
        ? `rgba(255, 82, 82, ${alpha})`
        : `rgba(78, 205, 196, ${alpha})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(px, py, pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = isDep
        ? `rgba(255, 82, 82, ${alpha})`
        : `rgba(255, 212, 59, ${alpha})`;
      ctx.beginPath();
      ctx.arc(px, py, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // cámara
    ctx.strokeStyle = '#ffffff88';
    ctx.strokeRect(
      x0 + this.camera.x * sx,
      y0 + this.camera.y * sy,
      width * sx,
      height * sy
    );
  }

  #drawSpeech(ctx, x, y, text, life) {
    const msg = String(text).slice(0, 28);
    ctx.save();
    ctx.font = '11px Consolas, monospace';
    ctx.textAlign = 'center';
    const w = Math.max(40, ctx.measureText(msg).width + 14);
    const h = 20;
    const alpha = Math.min(1, life / 0.4);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(2, 8, 5, 0.92)';
    ctx.strokeStyle = '#39ff14';
    ctx.lineWidth = 1;
    const bx = x - w / 2;
    const by = y - h;
    ctx.fillRect(bx, by, w, h);
    ctx.strokeRect(bx, by, w, h);
    ctx.beginPath();
    ctx.moveTo(x - 4, y);
    ctx.lineTo(x, y + 6);
    ctx.lineTo(x + 4, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#39ff14';
    ctx.fillText(msg, x, by + 14);
    ctx.restore();
  }

  #drawBuildingFx(ctx, b, t) {
    const blink = 0.5 + 0.5 * Math.sin(t * 6 + b.x);
    ctx.save();
    if (b.kind === 'converter') {
      ctx.strokeStyle = `rgba(255, 202, 40, ${0.35 + blink * 0.4})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(b.x, b.y - 8, 10 + blink * 3, t * 3, t * 3 + Math.PI * 1.2);
      ctx.stroke();
      ctx.fillStyle = `rgba(255, 234, 167, ${blink})`;
      ctx.beginPath();
      ctx.arc(b.x + 14, b.y - 22, 3, 0, Math.PI * 2);
      ctx.fill();
    } else if (b.kind === 'radarStation') {
      ctx.strokeStyle = `rgba(57, 255, 20, ${0.25 + blink * 0.35})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(b.x, b.y, 22 + blink * 8, 0, Math.PI * 2);
      ctx.stroke();
      const ang = t * 2.5;
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x + Math.cos(ang) * 28, b.y + Math.sin(ang) * 28);
      ctx.stroke();
    } else if (b.kind === 'powerStation' || b.kind === 'powerPlant') {
      ctx.fillStyle = `rgba(255, 238, 88, ${0.3 + blink * 0.5})`;
      ctx.beginPath();
      ctx.arc(b.x, b.y - 20, 4 + blink * 2, 0, Math.PI * 2);
      ctx.fill();
    } else if (b.kind === 'defenseTower') {
      ctx.fillStyle = `rgba(255, 82, 82, ${blink})`;
      ctx.fillRect(b.x - 2, b.y - 28, 4, 4);
    } else if (b.kind === 'storagePad' || b.kind === 'storageCrate') {
      if ((b.stored || 0) > 0) {
        ctx.fillStyle = `rgba(236, 239, 241, ${0.2 + blink * 0.3})`;
        ctx.fillRect(b.x - 16, b.y - 6, 32, 4);
      }
    } else if (b.kind === 'spaceship') {
      ctx.fillStyle = `rgba(57, 255, 20, ${blink})`;
      ctx.beginPath();
      ctx.arc(b.x - 12, b.y - 18, 3, 0, Math.PI * 2);
      ctx.arc(b.x + 12, b.y - 18, 3, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = `rgba(57, 255, 20, ${blink})`;
      ctx.beginPath();
      ctx.arc(b.x + 16, b.y - 18, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  #drawItemGlow(ctx, item, t) {
    // Solo halo suave encima — no mueve ni escala el sprite
    const g = 0.12 + 0.1 * Math.sin(t * 3.5 + item.x * 0.05);
    ctx.save();
    ctx.globalAlpha = g;
    ctx.fillStyle =
      item.kind === 'powerCell'
        ? '#ffee58'
        : item.kind === 'titanium'
          ? '#eceff1'
          : item.kind === 'titaniumOre'
            ? '#a1887f'
            : '#39ff14';
    ctx.beginPath();
    ctx.arc(item.x, item.y, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  #drawTowerCannon(ctx, b, t) {
    const ang = b.facing ?? -Math.PI / 2;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(ang);
    ctx.fillStyle = '#455a64';
    ctx.fillRect(4, -4, 22, 8);
    ctx.fillStyle = '#90a4ae';
    ctx.fillRect(20, -2, 10, 4);
    if ((b.muzzleFlash || 0) > 0) {
      ctx.fillStyle = `rgba(255, 224, 102, ${b.muzzleFlash * 8})`;
      ctx.beginPath();
      ctx.arc(32, 0, 5, 0, Math.PI * 2);
      ctx.fill();
    }
    // Anillo de rango débil si tiene target
    ctx.restore();
    if (b.combatTargetId) {
      ctx.strokeStyle = 'rgba(255, 82, 82, 0.15)';
      ctx.beginPath();
      ctx.arc(b.x, b.y, 260, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  #drawOreMarkerLabel(ctx, m, t) {
    const color =
      m.color ||
      (m.oreKind === 'uraniumOre' ? '#c6ff00' : m.oreKind === 'energy' ? '#69f0ae' : '#ff8a80');
    const label = m.label || (m.oreKind === 'uraniumOre' ? 'U' : m.oreKind === 'energy' ? 'E' : 'Ti');
    const pulse = 0.55 + 0.45 * Math.sin(t * 4 + m.x);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.35 + pulse * 0.35;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(m.x, m.y, 16 + pulse * 3, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(2,8,5,0.85)';
    ctx.fillRect(m.x - 14, m.y - 34, 28, 14);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.strokeRect(m.x - 14, m.y - 34, 28, 14);
    ctx.fillStyle = color;
    ctx.font = 'bold 11px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(label, m.x, m.y - 23);
    if (m.amount != null && m.oreKind !== 'energy') {
      ctx.fillStyle = '#b8ffb0';
      ctx.font = '9px Consolas, monospace';
      ctx.fillText(`×${m.amount}`, m.x, m.y + 26);
    }
    ctx.restore();
  }

  #drawNest(ctx, nest, t) {
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.2 + nest.x);
    ctx.save();
    // Montículo
    ctx.fillStyle = '#4e342e';
    ctx.beginPath();
    ctx.ellipse(nest.x, nest.y + 6, 26, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#6d4c41';
    ctx.beginPath();
    ctx.ellipse(nest.x, nest.y, 20, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3e2723';
    ctx.beginPath();
    ctx.ellipse(nest.x, nest.y - 2, 10, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    // Huevo / brillo
    ctx.fillStyle = nest.kind === 'spider' ? `rgba(171,71,188,${0.4 + pulse * 0.4})` : `rgba(255,152,0,${0.4 + pulse * 0.4})`;
    ctx.beginPath();
    ctx.arc(nest.x, nest.y - 4, 4 + pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffcc80';
    ctx.font = '9px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('NIDO', nest.x, nest.y + 28);
    ctx.restore();
  }

  #hpBar(ctx, x, y, hp, maxHp, w) {
    const h = 5;
    ctx.fillStyle = '#222';
    ctx.fillRect(x - w / 2, y, w, h);
    ctx.fillStyle = hp / maxHp > 0.35 ? '#69f0ae' : '#ff5252';
    ctx.fillRect(x - w / 2, y, w * Math.max(0, hp / maxHp), h);
  }

  #energyBar(ctx, x, y, energy, w) {
    const h = 4;
    ctx.fillStyle = '#222';
    ctx.fillRect(x - w / 2, y, w, h);
    ctx.fillStyle = '#ffee58';
    ctx.fillRect(x - w / 2, y, w * Math.max(0, Math.min(1, energy)), h);
  }

  screenToWorld(sx, sy) {
    return { x: sx + this.camera.x, y: sy + this.camera.y };
  }
}
