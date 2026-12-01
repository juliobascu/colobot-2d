import { dist } from '../utils.js';

const HELP = {
  astronaut: 'Tu personaje. Muévelo con WASD. E agarra/suelta.',
  sniffer: 'F = sniff (Ti/U/E) o thump si hay aliens cerca. CBOT: sniff(); thump();',
  shooter: 'Auto combate. Overheat si disparas sin parar. Escudo: shield(). CBOT: aim(); fire();',
  phazer: 'Cañón pesado (más daño, menos calor). Requiere 2º research. shield()/fire().',
  builder: 'F repara. CBOT: build("converter"); destroy(); construye/demuele delante.',
  recycler: 'F: chatarra o mineral → titanio.',
  healer: 'F cura robots. Requiere investigación.',
  courier: 'Como Grabber, más rápido. E agarrar/soltar.',
  grabber: 'E agarrar/soltar. P = CBOT. radar("titaniumOre") = mineral en el suelo (no depósitos).',
  spaceship: 'Nave base. Da visión inicial.',
  converter: 'Deja mineral con E. Si está ocupado, entra en cola (máx 5) — no se pierde.',
  botFactory: 'E: deja Ti en inventario (máx 10). Clic fábrica → elige robot en FACTORY. No fabrica solo.',
  powerPlant: 'Produce celdas de energía a partir de titanio.',
  nuclearPlant: 'Uranio → celda nuclear. Suelta cerca → instala en el slot CELL.',
  powerStation: 'Batería (~5 recargas). Mejor sobre cruz verde (E). Paneles solares ayudan.',
  solarPanel: 'Acelera la carga de la Estación de recarga más cercana.',
  derrick: 'Ti: 10 s/ore · U: 30 s/ore. Pausa si la salida está ocupada.',
  defenseTower: 'Torreta: gira el cañón al enemigo más cercano visible y dispara.',
  researchCenter:
    'Cadena: Shooter → Phazer → orugas → alas → despegue. Cada Ti avanza un paso. Automatiza con radar("lab"); drop();',
  repairCenter: 'Repara robots cercanos automáticamente.',
  radarStation: 'Obligatoria para R y radar() en CBOT. También amplía visión.',
  storagePad: 'E: guardar titanio. Vacío+E: sacar. CBOT take().',
  storageCrate: 'Almacén con más capacidad. E sacar/guardar.',
  titaniumOre: 'Mineral. Al Convertidor o Recycler (F).',
  titanium: 'Lingote para construir/fabricar.',
  powerCell: 'Suelta cerca de un robot (o en sí mismo) → instala en el slot CELL. E vacío = extraer celda.',
  nuclearCell: 'Celda nuclear en el slot: recarga + consumo bajo ~90 s.',
  uraniumOre: 'Mineral avanzado / depósitos.',
  scrap: 'Chatarra de aliens. Recycler (F) → titanio.',
  oreMarker: 'Depósito marcado (Ti / U / E). Derrick en Ti/U · Estación en E.',
  lightningConductor: 'Pararrayos: protege edificios y robots del rayo en su radio.',
  exchangePost: '1 titanio → 1 celda de energía.',
  vault: 'Almacén seguro (capacidad 50). E guardar/sacar.',
  houston: 'Antena: suministros periódicos (Ti o celdas) desde la Tierra.',
  nest: 'Nido alienígena. Genera enemigos con el tiempo. Destrúyelo a disparos.',
  ant: 'Hormiga alienígena hostil.',
  spider: 'Araña alienígena hostil.',
  queen: 'Reina: mucha vida, spawnea hormigas. radar("queen").',
};

/**
 * Tooltip con retraso de 1s sobre entidades del mundo.
 */
export class Tooltip {
  constructor(hostEl) {
    this.host = hostEl;
    this.delayMs = 1000;
    this.timer = null;
    this.currentId = null;
    this.el = document.createElement('div');
    this.el.className = 'hud-tooltip hidden';
    this.el.innerHTML = `
      <div class="hud-tooltip-tag">SCAN // ID</div>
      <div class="hud-tooltip-title"></div>
      <div class="hud-tooltip-body"></div>
    `;
    hostEl.appendChild(this.el);
  }

