/**
 * Intérprete CBOT — todo debe poder automatizarse (aprendizaje de lógica).
 *
 * Movimiento: goto / move / turn / wait / direction
 * Carga: grab / drop / take / install / eject
 * Base: radar / build / destroy / produce / recharge / repair / recycle / heal
 * Combate: aim / fire / shield / thump
 * Condiciones: if (energy…) if (distance…) if (heat…) if (carrying…) if (!carrying)
 * Red: send / receive / message
 * Victoria: takeoff()  (tras research despegue + Ti en almacén)
 * loop { … }
 */
const KNOWN = new Set([
  'wait',
  'message',
  'turn',
  'move',
  'goto',
  'grab',
  'drop',
  'take',
  'fire',
  'aim',
  'sniff',
  'radar',
  'repair',
  'recycle',
  'heal',
  'recharge',
  'shield',
  'thump',
  'build',
  'destroy',
  'direction',
  'send',
  'receive',
  'install',
  'eject',
  'produce',
  'takeoff',
]);

const IF_CMDS = new Set(['ifenergy', 'ifdistance', 'ifheat', 'ifcarrying', 'ifnotcarrying']);

export class CBOTRuntime {
  constructor(bot, world, logFn) {
    this.bot = bot;
    this.world = world;
    this.log = logFn || (() => {});
    this.instructions = [];
    this.ip = 0;
    this.waitLeft = 0;
    this.running = false;
    this.error = null;
    this.state = null;
    this.looping = false;
    this.source = '';
    this.programName = '';
    this.programId = null;
  }

  compile(source) {
    this.instructions = [];
    this.ip = 0;
    this.waitLeft = 0;
    this.error = null;
    this.state = null;
    this.running = false;
    this.looping = false;
    this.source = String(source || '');

    try {
      const cleaned = String(source || '')
        .replace(/\/\/.*$/gm, '')
        .replace(/\/\*[\s\S]*?\*\//g, '');

      this.looping = /loop\s*\{/i.test(cleaned);
      const expanded = this.#expandLoops(cleaned);
      const stmts = this.#splitStatements(expanded)
        .map((s) => s.trim())
        .filter(Boolean);

      const skipped = [];
      for (const stmt of stmts) {
        const parsed = this.#parseStmt(stmt);
        if (!parsed) {
          skipped.push(stmt.slice(0, 40));
          continue;
        }
        if (IF_CMDS.has(parsed.cmd)) {
          this.instructions.push(parsed);
          continue;
        }
        if (!KNOWN.has(parsed.cmd)) {
          skipped.push(parsed.cmd);
          continue;
        }
        this.instructions.push(parsed);
      }
      if (skipped.length) {
        this.log(`CBOT: se ignoraron fragmentos: ${[...new Set(skipped)].join(', ')}`);
      }
      if (!this.instructions.length) {
        this.log('CBOT: no hay instrucciones válidas.');
        return false;
      }
      return true;
    } catch (e) {
      this.error = e.message;
      this.log(`Error CBOT: ${e.message}`);
      return false;
    }
  }

  start(meta = {}) {
    if (!this.instructions.length) {
      this.log('No hay programa que ejecutar.');
      return;
    }
    this.ip = 0;
    this.waitLeft = 0;
    this.state = null;
    this.running = true;
    this.error = null;
    if (meta.name) this.programName = meta.name;
    if (meta.id !== undefined) this.programId = meta.id;
    const label = this.programName ? ` "${this.programName}"` : '';
    this.log(
      `${this.bot.name}: programa${label} iniciado (${this.instructions.length} instr.${this.looping ? ', en bucle' : ''}).`
    );
  }

  stop() {
    this.running = false;
    this.state = null;
    this.log(`${this.bot.name}: programa detenido.`);
  }

  update(dt) {
    if (!this.running || this.error) return;

    if (this.waitLeft > 0) {
      this.waitLeft -= dt;
      return;
    }

    if (this.state) {
      const done = this.#advanceState(dt);
      if (!done) return;
      this.state = null;
      this.ip += 1;
    }

    while (this.running && this.waitLeft <= 0 && !this.state) {
      if (this.ip >= this.instructions.length) {
        if (this.looping) {
          this.ip = 0;
          continue;
        }
        this.running = false;
        this.log(`${this.bot.name}: programa terminado.`);
        return;
      }
      const inst = this.instructions[this.ip];
      let cont = true;
      try {
        cont = this.#exec(inst);
      } catch (e) {
        this.log(`${this.bot.name}: error en ${inst.cmd}: ${e.message}`);
        this.ip += 1;
        continue;
      }
      if (!cont) break;
      this.ip += 1;
    }
  }

  /** Extrae el cuerpo de `loop { … }` respetando llaves anidadas (if { }). */
  #expandLoops(src) {
    let out = '';
    let i = 0;
    const s = String(src);
    const re = /loop\s*\{/gi;
    let m;
    while ((m = re.exec(s))) {
      out += s.slice(i, m.index);
      let depth = 1;
      let j = m.index + m[0].length;
      let inStr = false;
      for (; j < s.length; j++) {
        const ch = s[j];
        if (ch === '"') inStr = !inStr;
        if (inStr) continue;
        if (ch === '{') depth += 1;
        if (ch === '}') {
          depth -= 1;
          if (depth === 0) {
            j += 1;
            break;
          }
        }
      }
      const body = s.slice(m.index + m[0].length, j - 1).trim().replace(/;?\s*$/, '');
      out += body || '';
      i = j;
      re.lastIndex = j;
    }
    out += s.slice(i);
    return out;
  }

  /** Respeta { } para if (energy…) { … } */
  #splitStatements(src) {
    const out = [];
    let cur = '';
    let inStr = false;
    let depth = 0;
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (ch === '"') {
        inStr = !inStr;
        cur += ch;
        continue;
      }
      if (!inStr) {
        if (ch === '{') depth += 1;
        if (ch === '}') depth = Math.max(0, depth - 1);
        if (ch === ';' && depth === 0) {
          out.push(cur);
          cur = '';
          continue;
        }
      }
      cur += ch;
    }
    if (cur.trim()) out.push(cur);
    return out;
  }

