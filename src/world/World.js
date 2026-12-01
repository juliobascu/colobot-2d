import { CONFIG, BOT_STATS, ALIEN_STATS, RESEARCH_ORDER } from '../config.js';
import { uid, dist, moveTowards, angleTo, angleDiff, turnToward } from '../utils.js';
import { CBOTRuntime } from '../scripting/CBOT.js';
import { parseAsciiMap, generatePlanetMap, ORE_META } from './mapgen.js';
import { findPath, followPath } from './pathfinding.js';

const ORE_BANDS = {
  near: { minR: 5, maxR: 14 },
  mid: { minR: 14, maxR: 32 },
  far: { minR: 28, maxR: 55 },
};

function posFromLevel(entry, tileSize) {
  if (entry.tx != null && entry.ty != null) {
    return {
      x: entry.tx * tileSize + tileSize / 2,
      y: entry.ty * tileSize + tileSize / 2,
    };
  }
  return { x: entry.x ?? tileSize, y: entry.y ?? tileSize };
}

function shuffleInPlace(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export class World {
  constructor(assets, logFn) {
    this.assets = assets;
    this.log = logFn;
    this.sfx = null;
    this.tileSize = assets.manifest?.meta?.tileSize || CONFIG.tileSize;
    this.w = 0;
    this.h = 0;
    this.tiles = [];
    this.explored = [];
    this.visible = [];
    this.items = [];
    this.buildings = [];
    this.units = [];
    this.aliens = [];
    this.projectiles = [];
    this.particles = [];
    this.radarPings = [];
    this.oreSpots = [];
    this.markers = [];
    this.nests = [];
    this.player = null;
    this.selectedId = null;
    this.selectedBuildingId = null;
    this.buildMode = null;
    this.objective = null;
    this.won = false;
    this.lost = false;
    this.winAt = 0;
    this.time = 0;
    this.researched = new Set(['grabber', 'sniffer', 'builder', 'recycler', 'courier']);
    this.tutorialUnlocks = null; // Set | null = todo desbloqueado
    this.tutorial = null;
    this.stockpile = { titanium: 0 };
    /** Mensajes CBOT: canal → cola { from, text, time, id } */
    this.cbotBus = new Map();
    this.storm = null;
  }

  loadLevel(level) {
    const ts = this.tileSize;
    if (level.generateMap) {
      this.tiles = generatePlanetMap({
        seed: (Date.now() ^ (level.id?.length || 1) * 9973) & 0xfffffff,
        ...level.generateMap,
      });
    } else if (level.asciiMap) {
      this.tiles = parseAsciiMap(level.asciiMap);
    } else {
      this.tiles = level.tiles.map((row) => row.slice());
    }
    const rows = this.tiles.length;
    const cols = this.tiles[0].length;
    this.w = cols * ts;
    this.h = rows * ts;
    this.explored = Array.from({ length: rows }, () => Array(cols).fill(false));
    this.visible = Array.from({ length: rows }, () => Array(cols).fill(false));

    this.projectiles = [];
    this.particles = [];
    this.radarPings = [];
    this.markers = [];
    this.units = [];
    this.items = [];
    this.buildings = [];
    this.aliens = [];
    this.oreSpots = [];
    this.nests = [];
    this.cbotBus = new Map();
    this._queenKilled = false;
    this._queenEver = false;
    this.storm = {
      active: false,
      nextIn: level.stormFirstDelay ?? CONFIG.stormFirstDelay ?? 100,
      left: 0,
      strikeCd: 0,
      strikes: 0,
      survived: 0,
      enabled: level.storms !== false,
    };
    this.won = false;
    this.lost = false;
    this.winAt = 0;
    this.time = 0;
    this.objective = level.objective || null;
    this.buildMode = null;
    this.stockpile = { titanium: level.stockpile?.titanium ?? 0 };
    this.tutorial = null;
    this.missionGuide = null;

    const randomize = level.randomizeSpawns !== false;
    const minDist = 0.7 * ts;
    const occupied = [];

    let playerPos = posFromLevel(level.player, ts);
    playerPos = this.snapToWalkable(playerPos.x, playerPos.y, occupied, minDist);
    occupied.push(playerPos);

    this.player = {
      id: 'player',
      kind: 'astronaut',
      name: 'Astronauta',
      x: playerPos.x,
      y: playerPos.y,
      facing: 0,
      speed: CONFIG.playerSpeed,
      hp: CONFIG.astronautMaxHp,
      maxHp: CONFIG.astronautMaxHp,
      carrying: null,
      controllable: true,
      energy: 1,
    };
    this.units.push(this.player);

    for (const b of level.buildings || []) {
      let p = posFromLevel(b, ts);
      if (b.kind === 'spaceship') {
        p = this.snapToWalkable(p.x, p.y, occupied, minDist);
      } else if (randomize) {
        const preferredOk =
          this.isWalkable(p.x, p.y) &&
          occupied.every((o) => dist(p.x, p.y, o.x, o.y) >= minDist);
        if (preferredOk) {
          p = this.snapToWalkable(p.x, p.y, occupied, minDist);
        } else {
          p = this.randomWalkableNear(playerPos.x, playerPos.y, {
            minR: 2,
            maxR: 8,
            occupied,
            minDist,
          });
        }
      } else {
        p = this.snapToWalkable(p.x, p.y, occupied, minDist);
      }
      occupied.push(p);
      this.buildings.push(this.#makeBuilding(b.kind, p.x, p.y, b));
    }

    for (const b of level.bots || []) {
      let bp = posFromLevel(b, ts);
      if (randomize) {
        bp = this.randomWalkableNear(playerPos.x, playerPos.y, {
          minR: 1,
          maxR: 5,
          occupied,
          minDist,
        });
      } else {
        bp = this.snapToWalkable(bp.x, bp.y, occupied, minDist);
      }
      occupied.push(bp);
      this.spawnBot(b.kind || 'grabber', bp.x, bp.y, b.name);
    }

    for (const i of level.items || []) {
      let p = posFromLevel(i, ts);
      const ship = this.buildings.find((b) => b.kind === 'spaceship');
      const nearShip = i.nearShip || i.starter;
      if (nearShip && ship) {
        // Kit de arranque: siempre al lado de la nave
        p = this.randomWalkableNear(ship.x, ship.y, {
          minR: 1,
          maxR: 3,
          occupied,
          minDist,
        });
      } else if (randomize) {
        p = this.randomWalkableNear(playerPos.x, playerPos.y, {
          minR: 2,
          maxR: 10,
          occupied,
          minDist,
        });
      } else {
        p = this.snapToWalkable(p.x, p.y, occupied, minDist);
      }
      occupied.push(p);
      this.items.push({ ...i, ...p, id: uid('item') });
    }

    // Garantía: al menos 1 lingote de titanio junto a la nave para el Convertidor
    {
      const ship = this.buildings.find((b) => b.kind === 'spaceship');
      if (ship) {
        const near = 3.5 * ts;
        const hasTi = this.items.some(
          (it) => it.kind === 'titanium' && dist(it.x, it.y, ship.x, ship.y) <= near
        );
        if (!hasTi) {
          const p = this.randomWalkableNear(ship.x, ship.y, {
            minR: 1,
            maxR: 3,
            occupied,
            minDist,
          });
          occupied.push(p);
          this.items.push({ id: uid('item'), kind: 'titanium', x: p.x, y: p.y });
        }
      }
    }

    for (const s of level.oreSpots || []) {
      let p = posFromLevel(s, ts);
      if (randomize || s.band) {
        const band = ORE_BANDS[s.band] || ORE_BANDS.mid;
        p = this.randomWalkableNear(playerPos.x, playerPos.y, {
          minR: band.minR,
          maxR: Math.min(band.maxR, Math.max(this.tiles.length, this.tiles[0].length) - 4),
          occupied,
          minDist: ts * 1.4,
        });
      } else {
        p = this.snapToWalkable(p.x, p.y, occupied, minDist);
      }
      occupied.push(p);
      this.oreSpots.push({
        id: uid('spot'),
        kind: s.kind || 'titaniumOre',
        x: p.x,
        y: p.y,
        amount: s.amount ?? 8,
        marked: false,
      });
    }

    // Aliens sueltos SIEMPRE lejos del inicio
    const alienMinAway = Math.max(18 * ts, (level.alienMinAwayTiles ?? 18) * ts);
    for (const a of level.aliens || []) {
      let p = posFromLevel(a, ts);
      const tooClose = dist(p.x, p.y, playerPos.x, playerPos.y) < alienMinAway;
      if (randomize || tooClose || !this.isWalkable(p.x, p.y)) {
        p = this.randomWalkableInMap({
          occupied,
          minDist: ts,
          awayFrom: playerPos,
          minAway: alienMinAway,
        });
      } else {
        p = this.snapToWalkable(p.x, p.y, occupied, minDist);
        if (dist(p.x, p.y, playerPos.x, playerPos.y) < alienMinAway) {
          p = this.randomWalkableInMap({
            occupied,
            minDist: ts,
            awayFrom: playerPos,
            minAway: alienMinAway,
          });
        }
      }
      occupied.push(p);
      this.#pushAlien(a.kind || 'ant', p.x, p.y, { hp: a.hp });
    }

    // Nidos: lejos, generan aliens con el tiempo
    for (const n of level.nests || []) {
      const band = ORE_BANDS[n.band] || ORE_BANDS.far;
      let p = posFromLevel(n, ts);
      if (n.tx == null || randomize || dist(p.x, p.y, playerPos.x, playerPos.y) < alienMinAway) {
        p = this.randomWalkableNear(playerPos.x, playerPos.y, {
          minR: Math.max(band.minR, Math.ceil(alienMinAway / ts)),
          maxR: Math.min(band.maxR, Math.max(this.tiles.length, this.tiles[0].length) - 5),
          occupied,
          minDist: ts * 2,
        });
        // Si el anillo no dio, forzar lejos en el mapa
        if (dist(p.x, p.y, playerPos.x, playerPos.y) < alienMinAway) {
          p = this.randomWalkableInMap({
            occupied,
            minDist: ts * 2,
            awayFrom: playerPos,
            minAway: alienMinAway,
          });
        }
      } else {
        p = this.snapToWalkable(p.x, p.y, occupied, minDist);
      }
      occupied.push(p);
      const nest = {
        id: uid('nest'),
        kind: n.kind || 'ant',
        x: p.x,
        y: p.y,
        hp: n.hp ?? CONFIG.nestMaxHp ?? 120,
        maxHp: n.hp ?? CONFIG.nestMaxHp ?? 120,
        spawnEvery: n.spawnEvery ?? CONFIG.nestSpawnEvery ?? 45,
        cooldown: (n.spawnEvery ?? 45) * 0.35,
        maxAlive: n.maxAlive ?? 6,
        seen: false,
      };
      this.nests.push(nest);
      const initial = n.initial ?? 1;
      for (let i = 0; i < initial; i++) {
        const ap = this.randomWalkableNear(nest.x, nest.y, {
          minR: 1,
          maxR: 3,
          occupied,
          minDist: ts * 0.6,
        });
        occupied.push(ap);
        this.#pushAlien(nest.kind, ap.x, ap.y, { nestId: nest.id });
      }
    }

    this.selectedId = this.player.id;
    this.selectedBuildingId = null;
    this.tutorialUnlocks = level.tutorial ? new Set() : null;
    this.#refreshVision();
    this.log(level.briefing || 'Misión iniciada.');
  }

  #makeBuilding(kind, x, y, extra = {}) {
    const batMax = CONFIG.stationBatteryMax ?? 5;
    const invMax = CONFIG.factoryInventoryMax ?? 10;
    const b = {
      id: uid('bld'),
      kind,
      x,
      y,
      hp: extra.hp ?? 200,
      maxHp: extra.maxHp ?? 200,
      busy: 0,
      cooldown: kind === 'derrick' ? CONFIG.derrickTime ?? 10 : 0,
      seen: extra.seen ?? false,
      stored: extra.stored ?? 0,
      queue: null,
      inputQueue: 0,
      inventory: extra.inventory ?? 0,
      inventoryMax: invMax,
      battery: kind === 'powerStation' ? batMax : 0,
      batteryMax: kind === 'powerStation' ? batMax : 0,
      facing: kind === 'defenseTower' ? -Math.PI / 2 : 0,
      spotId: extra.spotId ?? null,
      floatMsg: null,
      extractProgress: 0,
      blocked: false,
    };
    return b;
  }

  #buildingFloat(b, text, life = 2.2) {
    b.floatMsg = { text, life };
  }

  get selectedBuilding() {
    return this.buildings.find((b) => b.id === this.selectedBuildingId) || null;
  }

  #pushAlien(kind, x, y, extra = {}) {
    const stats = ALIEN_STATS[kind] || ALIEN_STATS.ant;
    const hp = extra.hp ?? stats.hp ?? CONFIG.alienMaxHp;
    const alien = {
      kind,
      x,
      y,
      id: uid('alien'),
      hp,
      maxHp: hp,
      facing: 0,
      attackCd: 0,
      spawnCd: stats.spawnEvery || 0,
      nestId: extra.nestId || null,
      speed: stats.speed ?? CONFIG.alienSpeed,
      damage: stats.damage ?? 8,
      attackInterval: stats.attackCd ?? 1.1,
    };
    this.aliens.push(alien);
    if (kind === 'queen') this._queenEver = true;
    return alien;
  }

  spawnBot(kind, x, y, name) {
    const p = this.snapToWalkable(x, y);
    x = p.x;
    y = p.y;
    const stats = BOT_STATS[kind] || BOT_STATS.grabber;
    const propulsion = this.#bestPropulsion();
    const mul = CONFIG.propulsionMul?.[propulsion] ?? 1;
    const bot = {
      id: uid('bot'),
      kind,
      name: name || `${stats.label || kind}-${this.units.length}`,
      x,
      y,
      facing: 0,
      baseSpeed: stats.speed ?? CONFIG.botSpeed,
      speed: (stats.speed ?? CONFIG.botSpeed) * mul,
      propulsion,
      hp: stats.hp ?? CONFIG.botMaxHp,
      maxHp: stats.hp ?? CONFIG.botMaxHp,
      carrying: null,
      controllable: true,
      energy: 1,
      /** Celda instalada (Colobot: slot de batería) */
      cellSlot: { kind: 'powerCell' },
      path: [],
      shootCd: 0,
      heat: 0,
      overheatLock: 0,
      cbot: null,
      speech: null,
      shieldOn: false,
      nuclearLeft: 0,
      energyDrainMul: 1,
    };
    bot.cbot = new CBOTRuntime(bot, this, this.log);
    this.units.push(bot);
    this.log(`Nuevo robot: ${bot.name}${propulsion !== 'wheels' ? ` [${propulsion}]` : ''}`);
    this.missionGuide?.notify('bot_spawned', { kind });
    this.tutorial?.notify('bot_spawned', { kind });
    return bot;
  }

  #bestPropulsion() {
    if (this.researched.has('winged')) return 'winged';
    if (this.researched.has('tracks')) return 'tracks';
    if (this.researched.has('legged')) return 'legged';
    return 'wheels';
  }

  #applyPropulsionToFleet(kind) {
    const mul = CONFIG.propulsionMul?.[kind] ?? 1;
    for (const u of this.units) {
      if (u.kind === 'astronaut' || u.hp <= 0) continue;
      u.propulsion = kind;
      const base = u.baseSpeed ?? BOT_STATS[u.kind]?.speed ?? CONFIG.botSpeed;
      u.baseSpeed = base;
      u.speed = base * mul;
    }
  }

  /** Siguiente investigación pendiente del Laboratorio */
  nextResearch() {
    const order = RESEARCH_ORDER || ['shooter', 'phazer', 'tracks', 'winged', 'takeoff'];
    for (const key of order) {
      if (key === 'shooter') {
        if (!this.researched.has('shooter')) return 'shooter';
        continue;
      }
      if (!this.researched.has(key)) return key;
    }
    return null;
  }

  /** Instala la celda que lleva el bot en su propio slot */
  tryInstallSelf(unit) {
    if (unit.kind === 'astronaut') {
      this.log('El astronauta no tiene slot de celda.');
      return false;
    }
    if (!unit.carrying || (unit.carrying.kind !== 'powerCell' && unit.carrying.kind !== 'nuclearCell')) {
      this.log(`${unit.name}: agarra una celda y usa install().`);
      return false;
    }
    const kind = unit.carrying.kind;
    unit.carrying = null;
    return this.installCell(unit, kind);
  }

  /** Expulsa la celda del slot a las manos (carrying) */
  tryEjectCell(unit) {
    if (unit.kind === 'astronaut') return false;
    if (unit.carrying) {
      this.log(`${unit.name}: suelta lo que llevas antes de eject().`);
      return false;
    }
    if (!unit.cellSlot) {
      this.log(`${unit.name}: slot vacío.`);
      return false;
    }
    unit.carrying = { kind: unit.cellSlot.kind };
    unit.cellSlot = null;
    unit.energy = 0;
    unit.nuclearLeft = 0;
    unit.energyDrainMul = 1;
    unit.shieldOn = false;
    this.log(`${unit.name}: celda expulsada a la mano.`);
    return true;
  }

  /** CBOT produce("grabber") — fabrica si hay inventario en la fábrica cercana */
  tryProduce(unit, botKind) {
    const kind = String(botKind || 'grabber');
    if (!BOT_STATS[kind]) {
      this.log(`produce(): tipo desconocido "${kind}".`);
      return false;
    }
    if (!this.researched.has(kind) && (kind === 'shooter' || kind === 'healer' || kind === 'phazer')) {
      this.log(`produce(): investiga ${kind} en el Laboratorio primero.`);
      return false;
    }
    if (!this.researched.has(kind) && !['grabber', 'courier', 'sniffer', 'builder', 'recycler'].includes(kind)) {
      this.log(`produce(): ${kind} no desbloqueado.`);
      return false;
    }
    let factory = null;
    let bestD = 120;
    for (const b of this.buildings) {
      if (b.kind !== 'botFactory' || (b.hp ?? 1) <= 0) continue;
      const d = dist(unit.x, unit.y, b.x, b.y);
      if (d < bestD) {
        bestD = d;
        factory = b;
      }
    }
    if (!factory) {
      this.log(`${unit.name}: acércate a la Fábrica para produce().`);
      return false;
    }
    if (factory.busy > 0 || factory.queue) {
      this.log('Fábrica ocupada.');
      return false;
    }
    if ((factory.inventory || 0) < 1) {
      this.log('Fábrica sin Ti en inventario — deja titanio con drop().');
      return false;
    }
    factory.inventory -= 1;
    factory.busy = CONFIG.factoryTime ?? 4;
    factory.queue = kind;
    this.#buildingFloat(factory, `→ ${kind}`);
    this.log(`${unit.name}: produce(${kind}) en cola.`);
    this.sfx?.('ui');
    return true;
  }

  /** CBOT takeoff() — despegue si research takeoff + Ti suficiente + cerca de la nave */
  tryTakeoff(unit) {
    if (!this.researched.has('takeoff')) {
      this.log('takeoff(): investiga despegue en el Laboratorio (último research).');
      return false;
    }
    const need = CONFIG.takeoffMinTitanium ?? 8;
    if ((this.stockpile?.titanium || 0) < need) {
      this.log(`takeoff(): necesitas ≥${need} Ti en almacén (tienes ${this.stockpile?.titanium || 0}).`);
      return false;
    }
    const ship = this.buildings.find((b) => b.kind === 'spaceship');
    if (!ship) {
      this.log('takeoff(): no hay nave.');
      return false;
    }
    if (dist(unit.x, unit.y, ship.x, ship.y) > 100) {
      this.log(`${unit.name}: acércate a la nave (radar("spaceship")).`);
      return false;
    }
    this.won = true;
    this.winAt = this.time;
    this.log('🚀 DESPEGUE — ¡misión cumplida! La colonia puede seguir explorando.');
    unit.speech = { text: 'TAKEOFF', life: 4 };
    this.spawnBurst(ship.x, ship.y, '#90caf9');
    this.sfx?.('convert');
    this.missionGuide?.notify('takeoff');
    return true;
  }

  get selected() {
    return this.units.find((u) => u.id === this.selectedId) || this.player;
  }

  selectNext() {
    const controllable = this.units.filter((u) => u.controllable && u.hp > 0);
    if (!controllable.length) return;
    const idx = controllable.findIndex((u) => u.id === this.selectedId);
    const next = controllable[(idx + 1) % controllable.length];
    this.selectedId = next.id;
    this.log(`Seleccionado: ${next.name}`);
  }

  selectAt(wx, wy) {
    let best = null;
    let bestD = 40;
    for (const u of this.units) {
      if (u.hp <= 0 || !this.isWorldVisible(u.x, u.y)) continue;
      const d = dist(wx, wy, u.x, u.y);
      if (d < bestD) {
        bestD = d;
        best = u;
      }
    }
    if (best) {
      this.selectedId = best.id;
      this.selectedBuildingId = null;
      this.log(`Seleccionado: ${best.name}`);
      return { type: 'unit', entity: best };
    }

    let bestB = null;
    let bestBD = 48;
    for (const b of this.buildings) {
      if (!b.seen && !this.isWorldExplored(b.x, b.y)) continue;
      const d = dist(wx, wy, b.x, b.y);
      if (d < bestBD) {
        bestBD = d;
        bestB = b;
      }
    }
    if (bestB) {
      this.selectedBuildingId = bestB.id;
      const entry = this.assets.getEntry('buildings', bestB.kind);
      const name = entry?.label || bestB.kind;
      if (bestB.kind === 'botFactory') {
        this.log(
          `Fábrica seleccionada — inventario ${bestB.inventory || 0}/${bestB.inventoryMax || 10} Ti. Elige robot en FACTORY.`
        );
      } else if (bestB.kind === 'powerStation') {
        this.log(
          `Estación — batería ${(bestB.battery || 0).toFixed(1)}/${bestB.batteryMax || 5}. Paneles solares la recargan.`
        );
      } else if (bestB.kind === 'converter') {
        this.log(
          `Convertidor — cola ${bestB.inputQueue || 0}/${CONFIG.converterQueueMax || 5}${bestB.busy > 0 ? ' · trabajando' : ''}.`
        );
      } else {
        this.log(`Seleccionado: ${name}`);
      }
      return { type: 'building', entity: bestB };
    }
    this.selectedBuildingId = null;
    return null;
  }

  tileAt(x, y) {
    const tx = Math.floor(x / this.tileSize);
    const ty = Math.floor(y / this.tileSize);
    if (ty < 0 || tx < 0 || ty >= this.tiles.length || tx >= this.tiles[0].length) return 'rock';
    return this.tiles[ty][tx];
  }

  tileCoords(x, y) {
    return {
      tx: Math.floor(x / this.tileSize),
      ty: Math.floor(y / this.tileSize),
    };
  }

  inBounds(tx, ty) {
    return ty >= 0 && tx >= 0 && ty < this.tiles.length && tx < this.tiles[0].length;
  }

  isExplored(tx, ty) {
    return this.inBounds(tx, ty) && this.explored[ty][tx];
  }

  isVisible(tx, ty) {
    return this.inBounds(tx, ty) && this.visible[ty][tx];
  }

  isWorldVisible(x, y) {
    const { tx, ty } = this.tileCoords(x, y);
    return this.isVisible(tx, ty);
  }

  isWorldExplored(x, y) {
    const { tx, ty } = this.tileCoords(x, y);
    return this.isExplored(tx, ty);
  }

  isWalkable(x, y) {
    const t = this.tileAt(x, y);
    return t !== 'rock' && t !== 'water';
  }

  #walkableCells({ tx0, ty0, tx1, ty1 } = {}) {
    const rows = this.tiles.length;
    const cols = this.tiles[0].length;
    const x0 = tx0 ?? 0;
    const y0 = ty0 ?? 0;
    const x1 = tx1 ?? cols - 1;
    const y1 = ty1 ?? rows - 1;
    const ts = this.tileSize;
    const cells = [];
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (!this.inBounds(tx, ty)) continue;
        const t = this.tiles[ty][tx];
        if (t === 'rock' || t === 'water') continue;
        cells.push({
          tx,
          ty,
          x: tx * ts + ts / 2,
          y: ty * ts + ts / 2,
        });
      }
    }
    return cells;
  }

  snapToWalkable(x, y, occupied = [], minDist = 8) {
    const ts = this.tileSize;
    const free = (cx, cy) =>
      this.isWalkable(cx, cy) &&
      occupied.every((o) => dist(cx, cy, o.x, o.y) >= minDist);

    const { tx, ty } = this.tileCoords(x, y);
    if (this.inBounds(tx, ty)) {
      const cx = tx * ts + ts / 2;
      const cy = ty * ts + ts / 2;
      if (free(cx, cy)) return { x: cx, y: cy };
    }

    const maxR = Math.max(this.tiles.length, this.tiles[0]?.length || 0);
    for (let r = 1; r <= maxR; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const ntx = tx + dx;
          const nty = ty + dy;
          if (!this.inBounds(ntx, nty)) continue;
          const cx = ntx * ts + ts / 2;
          const cy = nty * ts + ts / 2;
          if (free(cx, cy)) return { x: cx, y: cy };
        }
      }
    }

    const cells = this.#walkableCells({});
    for (const c of cells) {
      if (free(c.x, c.y)) return { x: c.x, y: c.y };
    }
    return { x, y };
  }

  randomWalkableNear(cx, cy, { minR = 1, maxR = 6, occupied = [], minDist = 8 } = {}) {
    const ts = this.tileSize;
    const ctx = Math.floor(cx / ts);
    const cty = Math.floor(cy / ts);
    const cells = this.#walkableCells({
      tx0: ctx - maxR,
      ty0: cty - maxR,
      tx1: ctx + maxR,
      ty1: cty + maxR,
    }).filter((c) => {
      const d = Math.hypot(c.tx - ctx, c.ty - cty);
      return (
        d >= minR &&
        d <= maxR &&
        occupied.every((o) => dist(c.x, c.y, o.x, o.y) >= minDist)
      );
    });
    shuffleInPlace(cells);
    if (cells.length) return { x: cells[0].x, y: cells[0].y };
    return this.snapToWalkable(cx, cy, occupied, minDist);
  }

  randomWalkableInMap({ occupied = [], minDist = 8, awayFrom = null, minAway = 0 } = {}) {
    const cells = this.#walkableCells({});
    shuffleInPlace(cells);
    for (const c of cells) {
      if (occupied.some((o) => dist(c.x, c.y, o.x, o.y) < minDist)) continue;
      if (awayFrom && dist(c.x, c.y, awayFrom.x, awayFrom.y) < minAway) continue;
      return { x: c.x, y: c.y };
    }
    return this.snapToWalkable(
      awayFrom?.x ?? this.w / 2,
      awayFrom?.y ?? this.h / 2,
      occupied,
      minDist
    );
  }

  findDropPoint(nearX, nearY, preferredDx = 48, preferredDy = 0) {
    return this.snapToWalkable(nearX + preferredDx, nearY + preferredDy, [], 0);
  }

  /** ¿Hay espacio libre para soltar un ítem? (evita apilar ores y lag) */
  isDropClear(x, y, minDist = 28) {
    if (!this.isWalkable(x, y)) return false;
    for (const item of this.items) {
      if (dist(item.x, item.y, x, y) < minDist) return false;
    }
    for (const b of this.buildings) {
      if (dist(b.x, b.y, x, y) < 36) return false;
    }
    for (const u of this.units) {
      if (u.hp <= 0) continue;
      if (dist(u.x, u.y, x, y) < 22) return false;
    }
    return true;
  }

  /** Punto de salida del derrick: preferido o alternativas; null si todo ocupado */
  findDerrickOutput(b) {
    const offsets = [
      [40, 16],
      [48, 0],
      [36, -24],
      [0, 44],
      [-40, 16],
      [28, 36],
    ];
    for (const [dx, dy] of offsets) {
      const p = this.findDropPoint(b.x, b.y, dx, dy);
      if (this.isDropClear(p.x, p.y, 30)) return p;
    }
    return null;
  }

  revealCircle(cx, cy, radiusTiles) {
    const { tx: ctx, ty: cty } = this.tileCoords(cx, cy);
    const r2 = radiusTiles * radiusTiles;
    for (let ty = cty - radiusTiles; ty <= cty + radiusTiles; ty++) {
      for (let tx = ctx - radiusTiles; tx <= ctx + radiusTiles; tx++) {
        if (!this.inBounds(tx, ty)) continue;
        const dx = tx - ctx;
        const dy = ty - cty;
        if (dx * dx + dy * dy <= r2) {
          this.explored[ty][tx] = true;
          this.visible[ty][tx] = true;
        }
      }
    }
  }

  #refreshVision() {
    const rows = this.tiles.length;
    const cols = this.tiles[0].length;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) this.visible[y][x] = false;
    }

    for (const u of this.units) {
      if (u.hp <= 0) continue;
      const r = u.kind === 'astronaut' ? CONFIG.visionTiles : CONFIG.botVisionTiles;
      this.revealCircle(u.x, u.y, r);
    }

    for (const b of this.buildings) {
      if (b.hp <= 0) continue;
      if (b.kind === 'radarStation') {
        this.revealCircle(b.x, b.y, CONFIG.radarVisionTiles);
      } else if (b.kind === 'spaceship') {
        this.revealCircle(b.x, b.y, CONFIG.spaceshipVisionTiles);
      } else {
        this.revealCircle(b.x, b.y, 2);
      }
      if (this.isWorldVisible(b.x, b.y) || this.isWorldExplored(b.x, b.y)) {
        b.seen = true;
      }
    }
  }

  moveUnit(unit, tx, ty, dt) {
    const seekingCharge = unit.cbot?.state?.type === 'recharging';
    if (
      unit.kind !== 'astronaut' &&
      (unit.energy ?? 1) < CONFIG.energyMinToMove &&
      !seekingCharge
    ) {
      return { arrived: false, noEnergy: true };
    }
    // Emergencia a estación: más lento pero puede llegar
    const spd = seekingCharge && (unit.energy ?? 0) < CONFIG.energyMinToMove
      ? unit.speed * 0.55
      : unit.speed;
    const next = moveTowards(unit.x, unit.y, tx, ty, spd, dt);
    if (this.isWalkable(next.x, next.y)) {
      unit.facing = angleTo(unit.x, unit.y, next.x, next.y);
      unit.x = next.x;
      unit.y = next.y;
      if (!seekingCharge || (unit.energy ?? 0) > 0.01) {
        this.#drainEnergy(unit, dt, seekingCharge ? 0.35 : CONFIG.energyMoveFactor);
      }
      return { arrived: next.arrived };
    }
    if (this.isWalkable(next.x, unit.y)) {
      unit.x = next.x;
      unit.facing = angleTo(unit.x, unit.y, tx, ty);
      if (!seekingCharge || (unit.energy ?? 0) > 0.01) {
        this.#drainEnergy(unit, dt, seekingCharge ? 0.35 : CONFIG.energyMoveFactor);
      }
    } else if (this.isWalkable(unit.x, next.y)) {
      unit.y = next.y;
      unit.facing = angleTo(unit.x, unit.y, tx, ty);
      if (!seekingCharge || (unit.energy ?? 0) > 0.01) {
        this.#drainEnergy(unit, dt, seekingCharge ? 0.35 : CONFIG.energyMoveFactor);
      }
    }
    return { arrived: dist(unit.x, unit.y, tx, ty) < 6 };
  }

  gotoWithPath(unit, x, y) {
    const path = findPath(this, unit.x, unit.y, x, y);
    unit.path = path.length ? path : [{ x, y }];
    return unit.path.length > 0;
  }

  #drainEnergy(unit, dt, factor = 1) {
    if (unit.kind === 'astronaut') return;
    if (unit.kind === 'astronaut') return;
    if (!unit.cellSlot) {
      unit.energy = 0;
      return;
    }
    const mul = unit.energyDrainMul ?? 1;
    unit.energy = Math.max(
      0,
      (unit.energy ?? 1) - CONFIG.energyDrainPerSecond * factor * mul * dt
    );
  }

  rechargeUnit(unit) {
    if (unit.kind === 'astronaut') return;
    if (!unit.cellSlot) {
      this.log(`${unit.name}: sin celda en el slot — instala una (suelta powerCell/nuclearCell cerca).`);
      return;
    }
    unit.energy = 1;
    this.log(`${unit.name}: celda recargada.`);
    this.spawnBurst(unit.x, unit.y, '#ffee58');
    this.tutorial?.notify('recharge');
  }

  /** Instala celda en el slot; la anterior cae al suelo */
  installCell(bot, kind) {
    if (!bot || bot.kind === 'astronaut') return false;
    if (kind !== 'powerCell' && kind !== 'nuclearCell') return false;
    if (bot.cellSlot) {
      const out = this.findDropPoint(bot.x, bot.y, 36, 0);
      this.items.push({
        id: uid('item'),
        kind: bot.cellSlot.kind,
        x: out.x,
        y: out.y,
      });
      this.log(`${bot.name}: celda anterior expulsada (${bot.cellSlot.kind}).`);
    }
    bot.cellSlot = { kind };
    bot.energy = 1;
    if (kind === 'nuclearCell') {
      bot.nuclearLeft = CONFIG.nuclearBoostTime ?? 90;
      bot.energyDrainMul = CONFIG.nuclearDrainMul ?? 0.35;
      this.log(`${bot.name}: celda nuclear en slot (consumo bajo ~${Math.round(bot.nuclearLeft)}s).`);
      bot.speech = { text: 'Nuclear', life: 2 };
    } else {
      bot.nuclearLeft = 0;
      bot.energyDrainMul = 1;
      this.log(`${bot.name}: celda de energía instalada.`);
      bot.speech = { text: 'Celda OK', life: 2 };
    }
    this.spawnBurst(bot.x, bot.y, kind === 'nuclearCell' ? '#c6ff00' : '#ffee58');
    this.sfx?.('charge');
    return true;
  }

  /** Quitar celda del robot cercano (manos vacías) */
  tryTakeCell(unit) {
    if (unit.carrying) return false;
    let best = null;
    let bestD = CONFIG.grabRange + 16;
    for (const u of this.units) {
      if (u.id === unit.id || u.kind === 'astronaut' || u.hp <= 0) continue;
      if (!u.cellSlot) continue;
      const d = dist(unit.x, unit.y, u.x, u.y);
      if (d < bestD) {
        bestD = d;
        best = u;
      }
    }
    if (!best) return false;
    unit.carrying = { kind: best.cellSlot.kind };
    best.cellSlot = null;
    best.energy = 0;
    best.nuclearLeft = 0;
    best.energyDrainMul = 1;
    best.shieldOn = false;
    this.log(`${unit.name}: extrajo celda de ${best.name} (slot vacío).`);
    this.spawnBurst(best.x, best.y, '#ff8a80');
    this.sfx?.('grab');
    return true;
  }

  tryGrab(unit, { pierceFog = false } = {}) {
    if (unit.carrying) {
      this.log(`${unit.name} ya lleva algo.`);
      return false;
    }
    let best = null;
    let bestD = CONFIG.grabRange + (pierceFog ? 24 : 0);
    for (const item of this.items) {
      if (!pierceFog && !this.isWorldVisible(item.x, item.y)) continue;
      const d = dist(unit.x, unit.y, item.x, item.y);
      if (d < bestD) {
        bestD = d;
        best = item;
      }
    }
    if (best) {
      unit.carrying = { kind: best.kind };
      this.items = this.items.filter((i) => i.id !== best.id);
      this.log(`${unit.name} recogió ${best.kind}.`);
      this.spawnBurst(unit.x, unit.y, '#ffd43b');
      this.sfx?.('grab');
      return true;
    }
    // Extraer celda de un robot cercano
    if (this.tryTakeCell(unit)) return true;
    // Sin objeto en suelo: intentar sacar del almacén
    return this.tryTakeFromStorage(unit);
  }

  /** Sacar 1 titanio del stockpile (zona/caja cercana) */
  tryTakeFromStorage(unit) {
    if (unit.carrying) {
      this.log(`${unit.name} ya lleva algo.`);
      return false;
    }
    if ((this.stockpile?.titanium || 0) <= 0) {
      this.log(`${unit.name}: almacén vacío.`);
      return false;
    }
    let pad = null;
    let bestD = CONFIG.grabRange + 40;
    for (const b of this.buildings) {
      if (b.kind !== 'storagePad' && b.kind !== 'storageCrate' && b.kind !== 'vault') continue;
      if ((b.stored || 0) <= 0) continue;
      const d = dist(unit.x, unit.y, b.x, b.y);
      if (d < bestD) {
        bestD = d;
        pad = b;
      }
    }
    if (!pad) {
      this.log(`${unit.name}: acércate al almacén/bóveda y pulsa E (o take() en CBOT).`);
      return false;
    }
    pad.stored = Math.max(0, (pad.stored || 0) - 1);
    this.stockpile.titanium = Math.max(0, this.stockpile.titanium - 1);
    unit.carrying = { kind: 'titanium' };
    this.log(`${unit.name}: sacó titanio del almacén (${this.stockpile.titanium} restantes).`);
    this.spawnBurst(pad.x, pad.y, '#eceff1');
    this.tutorial?.notify('took_storage');
    return true;
  }

  tryDrop(unit) {
    if (!unit.carrying) {
      this.log(`${unit.name}: no lleva nada.`);
      return false;
    }

    // Instalar celda en slot: robot cercano, o en sí mismo
    if (unit.carrying.kind === 'powerCell' || unit.carrying.kind === 'nuclearCell') {
      let target = null;
      let td = 56;
      for (const u of this.units) {
        if (u.kind === 'astronaut' || u.hp <= 0 || u.id === unit.id) continue;
        const d = dist(unit.x, unit.y, u.x, u.y);
        if (d < td) {
          td = d;
          target = u;
        }
      }
      if (!target && unit.kind !== 'astronaut') target = unit;
      if (target) {
        const kind = unit.carrying.kind;
        unit.carrying = null;
        this.installCell(target, kind);
        return true;
      }
    }

    const dropX = unit.x + Math.cos(unit.facing) * 36;
    const dropY = unit.y + Math.sin(unit.facing) * 36;

    for (const b of this.buildings) {
      if (dist(dropX, dropY, b.x, b.y) > 56 && dist(unit.x, unit.y, b.x, b.y) > 64) continue;

      if (b.kind === 'converter' && unit.carrying.kind === 'titaniumOre') {
        const qMax = CONFIG.converterQueueMax ?? 5;
        if (b.busy > 0 || b.queue) {
          if ((b.inputQueue || 0) >= qMax) {
            this.#buildingFloat(b, 'Cola llena');
            this.log('Convertidor: cola llena. Espera a que procese.');
            return false;
          }
          b.inputQueue = (b.inputQueue || 0) + 1;
          unit.carrying = null;
          this.#buildingFloat(b, `Cola ${b.inputQueue}/${qMax}`);
          this.log(`Convertidor: mineral en cola (${b.inputQueue}/${qMax}).`);
          this.spawnBurst(b.x, b.y, '#ffca28');
          return true;
        }
        b.busy = CONFIG.convertTime;
        b.queue = 'titanium';
        unit.carrying = null;
        this.#buildingFloat(b, 'Procesando…');
        this.log('Convertidor: procesando mineral…');
        this.spawnBurst(b.x, b.y, '#ffca28');
        this.sfx?.('drop');
        return true;
      }
      if (b.kind === 'botFactory' && unit.carrying.kind === 'titanium') {
        const max = b.inventoryMax ?? CONFIG.factoryInventoryMax ?? 10;
        b.inventory = b.inventory || 0;
        if (b.inventory >= max) {
          this.#buildingFloat(b, 'Inventario lleno');
          this.log(`Fábrica llena (${max} Ti). Fabrica robots o espera.`);
          return false;
        }
        b.inventory += 1;
        unit.carrying = null;
        this.#buildingFloat(b, `Ti ${b.inventory}/${max}`);
        this.log(
          `Fábrica: +1 titanio en inventario (${b.inventory}/${max}). Clic en la fábrica y elige robot en FACTORY.`
        );
        this.spawnBurst(b.x, b.y, '#b39ddb');
        this.selectedBuildingId = b.id;
        return true;
      }
      if (b.kind === 'powerPlant' && unit.carrying.kind === 'titanium') {
        if (b.busy > 0 || b.queue) {
          this.#buildingFloat(b, 'Ocupada');
          this.log('Planta ocupada — espera a que termine la celda.');
          return false;
        }
        b.busy = CONFIG.powerPlantTime;
        b.queue = 'powerCell';
        unit.carrying = null;
        this.#buildingFloat(b, 'Celda…');
        this.log('Planta: fabricando celda…');
        return true;
      }
      if (b.kind === 'nuclearPlant' && unit.carrying.kind === 'uraniumOre') {
        if (b.busy > 0 || b.queue) {
          this.#buildingFloat(b, 'Ocupada');
          this.log('Planta nuclear ocupada.');
          return false;
        }
        b.busy = CONFIG.nuclearPlantTime ?? 6;
        b.queue = 'nuclearCell';
        unit.carrying = null;
        this.#buildingFloat(b, 'Nuclear…');
        this.log('Planta nuclear: procesando uranio…');
        this.sfx?.('drop');
        return true;
      }
      if (b.kind === 'researchCenter' && unit.carrying.kind === 'titanium') {
        if (b.busy > 0 || b.queue) {
          this.#buildingFloat(b, 'Ocupado');
          this.log('Laboratorio ocupado.');
          return false;
        }
        const next = this.nextResearch();
        if (!next) {
          this.log('Laboratorio: investigación completa (Shooter→Phazer→orugas→alas→despegue).');
          return false;
        }
        const labels = {
          shooter: 'Shooter + Healer',
          phazer: 'Phazer',
          tracks: 'Propulsión orugas (+vel)',
          winged: 'Propulsión alas (++vel)',
          takeoff: 'Despegue de la nave',
        };
        b.busy = next === 'takeoff' ? 8 : next === 'winged' || next === 'tracks' ? 6 : 5;
        b.queue = `research_${next}`;
        unit.carrying = null;
        this.log(`Investigación: desbloqueando ${labels[next] || next}…`);
        return true;
      }
      if (b.kind === 'exchangePost' && unit.carrying.kind === 'titanium') {
        if (b.busy > 0 || b.queue) {
          this.#buildingFloat(b, 'Ocupado');
          this.log('Intercambio ocupado.');
          return false;
        }
        b.busy = CONFIG.exchangeTime ?? 2.2;
        b.queue = 'exchange_cell';
        unit.carrying = null;
        this.#buildingFloat(b, 'Cambio…');
        this.log('Puesto: 1 Ti → celda de energía…');
        this.sfx?.('drop');
        return true;
      }
      // Almacén: zona, caja o bóveda
      if (
        (b.kind === 'storagePad' || b.kind === 'storageCrate' || b.kind === 'vault') &&
        unit.carrying.kind === 'titanium'
      ) {
        const cap = this.assets.getEntry('buildings', b.kind)?.capacity ?? 20;
        b.stored = b.stored || 0;
        if (b.stored >= cap) {
          this.log(`${b.kind === 'storageCrate' ? 'Caja' : 'Zona'} llena (${cap}).`);
          continue;
        }
        b.stored += 1;
        this.stockpile.titanium += 1;
        unit.carrying = null;
        this.log(`Almacén: +1 titanio (total ${this.stockpile.titanium}).`);
        this.spawnBurst(b.x, b.y, '#eceff1');
        this.tutorial?.notify('stored');
        return true;
      }
    }

    const drop = this.snapToWalkable(dropX, dropY);
    this.items.push({
      id: uid('item'),
      kind: unit.carrying.kind,
      x: drop.x,
      y: drop.y,
    });
    this.log(`${unit.name} soltó ${unit.carrying.kind}.`);
    unit.carrying = null;
    this.sfx?.('drop');
    return true;
  }

  tryFire(unit) {
    if (unit.kind === 'sniffer') {
      // Thump si hay aliens cerca; si no, olfato
      const nearAlien = this.aliens.some(
        (a) => a.hp > 0 && dist(unit.x, unit.y, a.x, a.y) < 90
      );
      if (nearAlien) return this.tryThump(unit);
      return this.trySniff(unit);
    }
    if (unit.kind === 'builder') {
      return this.tryRepair(unit);
    }
    if (unit.kind === 'recycler') {
      return this.tryRecycle(unit);
    }
    if (unit.kind === 'healer') {
      return this.tryHeal(unit);
    }
    if (unit.kind === 'grabber' || unit.kind === 'courier') {
      this.log(
        `${unit.name}: usa E para agarrar/soltar.${unit.kind === 'courier' ? ' (es más rápido)' : ''}`
      );
      return false;
    }
    if (unit.kind === 'astronaut') {
      this.log('El astronauta no olfatea. Tab → Sniffer → R (buscar) → F (cruz roja).');
      return false;
    }
    if (!this.#isCombatBot(unit)) {
      this.log(`${unit.name} no puede usar F.`);
      return false;
    }
    return this.beginShooterAttack(unit, { manual: true });
  }

  /**
   * Combate estilo Colobot: adquirir → apuntar → disparar (gasta energía).
   * Si aún no está alineado, deja wantFire y #updateCombat termina el tiro.
   */
  #isCombatBot(unit) {
    return unit?.kind === 'shooter' || unit?.kind === 'phazer';
  }

  #botShootStats(unit) {
    const s = BOT_STATS[unit.kind] || BOT_STATS.shooter;
    return {
      damage: s.shootDamage ?? CONFIG.shootDamage ?? 26,
      range: s.shootRange ?? CONFIG.shootRange,
      energy: s.shootEnergyCost ?? CONFIG.shootEnergyCost ?? 0.24,
      heat: s.heatPerShot ?? CONFIG.heatPerShot ?? 0.2,
    };
  }

  beginShooterAttack(unit, { manual = false } = {}) {
    if (!this.#isCombatBot(unit)) {
      if (manual) this.log(`${unit.name}: no puede disparar.`);
      return false;
    }
    if ((unit.overheatLock || 0) > 0) {
      if (manual) this.log(`${unit.name}: cañón sobrecalentado — espera.`);
      unit.wantFire = false;
      return false;
    }
    const st = this.#botShootStats(unit);
    if ((unit.energy ?? 1) < st.energy) {
      if (manual || !unit._energyWarnAt || this.time - unit._energyWarnAt > 3) {
        this.log(
          `${unit.name}: poca energía para disparar (necesita ~${Math.round(st.energy * 100)}%). Recarga.`
        );
        unit._energyWarnAt = this.time;
      }
      unit.wantFire = false;
      return false;
    }
    if ((unit.shootCd || 0) > 0) {
      unit.wantFire = true;
      return false;
    }

    const target =
      this.resolveCombatTarget(unit) ||
      this.findNearestEnemy(unit.x, unit.y, st.range, { visibleOnly: true });
    if (!target) {
      if (manual) this.log(`${unit.name}: sin objetivo enemigo a tiro. Acércate o usa radar("alien").`);
      unit.wantFire = false;
      unit.combatTargetId = null;
      return false;
    }

    unit.combatTargetId = target.id;
    unit.wantFire = true;
    const ang = angleTo(unit.x, unit.y, target.x, target.y);
    const aligned = Math.abs(angleDiff(unit.facing, ang)) <= (CONFIG.aimAlignRad ?? 0.14);
    if (aligned) {
      return this.#dischargeShot(unit, target);
    }
    if (manual) this.log(`${unit.name}: objetivo adquirido — apuntando…`);
    return true;
  }

  /** Apunta al objetivo de combate / radar (CBOT aim) */
  tryAim(unit) {
    const range = this.#botShootStats(unit).range * 1.4;
    const target =
      this.resolveCombatTarget(unit) ||
      this.findNearestEnemy(unit.x, unit.y, range, { visibleOnly: false });
    if (!target) {
      this.log(`${unit.name}: aim sin objetivo.`);
      return false;
    }
    unit.combatTargetId = target.id;
    unit.facing = angleTo(unit.x, unit.y, target.x, target.y);
    unit.wantFire = false;
    return true;
  }

  resolveCombatTarget(unit) {
    if (!unit?.combatTargetId) return null;
    const alien = this.aliens.find((a) => a.id === unit.combatTargetId && a.hp > 0);
    if (alien) return alien;
    const nest = this.nests.find((n) => n.id === unit.combatTargetId && n.hp > 0);
    if (nest) return nest;
    unit.combatTargetId = null;
    return null;
  }

  findNearestEnemy(x, y, range = Infinity, { visibleOnly = true } = {}) {
    let best = null;
    let bestD = range;
    for (const a of this.aliens) {
      if (a.hp <= 0) continue;
      if (visibleOnly && !this.isWorldVisible(a.x, a.y)) continue;
      const d = dist(x, y, a.x, a.y);
      if (d < bestD) {
        bestD = d;
        best = a;
      }
    }
    for (const nest of this.nests) {
      if (nest.hp <= 0) continue;
      if (visibleOnly && !this.isWorldVisible(nest.x, nest.y)) continue;
      const d = dist(x, y, nest.x, nest.y);
      if (d < bestD) {
        bestD = d;
        best = nest;
      }
    }
    return best;
  }

  #spendEnergy(unit, amount) {
    if (unit.kind === 'astronaut') return true;
    if ((unit.energy ?? 1) < amount) return false;
    unit.energy = Math.max(0, (unit.energy ?? 1) - amount);
    return true;
  }

  #dischargeShot(unit, target) {
    if ((unit.overheatLock || 0) > 0) {
      unit.wantFire = false;
      return false;
    }
    const st = this.#botShootStats(unit);
    if (!this.#spendEnergy(unit, st.energy)) {
      unit.wantFire = false;
      return false;
    }
    const ang = angleTo(unit.x, unit.y, target.x, target.y);
    unit.facing = ang;
    this.projectiles.push({
      id: uid('prj'),
      x: unit.x,
      y: unit.y,
      vx: Math.cos(ang) * (unit.kind === 'phazer' ? 480 : 400),
      vy: Math.sin(ang) * (unit.kind === 'phazer' ? 480 : 400),
      life: 0.85,
      dmg: st.damage,
      from: unit.id,
      color: unit.kind === 'phazer' ? '#ea80fc' : '#ffe066',
    });
    unit.shootCd = CONFIG.shootCooldown;
    unit.wantFire = false;
    unit.muzzleFlash = 0.12;
    unit.heat = Math.min(1.2, (unit.heat || 0) + st.heat);
    if (unit.heat >= (CONFIG.heatOverload ?? 1)) {
      unit.overheatLock = CONFIG.heatLockTime ?? 2.2;
      unit.speech = { text: 'OVERHEAT', life: 2 };
      this.log(`${unit.name}: ¡cañón sobrecalentado!`);
    }
    this.spawnBurst(
      unit.x + Math.cos(ang) * 22,
      unit.y + Math.sin(ang) * 22,
      unit.kind === 'phazer' ? '#ea80fc' : '#ffe066'
    );
    this.sfx?.('shoot');
    return true;
  }

  #updateCombat(dt) {
    // —— Combatientes / Phazer ——
    for (const u of this.units) {
      if (!this.#isCombatBot(u) || u.hp <= 0) continue;
      if (u.muzzleFlash > 0) u.muzzleFlash -= dt;
      if ((u.overheatLock || 0) > 0) {
        u.overheatLock -= dt;
        u.heat = Math.max(0, (u.heat || 0) - (CONFIG.heatCoolPerSecond ?? 0.14) * 1.5 * dt);
        if (u.overheatLock <= 0 && (u.heat || 0) <= (CONFIG.heatRecoverBelow ?? 0.35)) {
          u.overheatLock = 0;
          this.log(`${u.name}: cañón listo.`);
        } else if (u.overheatLock <= 0) {
          u.overheatLock = 0.2;
        }
      } else {
        u.heat = Math.max(0, (u.heat || 0) - (CONFIG.heatCoolPerSecond ?? 0.14) * dt);
      }

      const stats = BOT_STATS[u.kind] || BOT_STATS.shooter;
      const st = this.#botShootStats(u);
      const cbotBusy = u.cbot?.running;
      if (cbotBusy && !u.wantFire) continue;
      if (!cbotBusy && !u.wantFire && !stats.autoCombat) continue;
      if ((u.overheatLock || 0) > 0) {
        u.wantFire = false;
        continue;
      }

      let target = this.resolveCombatTarget(u);
      if (!target || dist(u.x, u.y, target.x, target.y) > st.range) {
        target = this.findNearestEnemy(u.x, u.y, st.range, { visibleOnly: true });
        u.combatTargetId = target?.id || null;
      }
      if (!target) {
        u.wantFire = false;
        continue;
      }

      const desired = angleTo(u.x, u.y, target.x, target.y);
      const turned = turnToward(
        u.facing,
        desired,
        CONFIG.aimTurnSpeed ?? 5,
        dt,
        CONFIG.aimAlignRad ?? 0.14
      );
      u.facing = turned.facing;

      if (!turned.aligned) continue;
      if ((u.shootCd || 0) > 0) continue;
      if ((u.energy ?? 1) < st.energy) {
        u.wantFire = false;
        continue;
      }
      if (u.wantFire || (!cbotBusy && stats.autoCombat)) {
        this.#dischargeShot(u, target);
      }
    }

    // —— Torretas ——
    for (const b of this.buildings) {
      if (b.kind !== 'defenseTower' || (b.hp ?? 1) <= 0) continue;
      if (b.facing == null) b.facing = -Math.PI / 2;
      if (b.muzzleFlash > 0) b.muzzleFlash -= dt;
      b.cooldown = (b.cooldown || 0) - dt;
      if ((b.overheatLock || 0) > 0) {
        b.overheatLock -= dt;
        b.heat = Math.max(0, (b.heat || 0) - (CONFIG.heatCoolPerSecond ?? 0.14) * 1.4 * dt);
      } else {
        b.heat = Math.max(0, (b.heat || 0) - (CONFIG.heatCoolPerSecond ?? 0.14) * dt);
      }

      let target = null;
      let bestD = CONFIG.towerRange;
      for (const a of this.aliens) {
        if (a.hp <= 0 || !this.isWorldVisible(a.x, a.y)) continue;
        const d = dist(b.x, b.y, a.x, a.y);
        if (d < bestD) {
          bestD = d;
          target = a;
        }
      }
      for (const nest of this.nests) {
        if (nest.hp <= 0 || !this.isWorldVisible(nest.x, nest.y)) continue;
        const d = dist(b.x, b.y, nest.x, nest.y);
        if (d < bestD) {
          bestD = d;
          target = nest;
        }
      }
      b.combatTargetId = target?.id || null;
      if (!target || (b.overheatLock || 0) > 0) continue;

      const desired = angleTo(b.x, b.y, target.x, target.y);
      const turned = turnToward(
        b.facing,
        desired,
        CONFIG.towerAimSpeed ?? 4,
        dt,
        CONFIG.towerAimAlignRad ?? 0.1
      );
      b.facing = turned.facing;
      if (!turned.aligned || b.cooldown > 0) continue;

      this.projectiles.push({
        id: uid('prj'),
        x: b.x,
        y: b.y,
        vx: Math.cos(b.facing) * 440,
        vy: Math.sin(b.facing) * 440,
        life: 0.75,
        dmg: CONFIG.towerDamage ?? 28,
        from: b.id,
      });
      b.cooldown = CONFIG.towerCooldown;
      b.muzzleFlash = 0.1;
      b.heat = Math.min(1.2, (b.heat || 0) + (CONFIG.towerHeatPerShot ?? 0.16));
      if (b.heat >= (CONFIG.heatOverload ?? 1)) {
        b.overheatLock = CONFIG.heatLockTime ?? 2.2;
        this.#buildingFloat(b, 'OVERHEAT');
      }
      this.sfx?.('shoot');
      this.spawnBurst(b.x + Math.cos(b.facing) * 20, b.y + Math.sin(b.facing) * 20, '#ff8a80');
    }
  }

  /** Sniffer: detecta depósito subterráneo cercano y deja marcador rojo */
  trySniff(unit) {
    if (unit.kind !== 'sniffer') {
      this.log('Solo el Sniffer puede olfatear. Pulsa Tab hasta seleccionarlo, luego F.');
      return false;
    }
    const sniffRange = CONFIG.sniffRange ?? 200;
    let best = null;
    let bestD = sniffRange;
    let nearestAny = null;
    let nearestD = Infinity;
    for (const spot of this.oreSpots) {
      if (spot.amount <= 0) continue;
      const d = dist(unit.x, unit.y, spot.x, spot.y);
      if (d < nearestD) {
        nearestD = d;
        nearestAny = spot;
      }
      if (spot.marked) continue;
      if (d < bestD) {
        bestD = d;
        best = spot;
      }
    }
    if (!best) {
      if (nearestAny && !nearestAny.marked) {
        const dir = this.#compassHint(unit.x, unit.y, nearestAny.x, nearestAny.y);
        this.log(
          `${unit.name}: señal débil hacia el ${dir} (~${Math.round(nearestD)} u). Acércate y pulsa F otra vez.`
        );
        // Ping débil para guiar
        this.radarPings.push({
          x: nearestAny.x,
          y: nearestAny.y,
          life: 2.2,
          kind: 'deposit',
        });
        this.revealCircle(nearestAny.x, nearestAny.y, 1);
      } else if (nearestAny?.marked) {
        this.log(`${unit.name}: ese depósito ya está marcado (cruz roja). Construye un Derrick encima.`);
      } else {
        this.log(`${unit.name}: no hay depósitos en este mapa.`);
      }
      return false;
    }
    best.marked = true;
    const meta = ORE_META[best.kind] || ORE_META.titaniumOre;
    this.markers.push({
      id: uid('mark'),
      kind: 'oreMarker',
      oreKind: best.kind,
      label: meta.short,
      name: meta.name,
      color: meta.color,
      x: best.x,
      y: best.y,
      spotId: best.id,
      amount: best.amount,
    });
    this.revealCircle(best.x, best.y, 3);
    this.log(
      best.kind === 'energy'
        ? `${unit.name}: depósito de ENERGÍA marcado (E). Ideal para Estación de recarga.`
        : `${unit.name}: depósito de ${meta.name.toUpperCase()} marcado (${meta.short}) — cantidad ~${best.amount}. Construye un Derrick EN la cruz.`
    );
    this.spawnBurst(best.x, best.y, meta.color);
    this.missionGuide?.notify('sniff_mark');
    this.tutorial?.notify('sniff_mark');
    return true;
  }

  /** CBOT send(canal, texto) */
  cbotSend(channel, fromUnit, text) {
    const key = String(channel);
    if (!this.cbotBus.has(key)) this.cbotBus.set(key, []);
    const q = this.cbotBus.get(key);
    q.push({
      id: uid('msg'),
      from: fromUnit?.name || 'bot',
      fromId: fromUnit?.id,
      text: String(text),
      time: this.time,
    });
    while (q.length > 8) q.shift();
    this.log(`${fromUnit?.name || 'bot'}: send(${key}) «${text}»`);
    fromUnit.speech = { text: 'Send', life: 1.2 };
    this.sfx?.('ui');
    return true;
  }

  /** CBOT receive(canal) — consume el mensaje más antiguo no propio */
  cbotReceive(channel, forUnit) {
    const key = String(channel);
    const q = this.cbotBus.get(key);
    if (!q?.length) return null;
    const idx = q.findIndex((m) => m.fromId !== forUnit?.id);
    if (idx < 0) return null;
    return q.splice(idx, 1)[0];
  }

  /** Shooter: activa/desactiva escudo (gasta energía, absorbe daño) */
  tryShield(unit, force = null) {
    if (!this.#isCombatBot(unit)) {
      this.log(`${unit.name}: solo Combatiente/Phazer tienen escudo.`);
      return false;
    }
    unit.shieldOn = force == null ? !unit.shieldOn : !!force;
    this.log(`${unit.name}: escudo ${unit.shieldOn ? 'ON' : 'OFF'}.`);
    unit.speech = { text: unit.shieldOn ? 'Escudo ON' : 'Escudo OFF', life: 2 };
    this.sfx?.('ui');
    return true;
  }

  /** Sniffer: golpe de suelo (thump) — daña / empuja aliens cerca */
  tryThump(unit) {
    if (unit.kind !== 'sniffer') {
      this.log('Solo el Sniffer puede hacer thump (F cerca de aliens).');
      return false;
    }
    if ((unit.shootCd || 0) > 0) return false;
    if ((unit.energy ?? 1) < 0.15) {
      this.log(`${unit.name}: poca energía para thump.`);
      return false;
    }
    const range = 90;
    let hit = 0;
    for (const a of this.aliens) {
      if (a.hp <= 0) continue;
      const d = dist(unit.x, unit.y, a.x, a.y);
      if (d > range) continue;
      a.hp -= 18;
      a.attackCd = Math.max(a.attackCd || 0, 1.2);
      const ang = angleTo(unit.x, unit.y, a.x, a.y);
      const knock = this.snapToWalkable(a.x + Math.cos(ang) * 28, a.y + Math.sin(ang) * 28);
      a.x = knock.x;
      a.y = knock.y;
      hit += 1;
      this.spawnBurst(a.x, a.y, '#8d6e63');
    }
    unit.shootCd = 2.2;
    this.#spendEnergy(unit, 0.15);
    this.spawnBurst(unit.x, unit.y, '#a1887f');
    this.sfx?.('hit');
    this.log(hit ? `${unit.name}: thump — ${hit} alien(s).` : `${unit.name}: thump sin blancos.`);
    return hit > 0;
  }

  /**
   * Builder CBOT: build("converter") — construye delante si hay Ti.
   */
  tryBotBuild(unit, kind) {
    if (unit.kind !== 'builder' && unit.kind !== 'astronaut') {
      this.log(`${unit.name}: solo el Ingeniero puede build().`);
      return false;
    }
    const entry = this.assets.getEntry('buildings', kind);
    if (!entry || kind === 'spaceship') {
      this.log(`build(): tipo desconocido "${kind}".`);
      return false;
    }
    const cost = entry.costTitanium ?? 1;
    const wx = unit.x + Math.cos(unit.facing) * 56;
    const wy = unit.y + Math.sin(unit.facing) * 56;
    const p = this.snapToWalkable(wx, wy);
    if (!this.canPlaceAt(p.x, p.y, kind)) {
      this.log(`${unit.name}: no se puede construir ${entry.label} delante.`);
      return false;
    }
    if (!this.#payTitanium(cost, unit)) return false;
    const spotId =
      kind === 'derrick'
        ? this.oreSpots.find(
            (s) =>
              s.marked && s.amount > 0 && s.kind !== 'energy' && dist(s.x, s.y, p.x, p.y) < 40
          )?.id
        : kind === 'powerStation'
          ? this.oreSpots.find(
              (s) => s.marked && s.kind === 'energy' && dist(s.x, s.y, p.x, p.y) < 40
            )?.id
          : null;
    const bld = this.#makeBuilding(kind, p.x, p.y, { seen: true, spotId });
    this.buildings.push(bld);
    this.log(`${unit.name}: construyó ${entry.label}.`);
    this.#buildingFloat(bld, entry.label);
    this.spawnBurst(p.x, p.y, '#4ecdc4');
    this.sfx?.('build');
    this.#refreshVision();
    this.tutorial?.notify('built', { kind });
    this.missionGuide?.notify('built', { kind });
    return true;
  }

  /** Builder: demuele el edificio cercano (no la nave) */
  tryBotDestroy(unit) {
    if (unit.kind !== 'builder' && unit.kind !== 'astronaut') {
      this.log(`${unit.name}: solo el Ingeniero puede destroy().`);
      return false;
    }
    if ((unit.shootCd || 0) > 0) return false;
    let best = null;
    let bestD = 70;
    for (const b of this.buildings) {
      if (b.kind === 'spaceship') continue;
      if ((b.hp ?? 1) <= 0) continue;
      const d = dist(unit.x, unit.y, b.x, b.y);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    if (!best) {
      this.log(`${unit.name}: nada que demoler cerca.`);
      return false;
    }
    const dmg = 55;
    best.hp = (best.hp ?? 200) - dmg;
    unit.shootCd = 1.4;
    this.#spendEnergy(unit, 0.08);
    this.spawnBurst(best.x, best.y, '#ff8a65');
    this.sfx?.('hit');
    if (best.hp <= 0) {
      this.buildings = this.buildings.filter((b) => b.id !== best.id);
      this.log(`${unit.name}: demolió ${best.kind}.`);
      this.#refreshVision();
      // 50% chance de recuperar titanio
      if (Math.random() < 0.5) {
        const out = this.findDropPoint(best.x, best.y, 40, 0);
        this.items.push({ id: uid('item'), kind: 'titanium', x: out.x, y: out.y });
        this.log('Chatarra de construcción: +1 titanio.');
      }
    } else {
      this.log(`${unit.name}: demoliendo ${best.kind} (HP ${Math.ceil(best.hp)}).`);
      this.#buildingFloat(best, `HP ${Math.ceil(best.hp)}`);
    }
    return true;
  }

  /** Aplica daño a unidad (respeta escudo del shooter) */
  damageUnit(unit, amount, color = '#ff6b6b') {
    if (!unit || unit.hp <= 0) return;
    let dmg = amount;
    if (unit.shieldOn && this.#isCombatBot(unit) && (unit.energy ?? 0) > 0.05) {
      const absorb = CONFIG.shieldAbsorb ?? 0.65;
      const blocked = dmg * absorb;
      dmg -= blocked;
      this.#spendEnergy(unit, blocked * 0.08);
      this.spawnBurst(unit.x, unit.y, '#82b1ff');
    }
    unit.hp -= dmg;
    this.spawnBurst(unit.x, unit.y, color);
    if (unit.hp <= 0) {
      unit.hp = 0;
      this.log(`${unit.name} destruido.`);
      if (unit.id === 'player') {
        this.lost = true;
        this.log('Misión fallida: el astronauta ha caído.');
      }
    }
  }

  /** Builder: repara el edificio o robot dañado más cercano */
  tryRepair(unit) {
    if ((unit.shootCd || 0) > 0) return false;
    const range = 70;
    const amount = BOT_STATS.builder.repairAmount ?? 25;
    let best = null;
    let bestD = range;
    for (const b of this.buildings) {
      if (b.hp >= b.maxHp) continue;
      const d = dist(unit.x, unit.y, b.x, b.y);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    for (const u of this.units) {
      if (u.id === unit.id || u.hp <= 0 || u.hp >= u.maxHp) continue;
      const d = dist(unit.x, unit.y, u.x, u.y);
      if (d < bestD) {
        bestD = d;
        best = u;
      }
    }
    if (!best) {
      this.log(`${unit.name}: nada que reparar cerca.`);
      return false;
    }
    best.hp = Math.min(best.maxHp, best.hp + amount);
    unit.shootCd = 1.2;
    this.#drainEnergy(unit, 1, 2);
    this.spawnBurst(best.x, best.y, '#69f0ae');
    this.log(`${unit.name}: reparó ${best.name || best.kind} → HP ${Math.ceil(best.hp)}/${best.maxHp}`);
    return true;
  }

  /** Healer: cura robots aliados (no edificios) */
  tryHeal(unit) {
    if ((unit.shootCd || 0) > 0) return false;
    const range = 80;
    const amount = BOT_STATS.healer.healAmount ?? 20;
    let best = null;
    let bestD = range;
    for (const u of this.units) {
      if (u.id === unit.id || u.kind === 'astronaut') continue;
      if (u.hp <= 0 || u.hp >= u.maxHp) continue;
      const d = dist(unit.x, unit.y, u.x, u.y);
      if (d < bestD) {
        bestD = d;
        best = u;
      }
    }
    if (!best) {
      this.log(`${unit.name}: ningún robot herido cerca.`);
      return false;
    }
    best.hp = Math.min(best.maxHp, best.hp + amount);
    best.energy = Math.min(1, (best.energy ?? 1) + 0.15);
    unit.shootCd = 1.0;
    this.#drainEnergy(unit, 1, 1.5);
    this.spawnBurst(best.x, best.y, '#81d4fa');
    this.log(`${unit.name}: curó a ${best.name} → HP ${Math.ceil(best.hp)}`);
    return true;
  }

  /** Recycler: convierte chatarra (scrap) o mineral cercano en titanio */
  tryRecycle(unit) {
    if ((unit.shootCd || 0) > 0) return false;
    if (unit.carrying) {
      this.log(`${unit.name} ya lleva algo. Suéltalo primero.`);
      return false;
    }
    const range = CONFIG.grabRange + 20;
    let best = null;
    let bestD = range;
    for (const item of this.items) {
      if (item.kind !== 'scrap' && item.kind !== 'titaniumOre') continue;
      const d = dist(unit.x, unit.y, item.x, item.y);
      if (d < bestD) {
        bestD = d;
        best = item;
      }
    }
    if (!best) {
      this.log(`${unit.name}: no hay chatarra ni mineral cerca para reciclar.`);
      return false;
    }
    this.items = this.items.filter((i) => i.id !== best.id);
    const out = this.findDropPoint(unit.x, unit.y, 28, 0);
    this.items.push({ id: uid('item'), kind: 'titanium', x: out.x, y: out.y });
    unit.shootCd = 1.5;
    this.#drainEnergy(unit, 1, 2);
    this.spawnBurst(unit.x, unit.y, '#ce93d8');
    this.log(
      `${unit.name}: recicló ${best.kind} → titanio. (${best.kind === 'scrap' ? 'chatarra' : 'mineral'})`
    );
    return true;
  }

  #compassHint(fromX, fromY, toX, toY) {
    const ang = (Math.atan2(toY - fromY, toX - fromX) * 180) / Math.PI;
    const a = (ang + 360) % 360;
    if (a >= 337.5 || a < 22.5) return 'ESTE';
    if (a < 67.5) return 'SURESTE';
    if (a < 112.5) return 'SUR';
    if (a < 157.5) return 'SUROESTE';
    if (a < 202.5) return 'OESTE';
    if (a < 247.5) return 'NOROESTE';
    if (a < 292.5) return 'NORTE';
    return 'NORESTE';
  }

  canPlaceAt(wx, wy, kind = null) {
    if (!this.isWalkable(wx, wy)) return false;
    for (const b of this.buildings) {
      if (dist(b.x, b.y, wx, wy) < 48) return false;
    }
    if (kind === 'derrick') {
      const spot = this.oreSpots.find(
        (s) =>
          s.marked &&
          s.amount > 0 &&
          s.kind !== 'energy' &&
          dist(s.x, s.y, wx, wy) < 40
      );
      if (!spot) return false;
    }
    if (kind === 'powerStation') {
      // Ideal sobre depósito de energía (cruz verde); se puede poner sin él pero carga lento
      const spot = this.oreSpots.find(
        (s) => s.marked && s.kind === 'energy' && dist(s.x, s.y, wx, wy) < 40
      );
      // No bloquea colocación — solo bonus si hay spot
      void spot;
    }
    return true;
  }

  /** Radar atraviesa niebla: encuentra recursos no explorados y revela zona */
  findNearestItem(x, y, kind, { pierceFog = false } = {}) {
    let best = null;
    let bestD = Infinity;
    for (const item of this.items) {
      if (kind && item.kind !== kind) continue;
      if (!pierceFog && !this.isWorldVisible(item.x, item.y)) continue;
      const d = dist(x, y, item.x, item.y);
      if (d < bestD) {
        bestD = d;
        best = item;
      }
    }
    return best;
  }

  findNearestBuilding(x, y, kind) {
    let best = null;
    let bestD = Infinity;
    const wantStorage =
      kind === 'storage' || kind === 'storagePad' || kind === 'storageCrate' || kind === 'vault';
    for (const b of this.buildings) {
      if (wantStorage) {
        if (b.kind !== 'storagePad' && b.kind !== 'storageCrate' && b.kind !== 'vault') continue;
      } else if (kind && b.kind !== kind) {
        continue;
      }
      const d = dist(x, y, b.x, b.y);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    return best;
  }

  radarScan(fromUnit, kind = 'titaniumOre') {
    // Regla: el comando R / radar() usa la Estación de radar de la colonia
    if (!this.hasRadarStation()) {
      this.log(
        'Sin Estación de radar: constrúyela primero (BUILD BAY). El Sniffer solo olfatea cerca con F.'
      );
      return null;
    }

    const buildingKinds = new Set([
      'converter',
      'botFactory',
      'powerPlant',
      'nuclearPlant',
      'lightningConductor',
      'exchangePost',
      'vault',
      'houston',
      'powerStation',
      'radarStation',
      'defenseTower',
      'derrick',
      'spaceship',
      'researchCenter',
      'repairCenter',
      'solarPanel',
      'storage',
      'storagePad',
      'storageCrate',
    ]);
    // Solo aliases explícitos de depósito bajo tierra (NO mineral de superficie)
    const depositKinds = new Set(['deposit', 'oreSpot', 'ore']);
    const enemyKinds = new Set([
      'alien',
      'enemy',
      'ant',
      'spider',
      'queen',
      'nest',
      'AlienAnt',
      'AlienSpider',
      'AlienQueen',
    ]);

    let target = null;
    let isDeposit = false;
    let isEnemy = false;

    if (buildingKinds.has(kind)) {
      target = this.findNearestBuilding(fromUnit.x, fromUnit.y, kind);
    } else if (depositKinds.has(kind)) {
      target = this.findNearestOreSpot(fromUnit.x, fromUnit.y, {
        unmarkedOnly: true,
      });
      if (target) {
        isDeposit = true;
      } else {
        this.log(
          `${fromUnit.name}: no hay depósitos bajo tierra sin marcar. Usa radar("titaniumOre") para mineral en superficie.`
        );
        return null;
      }
    } else if (enemyKinds.has(kind) || enemyKinds.has(String(kind))) {
      const k = String(kind).toLowerCase();
      if (k === 'nest') {
        target = this.findNearestEnemy(fromUnit.x, fromUnit.y, Infinity, { visibleOnly: false });
        // Prefer nests only
        let best = null;
        let bestD = Infinity;
        for (const nest of this.nests) {
          if (nest.hp <= 0) continue;
          const d = dist(fromUnit.x, fromUnit.y, nest.x, nest.y);
          if (d < bestD) {
            bestD = d;
            best = nest;
          }
        }
        target = best;
      } else if (k === 'ant' || k === 'alienant') {
        let best = null;
        let bestD = Infinity;
        for (const a of this.aliens) {
          if (a.hp <= 0 || a.kind !== 'ant') continue;
          const d = dist(fromUnit.x, fromUnit.y, a.x, a.y);
          if (d < bestD) {
            bestD = d;
            best = a;
          }
        }
        target = best;
      } else if (k === 'spider' || k === 'alienspider') {
        let best = null;
        let bestD = Infinity;
        for (const a of this.aliens) {
          if (a.hp <= 0 || a.kind !== 'spider') continue;
          const d = dist(fromUnit.x, fromUnit.y, a.x, a.y);
          if (d < bestD) {
            bestD = d;
            best = a;
          }
        }
        target = best;
      } else if (k === 'queen' || k === 'alienqueen') {
        let best = null;
        let bestD = Infinity;
        for (const a of this.aliens) {
          if (a.hp <= 0 || a.kind !== 'queen') continue;
          const d = dist(fromUnit.x, fromUnit.y, a.x, a.y);
          if (d < bestD) {
            bestD = d;
            best = a;
          }
        }
        target = best;
      } else {
        target = this.findNearestEnemy(fromUnit.x, fromUnit.y, Infinity, { visibleOnly: false });
      }
      isEnemy = !!target;
      if (target) fromUnit.combatTargetId = target.id;
    } else {
      // titaniumOre / uraniumOre / titanium / scrap / etc. = objetos en el suelo
      target = this.findNearestItem(fromUnit.x, fromUnit.y, kind, { pierceFog: true });
    }

    if (!target) {
      this.log(`${fromUnit.name}: radar sin señal de ${kind}.`);
      return null;
    }

    this.revealCircle(target.x, target.y, isDeposit ? 4 : CONFIG.radarRevealTiles);
    this.radarPings.push({
      x: target.x,
      y: target.y,
      life: 3.5,
      kind: isDeposit ? 'deposit' : isEnemy ? 'enemy' : target.kind || kind,
    });

    if (isDeposit) {
      const dir = this.#compassHint(fromUnit.x, fromUnit.y, target.x, target.y);
      const meta = target.kind === 'uraniumOre' ? 'uranio' : 'titanio';
      this.log(
        `${fromUnit.name}: depósito de ${meta} bajo tierra al ${dir}. Ve con el Sniffer y pulsa F para marcarlo.`
      );
      this.missionGuide?.notify('radar_deposit');
      this.tutorial?.notify('radar');
    } else if (isEnemy) {
      const label = target.kind || 'enemigo';
      this.log(`${fromUnit.name}: radar → ${label} (objetivo adquirido)`);
      this.tutorial?.notify('radar');
      return { ...target, _radarClass: 'enemy' };
    } else {
      this.log(`${fromUnit.name}: radar → ${target.kind || kind} (superficie)`);
      this.tutorial?.notify('radar');
    }
    return target;
  }

  /** ¿Hay al menos una Estación de radar operativa? */
  hasRadarStation() {
    return this.buildings.some((b) => b.kind === 'radarStation' && (b.hp ?? 1) > 0);
  }

  findNearestOreSpot(x, y, { unmarkedOnly = false } = {}) {
    let best = null;
    let bestD = Infinity;
    for (const spot of this.oreSpots) {
      if (spot.amount <= 0) continue;
      if (unmarkedOnly && spot.marked) continue;
      const d = dist(x, y, spot.x, spot.y);
      if (d < bestD) {
        bestD = d;
        best = spot;
      }
    }
    return best;
  }

  startBuild(kind) {
    const entry = this.assets.getEntry('buildings', kind);
    if (!entry) return;
    if (kind === 'spaceship') return;
    if (this.tutorialUnlocks && !this.tutorialUnlocks.has(kind)) {
      const free = (entry?.costTitanium ?? 1) === 0;
      if (!free) {
        this.log(`Aún no desbloqueado: ${entry.label}. Sigue el tutorial.`);
        return;
      }
    }
    this.buildMode = kind;
    const cost = entry?.costTitanium || 0;
    this.log(
      cost > 0
        ? `Modo construcción: ${entry.label} (${cost} Ti — suelo, carga o almacén).`
        : `Modo construcción: ${entry.label} (gratis). Clic para colocar.`
    );
  }

  /** Gasta titanio: carga → suelo → stockpile del almacén */
  #payTitanium(cost, unit) {
    if (cost <= 0) return true;
    let paid = 0;
    if (unit.carrying?.kind === 'titanium') {
      unit.carrying = null;
      paid += 1;
    }
    let need = cost - paid;
    if (need > 0) {
      const nearby = this.items
        .filter((i) => i.kind === 'titanium' && dist(i.x, i.y, unit.x, unit.y) < 100)
        .slice(0, need);
      const ids = new Set(nearby.map((n) => n.id));
      this.items = this.items.filter((i) => !ids.has(i.id));
      paid += nearby.length;
      need = cost - paid;
    }
    if (need > 0 && this.stockpile.titanium >= need) {
      this.stockpile.titanium -= need;
      // descontar de edificios almacén
      let left = need;
      for (const b of this.buildings) {
        if (left <= 0) break;
        if (b.kind !== 'storagePad' && b.kind !== 'storageCrate' && b.kind !== 'vault') continue;
        const take = Math.min(b.stored || 0, left);
        b.stored = (b.stored || 0) - take;
        left -= take;
      }
      paid += need;
      need = 0;
    }
    if (need > 0) {
      this.log(`Necesitas ${cost} titanio (tienes ${paid} + almacén ${this.stockpile.titanium}).`);
      return false;
    }
    return true;
  }

  placeBuilding(wx, wy) {
    if (!this.buildMode) return;
    const kind = this.buildMode;
    const entry = this.assets.getEntry('buildings', kind);
    const cost = entry?.costTitanium ?? 1;
    const unit = this.selected;
    if (dist(unit.x, unit.y, wx, wy) > CONFIG.buildRange + 50) {
      this.log('Demasiado lejos para construir.');
      return;
    }
    if (!this.isWalkable(wx, wy)) {
      this.log('Terreno no válido.');
      return;
    }
    if (!this.canPlaceAt(wx, wy, kind)) {
      if (kind === 'derrick') {
        this.log('El Derrick solo se construye sobre un depósito marcado por un Sniffer.');
      } else {
        this.log('No se puede construir aquí.');
      }
      return;
    }

    if (!this.#payTitanium(cost, unit)) return;

    const bld = this.#makeBuilding(kind, wx, wy, {
      seen: true,
      spotId:
        kind === 'derrick'
          ? this.oreSpots.find(
              (s) =>
                s.marked &&
                s.amount > 0 &&
                s.kind !== 'energy' &&
                dist(s.x, s.y, wx, wy) < 40
            )?.id
          : kind === 'powerStation'
            ? this.oreSpots.find(
                (s) => s.marked && s.kind === 'energy' && dist(s.x, s.y, wx, wy) < 40
              )?.id
            : null,
    });
    this.buildings.push(bld);
    this.log(`Construido: ${entry?.label || kind}`);
    if (kind === 'solarPanel') {
      const st = this.#nearestPowerStation(wx, wy);
      if (st) this.log('Panel enlazado a estación de recarga — carga más rápido.');
      else this.log('Construye una Estación de recarga cerca para usar este panel.');
    }
    if (kind === 'powerStation') {
      if (bld.spotId) this.log('Estación sobre depósito de energía — carga rápida del subsuelo.');
      else this.log('Estación sin depósito E: usa paneles solares para cargar la batería.');
    }
    this.spawnBurst(wx, wy, '#4ecdc4');
    this.buildMode = null;
    this.selectedBuildingId = bld.id;
    this.sfx?.('build');
    this.#refreshVision();
    this.tutorial?.notify('built', { kind });
    this.missionGuide?.notify('built', { kind });
  }

  #nearestPowerStation(x, y) {
    const range = CONFIG.stationLinkRange ?? 220;
    let best = null;
    let bestD = range;
    for (const b of this.buildings) {
      if (b.kind !== 'powerStation' || (b.hp ?? 1) <= 0) continue;
      const d = dist(x, y, b.x, b.y);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    return best;
  }

  #countSolarPanelsNear(station) {
    const range = CONFIG.stationLinkRange ?? 220;
    let n = 0;
    for (const b of this.buildings) {
      if (b.kind !== 'solarPanel' || (b.hp ?? 1) <= 0) continue;
      if (dist(b.x, b.y, station.x, station.y) <= range) n += 1;
    }
    return n;
  }

  spawnBurst(x, y, color) {
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI * 2 * i) / 8;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * 50,
        vy: Math.sin(a) * 50,
        life: 0.4,
        color,
      });
    }
  }

  update(dt, input) {
    // Solo se congela al perder; al ganar puedes seguir explorando
    if (this.lost) return;
    this.time += dt;

    const unit = this.selected;
    if (unit && unit.hp > 0) {
      const moving = input.up || input.down || input.left || input.right;
      if (moving && unit.cbot?.running) unit.cbot.stop();

      let dx = 0;
      let dy = 0;
      if (input.up) dy -= 1;
      if (input.down) dy += 1;
      if (input.left) dx -= 1;
      if (input.right) dx += 1;
      if (dx || dy) {
        if (unit.kind !== 'astronaut' && (unit.energy ?? 1) < CONFIG.energyMinToMove) {
          this.log(`${unit.name}: sin energía. Suelta una celda cerca.`);
        } else {
          const len = Math.hypot(dx, dy) || 1;
          const nx = unit.x + (dx / len) * unit.speed * dt;
          const ny = unit.y + (dy / len) * unit.speed * dt;
          if (this.isWalkable(nx, unit.y)) unit.x = nx;
          if (this.isWalkable(unit.x, ny)) unit.y = ny;
          unit.facing = Math.atan2(dy, dx);
          this.#drainEnergy(unit, dt, CONFIG.energyMoveFactor);
          unit.path = [];
        }
      }

      if (input.actionPressed) {
        if (unit.carrying) this.tryDrop(unit);
        else this.tryGrab(unit);
      }
      if (input.dropPressed) this.tryDrop(unit);
      if (input.firePressed) this.tryFire(unit);
    }

    for (const u of this.units) {
      if (u.speech) {
        u.speech.life -= dt;
        if (u.speech.life <= 0) u.speech = null;
      }
      if (u.shootCd > 0) u.shootCd -= dt;
      if ((u.nuclearLeft || 0) > 0) {
        u.nuclearLeft -= dt;
        if (u.nuclearLeft <= 0) {
          u.nuclearLeft = 0;
          u.energyDrainMul = 1;
          this.log(`${u.name}: celda nuclear agotada.`);
        }
      }
      // Escudo: drenaje continuo de energía
      if (u.shieldOn && this.#isCombatBot(u) && u.hp > 0) {
        this.#drainEnergy(u, dt, (CONFIG.shieldDrainPerSecond ?? 0.04) / (CONFIG.energyDrainPerSecond || 0.008));
        if ((u.energy ?? 0) < 0.05) {
          u.shieldOn = false;
          this.log(`${u.name}: escudo OFF (sin energía).`);
        }
      }
      const seekingCharge = u.cbot?.state?.type === 'recharging';
      const hasEnergy = u.kind === 'astronaut' || (u.energy ?? 1) >= CONFIG.energyMinToMove;
      // Emergencia: permitir caminar a la estación aunque la batería esté crítica
      if (u.path?.length && (hasEnergy || seekingCharge)) {
        followPath(u, dt, this);
      }
      if (u.cbot?.running) {
        // Siempre actualizar CBOT: recharge() debe poder ejecutarse con poca energía
        u.cbot.update(dt);
        if (!hasEnergy && !seekingCharge) {
          if (!u._energyWarnAt || this.time - u._energyWarnAt > 5) {
            this.log(
              `${u.name}: batería crítica — usa recharge(0.3); en el programa o suelta una celda.`
            );
            u._energyWarnAt = this.time;
          }
        }
      }
    }

    this.#updateBuildings(dt);
    this.#updateWeather(dt);
    this.#updateCombat(dt);
    this.#updateNests(dt);
    this.#updateAliens(dt);
    this.#updateProjectiles(dt);
    this.#updateParticles(dt);
    this.#refreshVision();
    this.tutorial?.update();
    this.missionGuide?.update();
    this.#checkObjective();
  }

  #isLightningProtected(x, y) {
    const range = CONFIG.conductorRange ?? 170;
    for (const b of this.buildings) {
      if (b.kind !== 'lightningConductor' || (b.hp ?? 1) <= 0) continue;
      if (dist(b.x, b.y, x, y) <= range) return true;
    }
    return false;
  }

  #updateWeather(dt) {
    const st = this.storm;
    if (!st?.enabled) return;

    if (!st.active) {
      st.nextIn -= dt;
      if (st.nextIn <= 0) {
        st.active = true;
        st.left = CONFIG.stormDuration ?? 28;
        st.strikeCd = 1.2;
        st.strikes = 0;
        this.log('⚡ TORMENTA: rayos en la zona. Construye un Pararrayos para proteger la base.');
        this.sfx?.('hit');
      }
      return;
    }

    st.left -= dt;
    st.strikeCd -= dt;
    if (st.strikeCd <= 0) {
      st.strikeCd = CONFIG.lightningInterval ?? 3.5;
      this.#lightningStrike();
    }
    if (st.left <= 0) {
      st.active = false;
      st.nextIn = CONFIG.stormInterval ?? 140;
      st.survived = (st.survived || 0) + 1;
      this.log(`Tormenta terminada (${st.strikes} rayos). Próxima en ~${Math.round(st.nextIn)}s.`);
      this.missionGuide?.notify('storm_survived');
    }
  }

  #lightningStrike() {
    const st = this.storm;
    const dmg = CONFIG.lightningDamage ?? 40;
    const candidates = [];
    for (const b of this.buildings) {
      if (b.kind === 'spaceship' || b.kind === 'lightningConductor') continue;
      if ((b.hp ?? 1) <= 0) continue;
      if (this.#isLightningProtected(b.x, b.y)) continue;
      candidates.push({ type: 'bld', ref: b });
    }
    for (const u of this.units) {
      if (u.hp <= 0) continue;
      if (this.#isLightningProtected(u.x, u.y)) continue;
      candidates.push({ type: 'unit', ref: u });
    }
    if (!candidates.length) {
      this.spawnBurst(
        this.player?.x || 0,
        this.player?.y || 0,
        '#82b1ff'
      );
      return;
    }
    const hit = candidates[Math.floor(Math.random() * candidates.length)];
    st.strikes = (st.strikes || 0) + 1;
    if (hit.type === 'bld') {
      const b = hit.ref;
      b.hp = (b.hp ?? 200) - dmg;
      this.spawnBurst(b.x, b.y, '#e0f7fa');
      this.sfx?.('hit');
      this.#buildingFloat(b, 'RAYO!');
      if (b.hp <= 0) {
        this.buildings = this.buildings.filter((x) => x.id !== b.id);
        this.log(`⚡ Rayo destruyó ${b.kind}.`);
        this.#refreshVision();
      } else {
        this.log(`⚡ Rayo impactó ${b.kind} (HP ${Math.ceil(b.hp)}).`);
      }
    } else {
      this.damageUnit(hit.ref, dmg * 0.55, '#e0f7fa');
      this.log(`⚡ Rayo cerca de ${hit.ref.name}.`);
    }
  }

  #updateBuildings(dt) {
    for (const b of this.buildings) {
      if (b.floatMsg) {
        b.floatMsg.life -= dt;
        if (b.floatMsg.life <= 0) b.floatMsg = null;
      }

      if (b.busy > 0) {
        b.busy -= dt;
        if (b.busy <= 0) {
          b.busy = 0;
          if (b.queue === 'titanium') {
            const out = this.findDropPoint(b.x, b.y, 52, 0);
            this.items.push({ id: uid('item'), kind: 'titanium', x: out.x, y: out.y });
            this.revealCircle(out.x, out.y, 2);
            this.log('Convertidor: titanio listo (recógelo y llévalo al almacén).');
            this.spawnBurst(b.x, b.y, '#d0d4d8');
            this.#buildingFloat(b, 'Ti listo');
            this.sfx?.('convert');
            this.tutorial?.notify('converted');
            this.missionGuide?.notify('converted');
            b.queue = null;
            // Siguiente mineral en cola
            if ((b.inputQueue || 0) > 0) {
              b.inputQueue -= 1;
              b.busy = CONFIG.convertTime;
              b.queue = 'titanium';
              this.#buildingFloat(b, `Cola ${b.inputQueue}`);
              this.log(`Convertidor: siguiente mineral (${b.inputQueue} en espera).`);
            }
          } else if (b.queue === 'powerCell') {
            const out = this.findDropPoint(b.x, b.y, 48, 0);
            this.items.push({ id: uid('item'), kind: 'powerCell', x: out.x, y: out.y });
            this.log('Planta: celda de energía lista.');
            b.queue = null;
          } else if (b.queue === 'nuclearCell') {
            const out = this.findDropPoint(b.x, b.y, 48, 0);
            this.items.push({ id: uid('item'), kind: 'nuclearCell', x: out.x, y: out.y });
            this.log('Planta nuclear: celda nuclear lista.');
            this.#buildingFloat(b, 'Celda N');
            this.spawnBurst(b.x, b.y, '#c6ff00');
            b.queue = null;
          } else if (b.queue === 'research_shooter') {
            this.researched.add('shooter');
            this.researched.add('healer');
            this.log('Investigación completa: Shooter y Healer desbloqueados.');
            b.queue = null;
          } else if (b.queue === 'research_phazer') {
            this.researched.add('phazer');
            this.log('Investigación completa: Phazer desbloqueado (más daño, menos overheat).');
            b.queue = null;
          } else if (b.queue === 'research_tracks') {
            this.researched.add('tracks');
            this.#applyPropulsionToFleet('tracks');
            this.log('Investigación: orugas — flota más rápida. CBOT: robots nuevos ya salen con orugas.');
            b.queue = null;
          } else if (b.queue === 'research_winged') {
            this.researched.add('winged');
            this.#applyPropulsionToFleet('winged');
            this.log('Investigación: alas — máxima velocidad de flota.');
            b.queue = null;
          } else if (b.queue === 'research_takeoff') {
            this.researched.add('takeoff');
            this.log('Investigación: DESPEGUE listo. Cerca de la nave: takeoff(); (necesitas Ti en almacén).');
            b.queue = null;
          } else if (b.queue === 'exchange_cell') {
            const out = this.findDropPoint(b.x, b.y, 48, 0);
            this.items.push({ id: uid('item'), kind: 'powerCell', x: out.x, y: out.y });
            this.log('Puesto de intercambio: celda lista.');
            this.#buildingFloat(b, 'Celda');
            this.spawnBurst(b.x, b.y, '#ffee58');
            b.queue = null;
          } else if (BOT_STATS[b.queue]) {
            const out = this.findDropPoint(b.x, b.y, 56, 24);
            this.spawnBot(b.queue, out.x, out.y);
            this.log(`Fábrica: nuevo ${BOT_STATS[b.queue].label} listo.`);
            this.#buildingFloat(b, BOT_STATS[b.queue].label);
            this.sfx?.('factory');
            b.queue = null;
          } else {
            b.queue = null;
          }
        }
      }

      if (b.kind === 'derrick') {
        const spot = this.oreSpots.find((s) => s.id === b.spotId);
        if (!spot || spot.amount <= 0) {
          b.extractProgress = 0;
          b.blocked = false;
          continue;
        }
        const cycle =
          spot.kind === 'uraniumOre'
            ? CONFIG.derrickTimeUranium ?? 30
            : CONFIG.derrickTime ?? 10;
        if (b.cooldown == null) b.cooldown = cycle;

        // Barra: avanza solo si la salida está libre (si no, se pausa)
        const outReady = this.findDerrickOutput(b);
        b.blocked = !outReady;

        if (outReady) {
          b.cooldown = (b.cooldown || cycle) - dt;
          if (b.cooldown <= 0) {
            spot.amount -= 1;
            this.items.push({
              id: uid('item'),
              kind: spot.kind || 'titaniumOre',
              x: outReady.x,
              y: outReady.y,
            });
            b.cooldown = cycle;
            this.spawnBurst(outReady.x, outReady.y, '#a1887f');
            this.sfx?.('drop');
            if (spot.amount <= 0) {
              this.log('Derrick: depósito agotado.');
              this.#buildingFloat(b, 'Agotado');
              this.markers = this.markers.filter((m) => m.spotId !== spot.id);
            } else {
              const mk = this.markers.find((m) => m.spotId === spot.id);
              if (mk) mk.amount = spot.amount;
              this.#buildingFloat(b, `Ore · quedan ${spot.amount}`);
            }
          }
        } else if (!b._blockWarn || this.time - b._blockWarn > 4) {
          this.#buildingFloat(b, 'Salida bloqueada');
          b._blockWarn = this.time;
        }

        b.extractProgress = Math.max(0, Math.min(1, 1 - (b.cooldown || 0) / cycle));
      }

      if (b.kind === 'powerStation') {
        const panels = this.#countSolarPanelsNear(b);
        b.panelCount = panels;
        const onEnergy = !!(
          b.spotId && this.oreSpots.some((s) => s.id === b.spotId && s.kind === 'energy')
        );
        b.onEnergySpot = onEnergy;
        const geoBoost = onEnergy ? 0.12 : 0;
        const chargeIn =
          (CONFIG.stationSolarBase ?? 0.015) +
          panels * (CONFIG.stationSolarPerPanel ?? 0.045) +
          geoBoost;
        const maxBat = b.batteryMax ?? CONFIG.stationBatteryMax ?? 5;
        b.battery = Math.min(maxBat, (b.battery ?? maxBat) + chargeIn * dt);

        const rate = CONFIG.stationChargeRate ?? 0.45;
        for (const u of this.units) {
          if (u.kind === 'astronaut' || u.hp <= 0) continue;
          if (dist(u.x, u.y, b.x, b.y) >= 78) continue;
          if (!u.cellSlot) {
            if (!u._noCellWarn || this.time - u._noCellWarn > 6) {
              this.log(`${u.name}: sin celda — no puede cargar. Instala powerCell/nuclearCell.`);
              u._noCellWarn = this.time;
            }
            continue;
          }
          if ((u.energy ?? 1) >= 0.999) continue;
          if ((b.battery ?? 0) <= 0.001) {
            if (!b._emptyWarn || this.time - b._emptyWarn > 5) {
              this.log('Estación sin batería — paneles solares o depósito de energía (cruz verde).');
              b._emptyWarn = this.time;
            }
            continue;
          }
          const need = 1 - (u.energy ?? 0);
          const give = Math.min(need, rate * dt, b.battery);
          u.energy = Math.min(1, (u.energy ?? 0) + give);
          b.battery -= give;
        }
      }

      if (b.kind === 'repairCenter') {
        const range = CONFIG.repairCenterRange ?? 80;
        const rate = CONFIG.repairCenterRate ?? 18;
        for (const u of this.units) {
          if (u.kind === 'astronaut' || u.hp <= 0) continue;
          if (u.hp >= u.maxHp) continue;
          if (dist(u.x, u.y, b.x, b.y) > range) continue;
          u.hp = Math.min(u.maxHp, u.hp + rate * dt);
        }
      }

      if (b.kind === 'houston') {
        b.dropCd = (b.dropCd ?? CONFIG.houstonDropEvery ?? 48) - dt;
        if (b.dropCd <= 0) {
          b.dropCd = CONFIG.houstonDropEvery ?? 48;
          const out = this.findDropPoint(b.x, b.y, 52, 0);
          const kind = Math.random() < 0.55 ? 'titanium' : 'powerCell';
          this.items.push({ id: uid('item'), kind, x: out.x, y: out.y });
          this.#buildingFloat(b, kind === 'titanium' ? 'Supply Ti' : 'Supply ⚡');
          this.log(`Houston: suministro (${kind}) recibido.`);
          this.spawnBurst(out.x, out.y, '#90caf9');
          this.sfx?.('drop');
          this.missionGuide?.notify('houston_drop');
        }
      }
    }
  }

  #updateNests(dt) {
    for (const nest of this.nests) {
      if (nest.hp <= 0) continue;
      if (this.isWorldExplored(nest.x, nest.y)) nest.seen = true;
      const alive = this.aliens.filter((a) => a.nestId === nest.id && a.hp > 0).length;
      nest.cooldown = (nest.cooldown || 0) - dt;
      if (nest.cooldown > 0 || alive >= nest.maxAlive) continue;
      nest.cooldown = nest.spawnEvery;
      const p = this.randomWalkableNear(nest.x, nest.y, {
        minR: 1,
        maxR: 4,
        occupied: this.aliens.map((a) => ({ x: a.x, y: a.y })),
        minDist: this.tileSize * 0.5,
      });
      this.#pushAlien(nest.kind, p.x, p.y, { nestId: nest.id });
      this.spawnBurst(p.x, p.y, '#8d6e63');
      if (nest.seen || this.isWorldVisible(nest.x, nest.y)) {
        this.log(`Nido ${nest.kind}: emerge un alienígena (${alive + 1}/${nest.maxAlive}).`);
      }
    }
    // Nidos destruidos
    for (const nest of this.nests) {
      if (nest.hp > 0 || nest._cleared) continue;
      nest._cleared = true;
      this.log('¡Nido alienígena destruido! Ya no generará más unidades.');
      this.spawnBurst(nest.x, nest.y, '#ff7043');
    }
  }

  #updateAliens(dt) {
    for (const a of this.aliens) {
      if (a.hp <= 0) continue;

      // Reina: spawnea hormigas
      if (a.kind === 'queen') {
        const every = ALIEN_STATS.queen?.spawnEvery ?? 18;
        a.spawnCd = (a.spawnCd ?? every) - dt;
        if (a.spawnCd <= 0) {
          a.spawnCd = every;
          const near = this.aliens.filter((x) => x.kind === 'ant' && x.hp > 0 && x._queenId === a.id)
            .length;
          if (near < 5) {
            const ang = Math.random() * Math.PI * 2;
            const p = this.snapToWalkable(
              a.x + Math.cos(ang) * 40,
              a.y + Math.sin(ang) * 40
            );
            const pup = this.#pushAlien('ant', p.x, p.y);
            pup._queenId = a.id;
            this.spawnBurst(p.x, p.y, '#8d6e63');
          }
        }
      }

      let target = null;
      let bestD = a.kind === 'queen' ? 800 : 640;
      for (const u of this.units) {
        if (u.hp <= 0) continue;
        const d = dist(a.x, a.y, u.x, u.y);
        if (d < bestD) {
          bestD = d;
          target = u;
        }
      }
      if (!target) continue;

      const spd = a.speed ?? CONFIG.alienSpeed;
      const meleeR = a.kind === 'queen' ? 36 : 28;
      if (bestD > meleeR) {
        const next = moveTowards(a.x, a.y, target.x, target.y, spd, dt);
        if (this.isWalkable(next.x, next.y)) {
          a.x = next.x;
          a.y = next.y;
          a.facing = angleTo(a.x, a.y, target.x, target.y);
        }
      } else {
        a.attackCd = (a.attackCd || 0) - dt;
        if (a.attackCd <= 0) {
          this.damageUnit(target, a.damage ?? 8);
          a.attackCd = a.attackInterval ?? 1.1;
        }
      }
    }
    // Chatarra al morir (antes de filtrar)
    for (const a of this.aliens) {
      if (a.hp > 0) continue;
      if (a.kind === 'queen') this._queenKilled = true;
      if (a._scrapDropped) continue;
      a._scrapDropped = true;
      const out = this.findDropPoint(a.x, a.y, 0, 0);
      this.items.push({ id: uid('item'), kind: 'scrap', x: out.x, y: out.y });
      this.log(
        a.kind === 'queen'
          ? '¡Reina caída! Chatarra + titanio.'
          : 'Chatarra caída — el Recycler puede convertirla en titanio (F).'
      );
      if (a.kind === 'queen') {
        this.items.push({ id: uid('item'), kind: 'titanium', x: out.x + 14, y: out.y });
        this.missionGuide?.notify('alien_killed', { kind: 'queen' });
      }
    }
    this.aliens = this.aliens.filter((a) => a.hp > 0);
  }

  #updateProjectiles(dt) {
    for (const p of this.projectiles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      for (const a of this.aliens) {
        if (a.hp <= 0) continue;
        if (dist(p.x, p.y, a.x, a.y) < 20) {
          a.hp -= p.dmg;
          p.life = 0;
          this.spawnBurst(a.x, a.y, '#ffa94d');
          if (a.hp <= 0) {
            this.log(a.kind === 'queen' ? '¡Reina alienígena abatida!' : 'Alienígena eliminado.');
            this.sfx?.('hit');
            if (a.kind === 'queen') this._queenKilled = true;
            this.missionGuide?.notify('alien_killed', { kind: a.kind });
            if (!a._scrapDropped) {
              a._scrapDropped = true;
              const out = this.findDropPoint(a.x, a.y, 0, 0);
              this.items.push({ id: uid('item'), kind: 'scrap', x: out.x, y: out.y });
              if (a.kind === 'queen') {
                this.items.push({
                  id: uid('item'),
                  kind: 'titanium',
                  x: out.x + 12,
                  y: out.y,
                });
              }
            }
          }
          break;
        }
      }
      if (p.life <= 0) continue;
      for (const nest of this.nests) {
        if (nest.hp <= 0) continue;
        if (dist(p.x, p.y, nest.x, nest.y) < 28) {
          nest.hp -= p.dmg;
          p.life = 0;
          this.spawnBurst(nest.x, nest.y, '#ff7043');
          break;
        }
      }
    }
    this.projectiles = this.projectiles.filter((p) => p.life > 0);
  }

  #updateParticles(dt) {
    for (const p of this.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);

    for (const p of this.radarPings) p.life -= dt;
    this.radarPings = this.radarPings.filter((p) => p.life > 0);
  }

  #checkObjective() {
    if (this.tutorial) return; // el tutorial maneja la victoria
    if (!this.objective || this.won) return;
    const o = this.objective;
    let done = false;
    if (o.type === 'build') {
      done = this.buildings.some((b) => b.kind === o.kind);
    } else if (o.type === 'storm_ready') {
      const rod = this.buildings.some((b) => b.kind === 'lightningConductor' && (b.hp ?? 1) > 0);
      done = rod && (this.storm?.survived || 0) >= 1;
    } else if (o.type === 'collect') {
      const n = this.items.filter((i) => i.kind === o.kind).length;
      const carried = this.units.filter((u) => u.carrying?.kind === o.kind).length;
      done = n + carried >= o.count;
    } else if (o.type === 'eliminate') {
      done = this.aliens.length === 0;
    } else if (o.type === 'eliminate_queen') {
      done = !!this._queenKilled;
    } else if (o.type === 'survive') {
      done = this.time >= o.seconds;
    } else if (o.type === 'explore') {
      const total = this.tiles.length * this.tiles[0].length;
      let exp = 0;
      for (const row of this.explored) for (const v of row) if (v) exp += 1;
      done = exp / total >= (o.ratio || 0.25);
    }
    if (done) {
      this.won = true;
      this.winAt = this.time;
      this.log(`Objetivo cumplido: ${o.description} — puedes seguir explorando.`);
    }
  }

  worldSize() {
    return { w: this.w, h: this.h };
  }
}
