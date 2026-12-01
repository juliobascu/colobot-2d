import { analyzeLoopProgram } from '../scripting/ProgramLibrary.js';

/**
 * Tutorial guiado desde cero: nave → convertidor → fábrica → robots → CBOT.
 */
export const TUTORIAL_STEPS = [
  {
    id: 'move',
    title: '1. Mover al astronauta',
    text: 'Usa WASD. Llega a la marca azul. Empiezas solo con la nave (sin robots).',
    highlight: 'move',
    unlockBuild: [],
  },
  {
    id: 'grab_titanium',
    title: '2. Recoger titanio',
    text: 'Hay 1 lingote cerca de la nave. Acércate y pulsa E.',
    highlight: 'grab',
    unlockBuild: [],
  },
  {
    id: 'build_converter',
    title: '3. Convertidor',
    text: 'BUILD → Convertidor (cuesta ese 1 Ti). Colócalo cerca de la nave.',
    highlight: 'build',
    unlockBuild: ['converter'],
  },
  {
    id: 'convert_ore',
    title: '4. Convertir mineral',
    text: 'Recoge mineral marrón (E), suéltalo en el Convertidor. Espera el lingote. Convierte varios: los necesitarás.',
    highlight: 'convert',
    unlockBuild: ['converter'],
  },
  {
    id: 'build_storage',
    title: '5. Zona de almacén',
    text: 'Construye Zona de almacén (gratis). Suélta titanio (E). Para sacar: vacío + E cerca.',
    highlight: 'storage',
    unlockBuild: ['converter', 'storagePad'],
  },
  {
    id: 'build_factory',
    title: '6. Fábrica + Grabber',
    text: 'Construye Fábrica (2 Ti). Deja 1 Ti junto a ella y pulsa + GRABBER. Así fabricas tu primer robot.',
    highlight: 'factory',
    unlockBuild: ['converter', 'storagePad', 'botFactory'],
  },
  {
    id: 'build_radar',
    title: '7. Estación de radar',
    text: 'Construye Estación de radar (1 Ti). Sin ella, R no funciona.',
    highlight: 'radar',
    unlockBuild: ['converter', 'storagePad', 'botFactory', 'radarStation'],
  },
  {
    id: 'use_radar',
    title: '8. Usar el radar',
    text: 'Con la estación construida, pulsa R. Verás un ping (también en el minimapa).',
    highlight: 'radar_ping',
    unlockBuild: ['converter', 'storagePad', 'botFactory', 'radarStation'],
  },
  {
    id: 'build_power',
    title: '9. Energía',
    text: 'Construye Estación de recarga o Planta de energía. Los robots gastan PWR al moverse.',
    highlight: 'energy',
    unlockBuild: ['converter', 'storagePad', 'botFactory', 'radarStation', 'powerPlant', 'powerStation', 'solarPanel'],
  },
  {
    id: 'select_bot',
    title: '10. Seleccionar robot',
    text: 'Tab hasta el Grabber (borde cyan).',
    highlight: 'select',
    unlockBuild: ['converter', 'storagePad', 'botFactory', 'radarStation', 'powerPlant', 'powerStation', 'solarPanel'],
  },
  {
    id: 'cbot_message',
    title: '11. CBOT: message y wait',
    text: 'Con el Grabber seleccionado, P. Escribe message("Hola"); wait(1); y EJECUTAR.',
    highlight: 'program',
    unlockBuild: ['converter', 'storagePad', 'botFactory', 'radarStation', 'powerPlant', 'powerStation', 'solarPanel'],
    scaffold: 'scaffoldMessage',
  },
  {
    id: 'cbot_radar',
    title: '12. CBOT: radar + grab',
    text: 'P otra vez: radar("titaniumOre"); grab(); (hace falta la Estación de radar).',
    highlight: 'program',
    unlockBuild: ['converter', 'storagePad', 'botFactory', 'radarStation', 'powerPlant', 'powerStation', 'solarPanel'],
    scaffold: 'scaffoldRadar',
  },
  {
    id: 'cbot_loop',
    title: '13. CBOT: loop completo',
    text: 'loop con titaniumOre → converter → wait → titanium → storage. Plantilla o Ej. loop.',
    highlight: 'program',
    unlockBuild: ['converter', 'storagePad', 'botFactory', 'radarStation', 'powerPlant', 'powerStation', 'solarPanel'],
    scaffold: 'scaffoldLoop',
  },
  {
    id: 'defense',
    title: '14. Defensa',
    text: 'Construye Torre de defensa cerca de la base (los aliens están lejos al inicio).',
    highlight: 'defense',
    unlockBuild: [
      'converter',
      'storagePad',
      'botFactory',
      'radarStation',
      'powerPlant',
      'powerStation',
      'solarPanel',
      'defenseTower',
    ],
  },
  {
    id: 'automate',
    title: '15. Automatización',
    text: 'Grabber con loop + torre activa. ¡Base lista!',
    highlight: 'automate',
    unlockBuild: [
      'converter',
      'storagePad',
      'botFactory',
      'radarStation',
      'powerPlant',
      'powerStation',
      'solarPanel',
      'defenseTower',
      'derrick',
      'researchCenter',
      'repairCenter',
      'nuclearPlant',
      'lightningConductor',
      'exchangePost',
      'vault',
      'houston',
      'storageCrate',
    ],
  },
];