  #parseStmt(stmt) {
    const ifEnergy = stmt.match(
      /^if\s*\(\s*energy(?:\s*\(\s*\))?\s*(<=|>=|<|>)\s*([0-9]*\.?[0-9]+)\s*\)\s*\{([\s\S]*)\}\s*$/i
    );
    if (ifEnergy) {
      let value = Number(ifEnergy[2]);
      if (value > 1) value /= 100;
      return {
        cmd: 'ifenergy',
        op: ifEnergy[1],
        value,
        body: this.#parseBody(ifEnergy[3]),
      };
    }

    const ifHeat = stmt.match(
      /^if\s*\(\s*heat(?:\s*\(\s*\))?\s*(<=|>=|<|>)\s*([0-9]*\.?[0-9]+)\s*\)\s*\{([\s\S]*)\}\s*$/i
    );
    if (ifHeat) {
      let value = Number(ifHeat[2]);
      if (value > 1) value /= 100;
      return {
        cmd: 'ifheat',
        op: ifHeat[1],
        value,
        body: this.#parseBody(ifHeat[3]),
      };
    }

    const ifDist = stmt.match(
      /^if\s*\(\s*distance(?:\s*\(\s*\))?\s*(<=|>=|<|>)\s*([0-9]*\.?[0-9]+)\s*\)\s*\{([\s\S]*)\}\s*$/i
    );
    if (ifDist) {
      return {
        cmd: 'ifdistance',
        op: ifDist[1],
        value: Number(ifDist[2]),
        body: this.#parseBody(ifDist[3]),
      };
    }

    const ifNotCarry = stmt.match(
      /^if\s*\(\s*!\s*carrying\s*\)\s*\{([\s\S]*)\}\s*$/i
    );
    if (ifNotCarry) {
      return { cmd: 'ifnotcarrying', body: this.#parseBody(ifNotCarry[1]) };
    }

    const ifCarryEq = stmt.match(
      /^if\s*\(\s*carrying\s*==\s*"([^"]+)"\s*\)\s*\{([\s\S]*)\}\s*$/i
    );
    if (ifCarryEq) {
      return {
        cmd: 'ifcarrying',
        want: ifCarryEq[1],
        body: this.#parseBody(ifCarryEq[2]),
      };
    }

