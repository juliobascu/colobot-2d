/**
 * Guía misión 2 — progresión desde cero.
 * R/radar() requiere Estación de radar; F Sniffer = olfato local.
 */
export const MISSION02_STEPS = [
  {
    id: 'build_converter',
    title: '1. Convertidor',
    text: 'Empiezas solo con la nave. Recoge el titanio (E) → BUILD → Convertidor → colócalo cerca.',
  },
  {
    id: 'convert_ore',
    title: '2. Convierte mineral',
    text: 'Hay mineral cerca. Recógelo (E), suéltalo en el Convertidor (E). Espera el lingote. Repite para juntar titanio.',
  },
  {
    id: 'build_factory',
    title: '3. Fábrica + Sniffer',
    text: 'Con 2 Ti construye Fábrica de bots. Pon 1 Ti junto a ella y pulsa + SNIFFER. Sin robots al inicio: ¡hay que fabricarlos!',
  },
  {
    id: 'build_radar',
    title: '4. Estación de radar',
    text: 'Construye Estación de radar (1 Ti). Sin ella R no funciona.',
  },
  {
    id: 'select_sniffer',
    title: '5. Selecciona el Sniffer',
    text: 'Tab hasta el Sniffer. El astronauta no olfatea.',
  },
  {
    id: 'radar_deposit',
    title: '6. R — escanear depósito',
    text: 'Con radar construido y Sniffer seleccionado, pulsa R. Sigue el ping en el mapa/minimapa.',
  },
  {
    id: 'sniff_mark',
    title: '7. F — cruz roja',
    text: 'Cerca del ping, F. Aparece la cruz roja. Si dice señal débil, acércate más.',
  },
  {
    id: 'build_derrick',
    title: '8. Derrick',
    text: 'Tab → Astronauta → Torre de extracción → clic SOBRE la cruz roja.',
  },
];

/** Misión 3 — tormentas y pararrayos */
export const MISSION03_STEPS = [
  {
    id: 'm3_base',
    title: '1. Base rápida',
    text: 'Convertidor + Fábrica. Hay Ti y mineral extra cerca. También una celda de repuesto en el suelo.',
  },
  {
    id: 'm3_power',
    title: '2. Energía',
    text: 'Planta de celdas o Estación de recarga. Los robots necesitan celda en el slot (CELL en el HUD).',
  },
  {
    id: 'm3_defense',
    title: '3. Defensa',
    text: 'Torre de defensa o Laboratorio → Shooter. Hay un nido lejos.',
  },
  {
    id: 'm3_rod',
    title: '4. Pararrayos',
    text: 'BUILD → Pararrayos cerca de la base. Protege edificios y robots en su radio.',
  },
  {
    id: 'm3_storm',
    title: '5. Sobrevive la tormenta',
    text: 'Espera la tormenta (aviso ⚡). Con el pararrayos, los rayos no deberían destruir tu base.',
  },
];

/** Misión 4 — Reina */
export const MISSION04_STEPS = [
  {
    id: 'm4_base',
    title: '1. Infraestructura',
    text: 'Convertidor + Fábrica + Laboratorio. Hay Ti extra cerca.',
  },
  {
    id: 'm4_support',
    title: '2. Logística',
    text: 'Construye Houston (suministros) o Intercambio (Ti→celda). Opcional: Bóveda / Pararrayos.',
  },
  {
    id: 'm4_army',
    title: '3. Ejército',
    text: 'Laboratorio → Shooter (1 Ti). Segundo Ti → Phazer. Fabrica combatientes.',
  },
  {
    id: 'm4_hunt',
    title: '4. Caza a la Reina',
    text: 'radar("queen") o explora el este. Cuidado: spawnea hormigas. Overheat si disparas sin parar.',
  },
];

export class MissionGuide {
  constructor(world, ui, steps, onComplete = null) {
    this.world = world;
    this.ui = ui;
    this.steps = steps;
    this.index = 0;
    this.done = false;
    this.onComplete = onComplete;
    this.flags = {
      builtConverter: false,
      converted: false,
      builtFactory: false,
      builtSniffer: false,
      builtRadar: false,
      selectedSniffer: false,
      usedDepositRadar: false,
      marked: false,
      builtDerrick: false,
      builtPower: false,
      builtDefense: false,
      builtRod: false,
      stormSurvived: false,
      builtHoustonOrExchange: false,
      hasArmy: false,
      queenKilled: false,
    };
  }

