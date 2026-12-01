import { AssetManager } from './assets/AssetManager.js';
import { World } from './world/World.js';
import { Renderer } from './render/Renderer.js';
import { UI } from './ui/UI.js';
import { KEYS, CONFIG } from './config.js';
import { SAMPLE_PROGRAMS } from './scripting/CBOT.js';
import { Tutorial } from './tutorial/Tutorial.js';
import { Tooltip } from './ui/Tooltip.js';
import { ProgramLibrary } from './scripting/ProgramLibrary.js';
import {
  MissionGuide,
  MISSION02_STEPS,
  MISSION03_STEPS,
  MISSION04_STEPS,
} from './mission/MissionGuide.js';
import { AudioManager } from './audio/AudioManager.js';

const LEVELS = {
  tutorial: 'levels/tutorial.json',
  mission02: 'levels/mission02.json',
  mission03: 'levels/mission03.json',
  mission04: 'levels/mission04.json',
  freeplay: 'levels/freeplay.json',
};

export class Game {
  constructor(canvas, uiRoot) {
    this.canvas = canvas;
    this.assets = new AssetManager();
    this.renderer = new Renderer(canvas, this.assets);
    this.ui = new UI(uiRoot, this);
    this.world = new World(this.assets, (m) => this.ui.log(m));
    this.tooltip = null;
    this.tutorial = null;
    this.programs = new ProgramLibrary();
    this.audio = new AudioManager();
    this.playing = false;
    this.input = this.#createInput();
    this.last = 0;
    this.running = false;
  }