  clear() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.currentId = null;
    this.el.classList.add('hidden');
  }

  /**
   * @param {number} screenX - offset relativo al host (#game-wrap)
   * @param {number} screenY
   * @param {number} wx - coordenada mundo
   * @param {number} wy
   */
  onMove(screenX, screenY, world, assets, wx, wy) {
    const hit = this.pickAtWorld(world, assets, wx, wy);
    const id = hit?.id || null;
    if (id === this.currentId) {
      if (!this.el.classList.contains('hidden')) this.#position(screenX, screenY);
      return;
    }
    if (this.timer) clearTimeout(this.timer);
    this.currentId = id;
    this.el.classList.add('hidden');
    if (!hit) return;

    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.currentId !== hit.id) return;
      this.el.querySelector('.hud-tooltip-title').textContent = hit.title;
      this.el.querySelector('.hud-tooltip-body').textContent = hit.body;
      this.el.querySelector('.hud-tooltip-tag').textContent = hit.tag;
      this.el.classList.remove('hidden');
      this.#position(screenX, screenY);
    }, this.delayMs);
  }

  #position(sx, sy) {
    const pad = 14;
    const rect = this.host.getBoundingClientRect();
    let x = sx + pad;
    let y = sy + pad;
    const tw = this.el.offsetWidth || 220;
    const th = this.el.offsetHeight || 80;
    if (x + tw > rect.width - 8) x = sx - tw - pad;
    if (y + th > rect.height - 8) y = sy - th - pad;
    this.el.style.left = `${Math.max(8, x)}px`;
    this.el.style.top = `${Math.max(8, y)}px`;
  }

  pickAtWorld(world, assets, wx, wy) {
    const rUnit = 28;
    const rItem = 22;
    const rBld = 36;

    let best = null;
    let bestD = Infinity;

    const consider = (id, d, title, body, tag) => {
      if (d < bestD) {
        bestD = d;
        best = { id, title, body, tag };
      }
    };

    for (const u of world.units) {
      if (u.hp <= 0) continue;
      if (u.id !== 'player' && !world.isWorldVisible(u.x, u.y)) continue;
      const d = dist(wx, wy, u.x, u.y);
      if (d > rUnit) continue;
      const entry = assets.getEntry('units', u.kind);
      const title = entry?.label || u.name || u.kind;
      const energy =
        u.kind === 'astronaut' ? '∞' : `${Math.round((u.energy ?? 1) * 100)}%`;
      consider(
        u.id,
        d,
        title,
        `${HELP[u.kind] || ''} HP ${Math.ceil(u.hp)}/${u.maxHp} · Energía ${energy}${u.carrying ? ` · Lleva ${u.carrying.kind}` : ''}`,
        `UNIT // ${u.kind.toUpperCase()}`
      );
    }

    for (const b of world.buildings) {
      if (!b.seen && !world.isWorldExplored(b.x, b.y)) continue;
      const d = dist(wx, wy, b.x, b.y);
      if (d > rBld) continue;
      const entry = assets.getEntry('buildings', b.kind);
      const title = entry?.label || b.kind;
      let extra = HELP[b.kind] || '';
      if (b.kind === 'storagePad' || b.kind === 'storageCrate' || b.kind === 'vault') {
        const cap = entry?.capacity ?? 20;
        extra += ` Guardado: ${b.stored || 0}/${cap}.`;
      }
      if (b.busy > 0) extra += ` Ocupado…`;
      consider(b.id, d, title, extra, `STRUCT // ${b.kind.toUpperCase()}`);
    }

    for (const item of world.items) {
      if (!world.isWorldVisible(item.x, item.y)) continue;
      const d = dist(wx, wy, item.x, item.y);
      if (d > rItem) continue;
      const entry = assets.getEntry('items', item.kind);
      consider(
        item.id,
        d,
        entry?.label || item.kind,
        HELP[item.kind] || 'Objeto transportable.',
        `CARGO // ${item.kind.toUpperCase()}`
      );
    }

    for (const m of world.markers || []) {
      if (!world.isWorldExplored(m.x, m.y)) continue;
      const d = dist(wx, wy, m.x, m.y);
      if (d > rItem) continue;
      const name =
        m.name ||
        (m.oreKind === 'uraniumOre' ? 'Uranio' : m.oreKind === 'energy' ? 'Energía' : 'Titanio');
      const amt =
        m.oreKind === 'energy'
          ? ' · ideal para Estación de recarga'
          : m.amount != null
            ? ` · ~${m.amount} restantes`
            : '';
      consider(
        m.id,
        d,
        `Depósito de ${name}`,
        `${HELP.oreMarker}${amt}`,
        `MARK // ${(m.label || 'ORE').toUpperCase()}`
      );
    }

    for (const nest of world.nests || []) {
      if (nest.hp <= 0) continue;
      if (!nest.seen && !world.isWorldExplored(nest.x, nest.y)) continue;
      const d = dist(wx, wy, nest.x, nest.y);
      if (d > rBld) continue;
      consider(
        nest.id,
        d,
        `Nido de ${nest.kind}`,
        `${HELP.nest} HP ${Math.ceil(nest.hp)}/${nest.maxHp} · máx ${nest.maxAlive} vivos.`,
        'THREAT // NEST'
      );
    }

    for (const a of world.aliens) {
      if (!world.isWorldVisible(a.x, a.y)) continue;
      const d = dist(wx, wy, a.x, a.y);
      if (d > rUnit) continue;
      const entry = assets.getEntry('aliens', a.kind);
      consider(
        a.id,
        d,
        entry?.label || a.kind,
        `${HELP[a.kind] || ''} HP ${Math.ceil(a.hp)}/${a.maxHp}`,
        `THREAT // ${a.kind.toUpperCase()}`
      );
    }

    return best;
  }
}