  start() {
    this.index = 0;
    this.done = false;
    this.world.missionGuide = this;
    this.#apply();
  }

  get step() {
    return this.steps[this.index] || null;
  }

  notify(event, data = {}) {
    if (this.done) return;
    if (event === 'built' && data.kind === 'converter') this.flags.builtConverter = true;
    if (event === 'converted') this.flags.converted = true;
    if (event === 'built' && data.kind === 'botFactory') this.flags.builtFactory = true;
    if (event === 'built' && data.kind === 'radarStation') this.flags.builtRadar = true;
    if (event === 'bot_spawned' && data.kind === 'sniffer') this.flags.builtSniffer = true;
    if (event === 'radar_deposit') this.flags.usedDepositRadar = true;
    if (event === 'sniff_mark') this.flags.marked = true;
    if (event === 'built' && data.kind === 'derrick') this.flags.builtDerrick = true;
    if (
      event === 'built' &&
      (data.kind === 'powerPlant' || data.kind === 'powerStation')
    ) {
      this.flags.builtPower = true;
    }
    if (
      event === 'built' &&
      (data.kind === 'defenseTower' || data.kind === 'researchCenter')
    ) {
      this.flags.builtDefense = true;
    }
    if (event === 'built' && data.kind === 'lightningConductor') this.flags.builtRod = true;
    if (event === 'bot_spawned' && data.kind === 'shooter') this.flags.builtDefense = true;
    if (event === 'storm_survived') this.flags.stormSurvived = true;
    if (
      event === 'built' &&
      (data.kind === 'houston' || data.kind === 'exchangePost')
    ) {
      this.flags.builtHoustonOrExchange = true;
    }
    if (event === 'alien_killed' && data.kind === 'queen') this.flags.queenKilled = true;
    if (
      event === 'bot_spawned' &&
      (data.kind === 'shooter' || data.kind === 'phazer')
    ) {
      this.flags.hasArmy = true;
    }
  }