  async start() {
    await this.assets.load('assets/manifest.json');
    this.world.sfx = (name) => this.audio.play(name);
    this.ui.showMenu();
    this.renderer.resize();
    const wrap = this.canvas.parentElement;
    this.tooltip = new Tooltip(wrap);
    window.addEventListener('resize', () => this.renderer.resize());
    this.#bindCanvas();
    // Desbloquear audio en el primer gesto del usuario
    const unlock = () => {
      this.audio.unlock();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame((t) => this.#frame(t));
  }

  async loadLevel(id) {
    const path = LEVELS[id];
    if (!path) return;
    const level = await (await fetch(path)).json();
    this.tutorial = null;
    this.missionGuide = null;
    this.world.loadLevel(level);
    this.ui.hideMenu();
    this.ui.setBriefing(level.briefing);
    this.ui.root.querySelector('#coach')?.classList.add('hidden');
    if (level.tutorial) {
      this.tutorial = new Tutorial(this.world, this.ui);
      this.tutorial.start();
    } else if (level.guide === 'mission02') {
      this.missionGuide = new MissionGuide(this.world, this.ui, MISSION02_STEPS);
      this.missionGuide.start();
      this.ui.root.querySelector('#objective').textContent =
        level.objective?.description || 'Misión 2';
    } else if (level.guide === 'mission03') {
      this.missionGuide = new MissionGuide(this.world, this.ui, MISSION03_STEPS);
      this.missionGuide.start();
      this.ui.root.querySelector('#objective').textContent =
        level.objective?.description || 'Misión 3';
    } else if (level.guide === 'mission04') {
      this.missionGuide = new MissionGuide(this.world, this.ui, MISSION04_STEPS);
      this.missionGuide.start();
      this.ui.root.querySelector('#objective').textContent =
        level.objective?.description || 'Misión 4';
    } else {
      this.ui.root.querySelector('#coach')?.classList.add('hidden');
      if (level.objective) {
        this.ui.root.querySelector('#objective').textContent = `Objetivo: ${level.objective.description}`;
      } else {
        this.ui.root.querySelector('#objective').textContent = 'Juego libre';
      }
    }
    this.playing = true;
    this.ui.log(`Nivel: ${level.name || id}`);
    this.tooltip?.clear();
    this.audio.play('menu');
    this.audio.startMusic();
  }

  pauseToMenu() {
    this.playing = false;
    this.world.buildMode = null;
    this.ui.hideProgram();
    this.tooltip?.clear();
    this.audio.stopMusic();
  }

  #createInput() {
    const state = {
      up: false,
      down: false,
      left: false,
      right: false,
      actionPressed: false,
      dropPressed: false,
      firePressed: false,
      keys: new Set(),
    };

    const setKey = (key, down) => {
      const k = key.toLowerCase();
      if (down) state.keys.add(k);
      else state.keys.delete(k);
      state.up = KEYS.up.some((x) => state.keys.has(x));
      state.down = KEYS.down.some((x) => state.keys.has(x));
      state.left = KEYS.left.some((x) => state.keys.has(x));
      state.right = KEYS.right.some((x) => state.keys.has(x));
    };

    window.addEventListener('keydown', (e) => {
      if (this.ui.inMenu) return;
      if (this.ui.isProgramOpen()) {
        if (e.key === 'Escape') this.ui.hideProgram();
        return;
      }
      const k = e.key.toLowerCase();
      if (k === 'tab') e.preventDefault();
      setKey(e.key, true);

      if (KEYS.action.includes(k)) state.actionPressed = true;
      if (KEYS.drop.includes(k)) state.dropPressed = true;
      if (k === 'f') state.firePressed = true;
      if (k === 'r') {
        const u = this.world.selected;
        if (u) {
          // Sniffer / guía de depósitos → bajo tierra; Grabber y resto → mineral en superficie
          const kind =
            u.kind === 'sniffer' || this.missionGuide ? 'deposit' : 'titaniumOre';
          this.world.radarScan(u, kind);
          this.audio.play('radar');
        }
      }
      if (KEYS.selectNext.includes(k)) {
        this.world.selectNext();
        this.renderer.resumeFollow();
        this.audio.play('select');
      }
      if (KEYS.program.includes(k)) {
        e.preventDefault();
        this.openProgramEditor();
      }
      if (k === 'escape') {
        if (this.world.buildMode) this.world.buildMode = null;
        else {
          this.ui.showMenu();
          this.pauseToMenu();
        }
      }
    });

    window.addEventListener('keyup', (e) => setKey(e.key, false));
    return state;
  }

  #bindCanvas() {
    this.canvas.addEventListener('mousemove', (e) => {
      if (!this.playing) {
        this.tooltip?.clear();
        return;
      }
      const rect = this.canvas.getBoundingClientRect();
      const sx = ((e.clientX - rect.left) / rect.width) * this.canvas.width;
      const sy = ((e.clientY - rect.top) / rect.height) * this.canvas.height;
      const w = this.renderer.screenToWorld(sx, sy);
      this.world._ghost = w;
      const wrap = this.canvas.parentElement.getBoundingClientRect();
      this.tooltip?.onMove(
        e.clientX - wrap.left,
        e.clientY - wrap.top,
        this.world,
        this.assets,
        w.x,
        w.y
      );
    });

    this.canvas.addEventListener('mouseleave', () => this.tooltip?.clear());

    this.canvas.addEventListener('click', (e) => {
      if (!this.playing || this.ui.inMenu) return;
      const rect = this.canvas.getBoundingClientRect();
      const sx = ((e.clientX - rect.left) / rect.width) * this.canvas.width;
      const sy = ((e.clientY - rect.top) / rect.height) * this.canvas.height;

      const mini = this.renderer.hitMinimap(sx, sy, this.world);
      if (mini) {
        this.renderer.panTo(mini.x, mini.y, this.world);
        this.ui.log('Cámara → sector del minimapa (Tab / clic unidad para seguir).');
        return;
      }

      const w = this.renderer.screenToWorld(sx, sy);
      if (this.world.buildMode) this.world.placeBuilding(w.x, w.y);
      else {
        const hit = this.world.selectAt(w.x, w.y);
        if (hit?.type === 'unit') this.renderer.resumeFollow();
      }
    });

    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.world.buildMode = null;
    });
  }

  openProgramEditor() {
    const unit = this.world.selected;
    let bot = unit;
    if (!bot || bot.kind === 'astronaut') {
      bot = this.world.units.find((u) => u.cbot && u.hp > 0);
      if (!bot) {
        this.ui.log('No hay robots para programar.');
        return;
      }
      this.world.selectedId = bot.id;
    }
    let starter = '';
    const scaffoldKey = this.tutorial?.getScaffold?.();
    if (scaffoldKey && SAMPLE_PROGRAMS[scaffoldKey]) {
      starter = SAMPLE_PROGRAMS[scaffoldKey];
    } else if (bot.cbot?.source) {
      starter = bot.cbot.source;
    } else {
      starter =
        '// Comandos: radar("tipo"); grab(); drop(); take(); wait(s); loop { }\nmessage("Listo");\n';
    }
    this.ui.showProgram(bot, starter);
  }

  compileProgram(source) {
    const unit = this.world.selected;
    if (!unit?.cbot) {
      this.ui.log('Selecciona un robot.');
      return false;
    }
    return unit.cbot.compile(source);
  }

  runProgram(source, meta = {}) {
    const unit = this.world.selected;
    if (!unit?.cbot) {
      this.ui.log('Selecciona un robot (Tab).');
      return;
    }
    if (this.compileProgram(source)) {
      const name =
        meta.name ||
        this.ui.root.querySelector('#prog-name')?.value?.trim() ||
        'sin nombre';
      unit.cbot.start({ name, id: meta.id ?? null });
      this.world.tutorial?.notify('program_start', { source });
      this.ui.hideProgram();
    }
  }

  stopProgram() {
    this.world.selected?.cbot?.stop();
  }

  queueFactory(botKind) {
    let factory =
      this.world.selectedBuilding?.kind === 'botFactory'
        ? this.world.selectedBuilding
        : this.world.buildings.find((b) => b.kind === 'botFactory' && (b.hp ?? 1) > 0);
    if (!factory) {
      this.ui.log('Necesitas una Fábrica de bots.');
      return;
    }
    this.world.selectedBuildingId = factory.id;
    if (factory.busy > 0 || factory.queue) {
      this.ui.log('La fábrica está ocupada.');
      return;
    }
    if (!this.world.researched.has(botKind)) {
      this.ui.log(
        botKind === 'shooter' || botKind === 'healer' || botKind === 'phazer'
          ? `Investiga ${botKind} en el Laboratorio (suelta titanio; Phazer = 2º research).`
          : `${botKind} no está desbloqueado.`
      );
      return;
    }
    const inv = factory.inventory || 0;
    if (inv < 1) {
      this.ui.log(
        `Fábrica sin titanio en inventario (0/${factory.inventoryMax || 10}). Lleva Ti con E — no fabrica solo.`
      );
      return;
    }
    factory.inventory -= 1;
    factory.busy = CONFIG.factoryTime ?? 4;
    factory.queue = botKind;
    factory.floatMsg = { text: `→ ${botKind}`, life: 2.4 };
    this.ui.log(
      `Fábrica: produciendo ${botKind}… (inventario ${factory.inventory}/${factory.inventoryMax || 10})`
    );
    this.audio.play('ui');
  }

  #frame(now) {
    if (!this.running) return;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;

    if (this.playing && !this.ui.inMenu && !this.ui.isProgramOpen()) {
      this.world.update(dt, this.input);
    }

    this.input.actionPressed = false;
    this.input.dropPressed = false;
    this.input.firePressed = false;

    if (this.playing && this.world.player) {
      const follow = this.world.selected || this.world.player;
      this.renderer.follow(follow, this.world, dt);
      this.renderer.render(this.world);
      this.ui.update(this.world, this.assets);
    } else {
      const ctx = this.renderer.ctx;
      ctx.fillStyle = '#070b14';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }

    requestAnimationFrame((t) => this.#frame(t));
  }
}