export class Tutorial {
  constructor(world, ui) {
    this.world = world;
    this.ui = ui;
    this.index = 0;
    this.done = false;
    this.marker = null;
    this.flags = {
      moved: false,
      builtConverter: false,
      converted: false,
      builtStorage: false,
      stored: false,
      tookStorage: false,
      builtFactory: false,
      builtGrabber: false,
      builtRadar: false,
      usedRadar: false,
      builtPower: false,
      recharged: false,
      cbotMessage: false,
      cbotRadar: false,
      cbotLoop: false,
      builtTower: false,
    };
    this.startPos = null;
  }

  start() {
    this.index = 0;
    this.done = false;
    this.startPos = { x: this.world.player.x, y: this.world.player.y };
    this.marker = {
      x: this.world.player.x + this.world.tileSize * 3,
      y: this.world.player.y,
    };
    this.world.tutorialUnlocks = new Set(TUTORIAL_STEPS[0].unlockBuild);
    this.world.tutorial = this;
    this.#applyStep();
  }

  get step() {
    return TUTORIAL_STEPS[this.index] || null;
  }

  getScaffold() {
    return this.step?.scaffold || null;
  }

  notify(event, data = {}) {
    if (this.done) return;
    switch (event) {
      case 'radar':
        this.flags.usedRadar = true;
        break;
      case 'built':
        if (data.kind === 'converter') this.flags.builtConverter = true;
        if (data.kind === 'storagePad' || data.kind === 'storageCrate') this.flags.builtStorage = true;
        if (data.kind === 'botFactory') this.flags.builtFactory = true;
        if (data.kind === 'radarStation') this.flags.builtRadar = true;
        if (data.kind === 'powerPlant' || data.kind === 'powerStation') this.flags.builtPower = true;
        if (data.kind === 'defenseTower') this.flags.builtTower = true;
        break;
      case 'converted':
        this.flags.converted = true;
        break;
      case 'stored':
        this.flags.stored = true;
        break;
      case 'took_storage':
        this.flags.tookStorage = true;
        break;
      case 'bot_spawned':
        if (data.kind === 'grabber') this.flags.builtGrabber = true;
        break;
      case 'recharge':
        this.flags.recharged = true;
        break;
      case 'program_start':
        this.#onProgramStart(data.source || '');
        break;
      default:
        break;
    }
  }