    const ifCarry = stmt.match(/^if\s*\(\s*carrying\s*\)\s*\{([\s\S]*)\}\s*$/i);
    if (ifCarry) {
      return { cmd: 'ifcarrying', want: null, body: this.#parseBody(ifCarry[1]) };
    }

    const m = stmt.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*(?:\((.*)\))?\s*$/s);
    if (!m) return null;
    const cmd = m[1].toLowerCase();
    if (cmd.length < 2 && !KNOWN.has(cmd)) return null;
    const argsRaw = (m[2] || '').trim();
    const args = argsRaw ? this.#splitArgs(argsRaw) : [];
    return { cmd, args };
  }

  #parseBody(bodySrc) {
    const body = [];
    for (const s of this.#splitStatements(String(bodySrc || '').trim())) {
      const t = s.trim();
      if (!t) continue;
      const p = this.#parseStmt(t);
      if (p && (KNOWN.has(p.cmd) || IF_CMDS.has(p.cmd))) body.push(p);
    }
    return body;
  }

  #splitArgs(raw) {
    const args = [];
    let cur = '';
    let inStr = false;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (ch === '"') {
        inStr = !inStr;
        cur += ch;
      } else if (ch === ',' && !inStr) {
        args.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) args.push(cur.trim());
    return args.map((a) => {
      if (a.startsWith('"') && a.endsWith('"')) return a.slice(1, -1);
      const n = Number(a);
      if (!Number.isNaN(n)) return n;
      return a;
    });
  }

  #cmp(left, op, value) {
    if (op === '<') return left < value;
    if (op === '<=') return left <= value;
    if (op === '>') return left > value;
    if (op === '>=') return left >= value;
    return false;
  }

  #energyOk(op, value) {
    return this.#cmp(this.bot.energy ?? 1, op, value);
  }

  #radarDistance() {
    const t = this.bot._radarTarget;
    if (!t || t.x == null) return Infinity;
    return Math.hypot(t.x - this.bot.x, t.y - this.bot.y);
  }

  #startRecharge(threshold = 0.3) {
    const bot = this.bot;
    let thr = Number(threshold);
    if (Number.isNaN(thr)) thr = 0.3;
    if (thr > 1) thr /= 100;

    if ((bot.energy ?? 1) >= thr) {
      return true; // no hace falta
    }

    const station = this.world.findNearestBuilding(bot.x, bot.y, 'powerStation');
    if (!station) {
      this.log(`${bot.name}: no hay Estación de recarga. Construye una.`);
      bot.speech = { text: 'Sin estación', life: 2.5 };
      return true;
    }

    const pct = Math.round((bot.energy ?? 0) * 100);
    this.log(`${bot.name}: batería ${pct}% < ${Math.round(thr * 100)}% → voy a recargar.`);
    bot.speech = { text: `Recarga ${pct}%`, life: 2.8 };
    this.world.gotoWithPath(bot, station.x, station.y);
    this.world.sfx?.('charge');
    this.state = {
      type: 'recharging',
      stationId: station.id,
      until: 0.92,
      timeout: 40,
      arrived: false,
    };
    return false;
  }

  #exec(inst) {
    const { cmd, args } = inst;
    const bot = this.bot;

    switch (cmd) {
      case 'wait':
        this.waitLeft = Math.max(0, Number(args[0]) || 0);
        this.ip += 1;
        return false;
      case 'message': {
        const text = String(args[0] ?? '');
        this.log(`${bot.name}: ${text}`);
        bot.speech = { text, life: 3.2 };
        return true;
      }
      case 'turn': {
        bot.facing += ((Number(args[0]) || 0) * Math.PI) / 180;
        return true;
      }
      case 'move': {
        const d = Number(args[0]) || 0;
        const tx = bot.x + Math.cos(bot.facing) * d;
        const ty = bot.y + Math.sin(bot.facing) * d;
        this.world.gotoWithPath(bot, tx, ty);
        this.state = { type: 'followPath' };
        return false;
      }
      case 'goto': {
        this.world.gotoWithPath(bot, Number(args[0]), Number(args[1]));
        this.state = { type: 'followPath' };
        return false;
      }
      case 'grab':
        this.world.tryGrab(bot, { pierceFog: true });
        return true;
      case 'drop':
        this.world.tryDrop(bot);
        return true;
      case 'take': {
        const ok = this.world.tryTakeFromStorage(bot);
        if (!ok) {
          this.waitLeft = 0.8;
          this.ip += 1;
          return false;
        }
        return true;
      }
      case 'fire':
        this.world.beginShooterAttack(this.bot, { manual: false });
        if (this.bot.wantFire) {
          this.state = { type: 'firing', timeout: 2.5 };
          return false;
        }
        return true;
      case 'aim':
        this.world.tryAim(this.bot);
        return true;
      case 'sniff':
        this.world.trySniff(bot);
        return true;
      case 'repair':
        this.world.tryRepair(bot);
        return true;
      case 'recycle':
        this.world.tryRecycle(bot);
        return true;
      case 'heal':
        this.world.tryHeal(bot);
        return true;
      case 'recharge':
        return this.#startRecharge(args[0] ?? 0.3);
      case 'shield': {
        const arg = args[0];
        const force =
          arg === 1 || arg === 'on' || arg === true
            ? true
            : arg === 0 || arg === 'off' || arg === false
              ? false
              : null;
        this.world.tryShield(bot, force);
        return true;
      }
      case 'thump':
        this.world.tryThump(bot);
        return true;
      case 'build': {
        const kind = String(args[0] || 'converter');
        const ok = this.world.tryBotBuild(bot, kind);
        if (!ok) {
          this.waitLeft = 0.6;
          this.ip += 1;
          return false;
        }
        return true;
      }
      case 'destroy':
        this.world.tryBotDestroy(bot);
        return true;
      case 'install':
        this.world.tryInstallSelf(bot);
        return true;
      case 'eject':
        this.world.tryEjectCell(bot);
        return true;
      case 'produce': {
        const ok = this.world.tryProduce(bot, args[0] || 'grabber');
        if (!ok) {
          this.waitLeft = 0.8;
          this.ip += 1;
          return false;
        }
        return true;
      }
      case 'takeoff':
        this.world.tryTakeoff(bot);
        return true;
      case 'direction': {
        const t = bot._radarTarget;
        if (!t || t.x == null) {
          this.log(`${bot.name}: direction() sin objetivo de radar.`);
          return true;
        }
        bot.facing = Math.atan2(t.y - bot.y, t.x - bot.x);
        bot.speech = { text: 'Dir', life: 1.2 };
        return true;
      }
      case 'send': {
        const channel = args[0] ?? 1;
        const text = String(args[1] ?? 'ping');
        this.world.cbotSend(channel, bot, text);
        return true;
      }
      case 'receive': {
        const channel = args[0] ?? 1;
        const msg = this.world.cbotReceive(channel, bot);
        if (msg) {
          bot._inboxMsg = msg;
          bot.speech = { text: String(msg.text).slice(0, 18), life: 2.5 };
          this.log(`${bot.name}: recibe [${channel}] «${msg.text}» de ${msg.from}`);
          return true;
        }
        this.state = { type: 'receive', channel, timeout: 8 };
        return false;
      }
      case 'ifenergy': {
        if (!this.#energyOk(inst.op, inst.value)) return true;
        if (!inst.body?.length) return true;
        this.state = {
          type: 'body',
          body: inst.body,
          bip: 0,
          waitLeft: 0,
          nested: null,
        };
        return false;
      }
      case 'ifdistance': {
        const d = this.#radarDistance();
        if (!this.#cmp(d, inst.op, inst.value)) return true;
        if (!inst.body?.length) return true;
        this.state = {
          type: 'body',
          body: inst.body,
          bip: 0,
          waitLeft: 0,
          nested: null,
        };
        return false;
      }
      case 'ifheat': {
        const h = this.bot.heat ?? 0;
        if (!this.#cmp(h, inst.op, inst.value)) return true;
        if (!inst.body?.length) return true;
        this.state = {
          type: 'body',
          body: inst.body,
          bip: 0,
          waitLeft: 0,
          nested: null,
        };
        return false;
      }
      case 'ifcarrying': {
        const c = bot.carrying?.kind;
        const ok = inst.want == null ? !!c : c === inst.want;
        if (!ok) return true;
        if (!inst.body?.length) return true;
        this.state = {
          type: 'body',
          body: inst.body,
          bip: 0,
          waitLeft: 0,
          nested: null,
        };
        return false;
      }
      case 'ifnotcarrying': {
        if (bot.carrying) return true;
        if (!inst.body?.length) return true;
        this.state = {
          type: 'body',
          body: inst.body,
          bip: 0,
          waitLeft: 0,
          nested: null,
        };
        return false;
      }
      case 'radar': {
        const kind = String(args[0] || 'titaniumOre');
        // Algunos destinos logísticos no exigen antena (recarga / fábrica / nave)
        const noAntenna = new Set([
          'powerStation',
          'powerstation',
          'recharge',
          'station',
          'botFactory',
          'factory',
          'spaceship',
          'ship',
        ]);
        let target = null;
        if (noAntenna.has(kind)) {
          const map = {
            powerStation: 'powerStation',
            powerstation: 'powerStation',
            recharge: 'powerStation',
            station: 'powerStation',
            botFactory: 'botFactory',
            factory: 'botFactory',
            spaceship: 'spaceship',
            ship: 'spaceship',
          };
          const bKind = map[kind] || kind;
          target = this.world.findNearestBuilding(bot.x, bot.y, bKind);
          if (target) {
            this.log(`${bot.name}: radar → ${bKind}`);
            this.world.gotoWithPath(bot, target.x, target.y);
            this.state = { type: 'followPath' };
            return false;
          }
          this.log(`${bot.name}: no hay ${bKind}.`);
          this.waitLeft = 1.0;
          this.ip += 1;
          return false;
        }
        // Aliases cortos → buildingKinds del world
        const alias = {
          exchange: 'exchangePost',
          intercambio: 'exchangePost',
          cell: 'powerCell',
          powercell: 'powerCell',
          nuclear: 'nuclearCell',
          lab: 'researchCenter',
          research: 'researchCenter',
          tower: 'defenseTower',
          repair: 'repairCenter',
          rod: 'lightningConductor',
          pararrayos: 'lightningConductor',
        };
        const scanKind = alias[kind.toLowerCase()] || kind;
        target = this.world.radarScan(bot, scanKind);
        if (target) {
          bot._radarTarget = target;
          bot._radarDist = Math.hypot(target.x - bot.x, target.y - bot.y);
          const enemy =
            target._radarClass === 'enemy' ||
            target.nestId != null ||
            target.kind === 'ant' ||
            target.kind === 'spider' ||
            target.kind === 'queen' ||
            (this.world.nests || []).some((n) => n.id === target.id);
          if (enemy) {
            bot.combatTargetId = target.id;
            const range = bot.kind === 'phazer' ? 240 : 200;
            const d = Math.hypot(target.x - bot.x, target.y - bot.y);
            if (d > range) {
              const ang = Math.atan2(bot.y - target.y, bot.x - target.x);
              const tx = target.x + Math.cos(ang) * (range * 0.75);
              const ty = target.y + Math.sin(ang) * (range * 0.75);
              this.world.gotoWithPath(bot, tx, ty);
              this.state = { type: 'followPath' };
              return false;
            }
            return true;
          }
          this.world.gotoWithPath(bot, target.x, target.y);
          this.state = { type: 'followPath' };
          return false;
        }
        this.waitLeft = 1.0;
        this.ip += 1;
        return false;
      }
      default:
        this.log(`${bot.name}: comando ignorado (${cmd})`);
        return true;
    }
  }

  #advanceState(dt = 0) {
    if (this.state.type === 'firing') {
      this.state.timeout = (this.state.timeout ?? 2) - dt;
      if (!this.bot.wantFire) return true;
      if (this.state.timeout <= 0) {
        this.bot.wantFire = false;
        return true;
      }
      this.world.beginShooterAttack(this.bot, { manual: false });
      return false;
    }

    if (this.state.type === 'receive') {
      this.state.timeout -= dt;
      const msg = this.world.cbotReceive(this.state.channel, this.bot);
      if (msg) {
        this.bot._inboxMsg = msg;
        this.bot.speech = { text: String(msg.text).slice(0, 18), life: 2.5 };
        this.log(
          `${this.bot.name}: recibe [${this.state.channel}] «${msg.text}» de ${msg.from}`
        );
        return true;
      }
      if (this.state.timeout <= 0) {
        this.log(`${this.bot.name}: receive() timeout — sin mensaje.`);
        return true;
      }
      return false;
    }

    if (this.state.type === 'recharging') {
      this.state.timeout -= dt;
      const station = this.world.buildings.find((b) => b.id === this.state.stationId);
      if (!station || (station.hp ?? 1) <= 0) {
        this.log(`${this.bot.name}: estación perdida — cancelo recarga.`);
        return true;
      }
      const d = Math.hypot(this.bot.x - station.x, this.bot.y - station.y);
      if (d > 90) {
        // Reintentar camino si se desviaron
        if (!this.bot.path?.length) {
          this.world.gotoWithPath(this.bot, station.x, station.y);
        }
      } else {
        this.state.arrived = true;
        this.bot.path = [];
      }
      const e = this.bot.energy ?? 0;
      if (e >= this.state.until) {
        this.log(`${this.bot.name}: batería llena (${Math.round(e * 100)}%). Sigo el programa.`);
        this.bot.speech = { text: 'Cargado', life: 2 };
        this.world.sfx?.('charge');
        return true;
      }
      if (this.state.timeout <= 0) {
        this.log(
          `${this.bot.name}: recarga incompleta (${Math.round(e * 100)}%). Continúo igual.`
        );
        return true;
      }
      return false;
    }

    if (this.state.type === 'body') {
      const st = this.state;
      if (st.waitLeft > 0) {
        st.waitLeft -= dt;
        return false;
      }
      if (st.nested) {
        const prev = this.state;
        this.state = st.nested;
        const done = this.#advanceState(dt);
        if (!done) {
          st.nested = this.state;
          this.state = prev;
          return false;
        }
        st.nested = null;
        this.state = prev;
        st.bip += 1;
      }
      while (st.bip < st.body.length && !st.nested && st.waitLeft <= 0) {
        const inst = st.body[st.bip];
        const prevState = this.state;
        this.state = null;
        // Ejecutar en contexto temporal
        const savedIp = this.ip;
        let cont = true;
        try {
          cont = this.#exec(inst);
        } catch (e) {
          this.log(`${this.bot.name}: error en if: ${e.message}`);
          cont = true;
        }
        if (!cont) {
          // #exec dejó this.state (followPath / recharge / …) o avanzó wait/ip
          if (this.waitLeft > 0) {
            st.waitLeft = this.waitLeft;
            this.waitLeft = 0;
            this.ip = savedIp;
            this.state = prevState;
            st.bip += 1;
            return false;
          }
          if (this.state) {
            st.nested = this.state;
            this.state = prevState;
            return false;
          }
          // wait() avanzó ip — restaurar
          this.ip = savedIp;
          this.state = prevState;
          st.bip += 1;
          return false;
        }
        this.ip = savedIp;
        this.state = prevState;
        st.bip += 1;
      }
      return st.bip >= st.body.length && !st.nested && st.waitLeft <= 0;
    }

    if (this.state.type === 'followPath' || this.state.type === 'goto') {
      return !this.bot.path?.length;
    }
    return true;
  }
}