  update() {
    if (this.done || !this.step) return;
    const id = this.step.id;
    const sel = this.world.selected;

    // —— Misión 04 ——
    if (id === 'm4_base') {
      const ok =
        this.world.buildings.some((b) => b.kind === 'converter') &&
        this.world.buildings.some((b) => b.kind === 'botFactory') &&
        this.world.buildings.some((b) => b.kind === 'researchCenter');
      if (ok) this.#advance();
      return;
    }
    if (id === 'm4_support') {
      if (
        this.flags.builtHoustonOrExchange ||
        this.world.buildings.some(
          (b) => b.kind === 'houston' || b.kind === 'exchangePost'
        )
      ) {
        this.#advance();
      }
      return;
    }
    if (id === 'm4_army') {
      if (
        this.flags.hasArmy ||
        this.world.units.some(
          (u) => (u.kind === 'shooter' || u.kind === 'phazer') && u.hp > 0
        )
      ) {
        this.#advance();
      }
      return;
    }
    if (id === 'm4_hunt') {
      if (this.flags.queenKilled || this.world._queenKilled) {
        this.done = true;
        this.ui.log('Misión 4: ¡Reina eliminada!');
        const coach = this.ui.root.querySelector('#coach');
        if (coach) {
          coach.classList.remove('hidden');
          coach.classList.add('done');
          this.ui.root.querySelector('#coach-step').textContent = 'LISTO';
          this.ui.root.querySelector('#coach-title').textContent = 'Amenaza neutralizada';
          this.ui.root.querySelector('#coach-text').textContent =
            'La Reina ha caído. En libre pueden aparecer más amenazas.';
          this.ui.root.querySelector('#coach-bar').style.width = '100%';
        }
        this.onComplete?.();
      }
      return;
    }

    // —— Misión 03 ——
    if (id === 'm3_base') {
      const factory = this.world.buildings.some((b) => b.kind === 'botFactory');
      const conv = this.world.buildings.some((b) => b.kind === 'converter');
      if (factory && conv) this.#advance();
      return;
    }
    if (id === 'm3_power') {
      if (
        this.flags.builtPower ||
        this.world.buildings.some(
          (b) => b.kind === 'powerPlant' || b.kind === 'powerStation'
        )
      ) {
        this.#advance();
      }
      return;
    }
    if (id === 'm3_defense') {
      if (
        this.flags.builtDefense ||
        this.world.buildings.some((b) => b.kind === 'defenseTower') ||
        this.world.units.some((u) => u.kind === 'shooter' && u.hp > 0)
      ) {
        this.#advance();
      }
      return;
    }
    if (id === 'm3_rod') {
      if (
        this.flags.builtRod ||
        this.world.buildings.some((b) => b.kind === 'lightningConductor')
      ) {
        this.#advance();
      }
      return;
    }
    if (id === 'm3_storm') {
      if (this.flags.stormSurvived || (this.world.storm?.survived || 0) >= 1) {
        this.done = true;
        this.ui.log('Misión 3: ¡tormenta superada!');
        const coach = this.ui.root.querySelector('#coach');
        if (coach) {
          coach.classList.remove('hidden');
          coach.classList.add('done');
          this.ui.root.querySelector('#coach-step').textContent = 'LISTO';
          this.ui.root.querySelector('#coach-title').textContent = 'Colonia a salvo';
          this.ui.root.querySelector('#coach-text').textContent =
            'El pararrayos protege la base. En libre las tormentas siguen ocurriendo.';
          this.ui.root.querySelector('#coach-bar').style.width = '100%';
        }
        this.onComplete?.();
      }
      return;
    }

    if (id === 'build_converter') {
      if (this.flags.builtConverter || this.world.buildings.some((b) => b.kind === 'converter')) {
        this.flags.builtConverter = true;
        this.#advance();
      }
      return;
    }
    if (id === 'convert_ore' && this.flags.converted) {
      this.#advance();
      return;
    }
    if (id === 'build_factory') {
      const factory = this.world.buildings.some((b) => b.kind === 'botFactory');
      const sniffer = this.world.units.some((u) => u.kind === 'sniffer' && u.hp > 0);
      if (factory) this.flags.builtFactory = true;
      if (sniffer) this.flags.builtSniffer = true;
      if (this.flags.builtFactory && this.flags.builtSniffer) this.#advance();
      return;
    }
    if (id === 'build_radar') {
      if (this.flags.builtRadar || this.world.hasRadarStation()) {
        this.flags.builtRadar = true;
        this.#advance();
      }
      return;
    }
    if (id === 'select_sniffer' && sel?.kind === 'sniffer') {
      this.flags.selectedSniffer = true;
      this.#advance();
      return;
    }
    if (id === 'radar_deposit' && this.flags.usedDepositRadar) {
      this.#advance();
      return;
    }
    if (id === 'sniff_mark' && this.flags.marked) {
      this.#advance();
      return;
    }
    if (id === 'build_derrick' && this.flags.builtDerrick) {
      this.done = true;
      this.ui.log('Guía misión 2: Derrick colocado. ¡Extracción en marcha!');
      const coach = this.ui.root.querySelector('#coach');
      if (coach) {
        coach.classList.remove('hidden');
        coach.classList.add('done');
        this.ui.root.querySelector('#coach-step').textContent = 'LISTO';
        this.ui.root.querySelector('#coach-title').textContent = 'Depósito en explotación';
        this.ui.root.querySelector('#coach-text').textContent =
          'El Derrick extrae solo. Sigue expandiendo la base.';
        this.ui.root.querySelector('#coach-bar').style.width = '100%';
      }
      this.onComplete?.();
    }
  }

  #advance() {
    this.index += 1;
    if (this.index >= this.steps.length) {
      this.done = true;
      return;
    }
    this.#apply();
  }

  #apply() {
    const step = this.step;
    if (!step) return;
    this.ui.setTutorialStep(step, this.index + 1, this.steps.length);
    this.ui.log(`Misión: ${step.title}`);
  }
}