  #onProgramStart(source) {
    const src = String(source).toLowerCase();
    const id = this.step?.id;
    if (id === 'cbot_message' && src.includes('message')) {
      this.flags.cbotMessage = true;
    }
    if (id === 'cbot_radar' && src.includes('radar') && src.includes('grab')) {
      this.flags.cbotRadar = true;
    }
    if (id === 'cbot_loop') {
      const { ok, missing } = analyzeLoopProgram(source);
      if (ok) {
        this.flags.cbotLoop = true;
        this.ui.log('Tutorial: loop válido — paso OK.');
      } else {
        this.ui.log(`Paso loop incompleto. Falta: ${missing.join(', ')}`);
      }
    }
  }

  update() {
    if (this.done || !this.step) return;
    const id = this.step.id;
    const p = this.world.player;
    const sel = this.world.selected;

    if (id === 'move') {
      if (this.marker && Math.hypot(p.x - this.marker.x, p.y - this.marker.y) < 36) {
        this.flags.moved = true;
        this.#advance();
      }
      return;
    }
    if (id === 'grab_titanium' && p.carrying?.kind === 'titanium') {
      this.#advance();
      return;
    }
    if (id === 'build_converter' && this.flags.builtConverter) {
      this.#advance();
      return;
    }
    if (id === 'convert_ore' && this.flags.converted) {
      this.#advance();
      return;
    }
    if (id === 'build_storage') {
      if (this.flags.builtStorage && this.flags.stored && this.flags.tookStorage) this.#advance();
      return;
    }
    if (id === 'build_factory') {
      if (this.world.buildings.some((b) => b.kind === 'botFactory')) this.flags.builtFactory = true;
      if (this.world.units.some((u) => u.kind === 'grabber')) this.flags.builtGrabber = true;
      if (this.flags.builtFactory && this.flags.builtGrabber) this.#advance();
      return;
    }
    if (id === 'build_radar' && (this.flags.builtRadar || this.world.hasRadarStation())) {
      this.#advance();
      return;
    }
    if (id === 'use_radar' && this.flags.usedRadar) {
      this.#advance();
      return;
    }
    if (id === 'build_power') {
      if (
        this.flags.builtPower ||
        this.world.buildings.some((b) => b.kind === 'powerPlant' || b.kind === 'powerStation')
      ) {
        this.#advance();
      }
      return;
    }
    if (id === 'select_bot' && sel?.kind === 'grabber') {
      this.#advance();
      return;
    }
    if (id === 'cbot_message' && this.flags.cbotMessage) {
      this.#advance();
      return;
    }
    if (id === 'cbot_radar' && this.flags.cbotRadar) {
      this.#advance();
      return;
    }
    if (id === 'cbot_loop' && this.flags.cbotLoop) {
      const bot = this.world.units.find((u) => u.cbot?.looping && (u.cbot.running || u.cbot.source));
      if (bot) this.#advance();
      return;
    }
    if (id === 'defense' && this.flags.builtTower) {
      this.#advance();
      return;
    }
    if (id === 'automate') {
      const botRun = this.world.units.some((u) => u.kind === 'grabber' && u.cbot?.running);
      const tower = this.world.buildings.some((b) => b.kind === 'defenseTower');
      if (botRun && tower) {
        this.done = true;
        this.world.won = true;
        this.world.winAt = this.world.time;
        this.ui.log('Tutorial completado.');
        this.ui.setTutorialComplete();
      }
    }
  }

  #advance() {
    this.index += 1;
    if (this.index >= TUTORIAL_STEPS.length) {
      this.done = true;
      return;
    }
    this.#applyStep();
  }

  #applyStep() {
    const step = this.step;
    this.world.tutorialUnlocks = new Set(step.unlockBuild);
    this.marker = step.id === 'move' ? this.marker : null;
    this.ui.setTutorialStep(step, this.index + 1, TUTORIAL_STEPS.length);
    this.ui.log(`Tutorial: ${step.title}`);
  }
}