export const SAMPLE_PROGRAMS = {
  gatherOre: `// Un ciclo: mineral → convertidor → titanio → almacén
message("Recolectando");
radar("titaniumOre");
grab();
radar("converter");
drop();
wait(3.5);
radar("titanium");
grab();
radar("storage");
drop();
message("Guardado");
`,
  patrol: `message("Patrulla");
move(200);
turn(90);
move(200);
turn(90);
move(200);
turn(90);
move(200);
`,
  gatherLoop: `// Loop con auto-recarga si batería < 35%
loop {
  recharge(0.35);
  radar("titaniumOre");
  grab();
  radar("converter");
  drop();
  wait(3.5);
  radar("titanium");
  grab();
  radar("storage");
  drop();
  wait(0.4);
}
`,
  rechargeLoop: `// Solo recarga: si energía < 30% va a la estación
loop {
  if (energy < 0.3) {
    recharge(0.3);
  }
  wait(1);
}
`,
  takeFromStorage: `// Sacar titanio del almacén
radar("storage");
take();
message("Titanio en mano");
`,
  defend: `// Combate + recarga automática
loop {
  recharge(0.25);
  radar("alien");
  aim();
  fire();
  wait(0.5);
}
`,
  sniffLoop: `message("Buscando deposito");
loop {
  recharge(0.3);
  radar("deposit");
  sniff();
  wait(0.5);
}
`,
  repairLoop: `message("Reparando");
loop {
  recharge(0.3);
  repair();
  wait(1.2);
}
`,
  recycleLoop: `loop {
  recharge(0.3);
  radar("titaniumOre");
  recycle();
  wait(0.8);
}
`,
  healLoop: `loop {
  recharge(0.3);
  heal();
  wait(1);
}
`,
  buildLoop: `// Ingeniero: repara y puede construir
loop {
  recharge(0.3);
  repair();
  wait(1);
}
`,
  shieldDefend: `// Combatiente con escudo
loop {
  recharge(0.25);
  shield(on);
  radar("alien");
  aim();
  fire();
  wait(0.5);
}
`,
  thumpLoop: `// Sniffer: thump anti-aliens
loop {
  recharge(0.3);
  thump();
  wait(1.5);
}
`,
  rangeFire: `// Dispara solo si el alien está cerca
loop {
  recharge(0.25);
  radar("alien");
  direction();
  if (distance < 200) {
    aim();
    fire();
  }
  wait(0.4);
}
`,
  sendHelp: `// Avisa a otros robots
send(1, "ayuda");
message("SOS enviado");
`,
  waitSignal: `// Espera mensaje canal 1
receive(1);
message("Señal recibida");
`,
  cellSwap: `// Coger celda del suelo e instalarla
radar("powerCell");
grab();
install();
message("Celda OK");
`,
  exchangeLoop: `// Automatizar Intercambio: Ti → celda → instalar
loop {
  recharge(0.3);
  if (!carrying) {
    radar("storage");
    take();
  }
  if (carrying == "titanium") {
    radar("exchangePost");
    drop();
    wait(2.5);
    radar("powerCell");
    grab();
    install();
  }
  wait(0.5);
}
`,
  houstonLoop: `// Recoger suministros de Houston
loop {
  recharge(0.35);
  radar("houston");
  grab();
  if (carrying == "titanium") {
    radar("storage");
    drop();
  }
  if (carrying == "powerCell") {
    install();
  }
  wait(2);
}
`,
  factoryLoop: `// Llevar Ti a fábrica y producir Grabbers
loop {
  recharge(0.3);
  if (!carrying) {
    radar("storage");
    take();
  }
  if (carrying == "titanium") {
    radar("factory");
    drop();
    produce("grabber");
  }
  wait(1);
}
`,
  huntQueen: `// Cazar Reina con control de overheat
loop {
  recharge(0.3);
  shield(on);
  radar("queen");
  if (heat > 0.75) {
    wait(2);
  }
  if (distance < 240) {
    aim();
    fire();
  }
  wait(0.4);
}
`,
  researchRun: `// Llevar Ti al Lab (research automático en cadena)
loop {
  recharge(0.3);
  if (!carrying) {
    radar("storage");
    take();
  }
  if (carrying == "titanium") {
    radar("lab");
    drop();
    wait(6);
  }
  wait(0.5);
}
`,
  takeoffRun: `// Tras research takeoff + Ti en almacén
radar("spaceship");
takeoff();
`,
  fullColony: `// Ciclo colonia: mineral → Ti → almacén (base de todo lo demás)
loop {
  recharge(0.35);
  if (energy < 0.25) {
    recharge(0.3);
  }
  if (!carrying) {
    radar("titaniumOre");
    grab();
  }
  if (carrying == "titaniumOre") {
    radar("converter");
    drop();
    wait(3.5);
  }
  if (!carrying) {
    radar("titanium");
    grab();
  }
  if (carrying == "titanium") {
    radar("storage");
    drop();
  }
  wait(0.3);
}
`,
  scaffoldMessage: `// Escribe debajo y pulsa EJECUTAR
message("Hola colonia");
wait(1);
`,
  scaffoldRadar: `// Busca mineral y agárralo
radar("titaniumOre");
grab();
`,
  scaffoldLoop: `// Paso 12: ciclo + recarga automática
loop {
  recharge(0.35);
  radar("titaniumOre");
  grab();
  radar("converter");
  drop();
  wait(3.5);
  radar("titanium");
  grab();
  radar("storage");
  drop();
  wait(0.4);
}
`,
};
