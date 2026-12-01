/** Constantes de jugabilidad — vista cercana pixel 64×64 */
export const CONFIG = {
  canvasWidth: 1280,
  canvasHeight: 720,
  tileSize: 64,
  worldTilesW: 64,
  worldTilesH: 48,
  playerSpeed: 140,
  botSpeed: 120,
  alienSpeed: 70,
  grabRange: 48,
  buildRange: 90,
  shootRange: 220,
  shootCooldown: 0.55,
  /** Energía por disparo del combatiente (~4 tiros por celda, como Colobot) */
  shootEnergyCost: 0.24,
  aimTurnSpeed: 5.5,
  aimAlignRad: 0.14,
  convertTime: 2.8,
  factoryTime: 4,
  powerPlantTime: 3.5,
  derrickTime: 10,
  derrickTimeUranium: 30,
  repairCenterRate: 18,
  repairCenterRange: 80,
  shieldDrainPerSecond: 0.04,
  shieldAbsorb: 0.65,
  nuclearPlantTime: 6,
  nuclearBoostTime: 90,
  nuclearDrainMul: 0.35,
  /** Tormentas / pararrayos */
  stormFirstDelay: 100,
  stormInterval: 140,
  stormDuration: 28,
  lightningInterval: 3.5,
  lightningDamage: 40,
  conductorRange: 170,
  towerRange: 260,
  towerCooldown: 0.75,
  towerAimSpeed: 4.2,
  towerAimAlignRad: 0.1,
  towerDamage: 28,
  shootDamage: 26,
  /** Overheat cañón */
  heatPerShot: 0.2,
  heatCoolPerSecond: 0.14,
  heatOverload: 1,
  heatRecoverBelow: 0.35,
  heatLockTime: 2.2,
  towerHeatPerShot: 0.16,
  /** Houston: suministros desde la Tierra */
  houstonDropEvery: 48,
  exchangeTime: 2.2,
  /** Propulsiones (mul de velocidad base) */
  propulsionMul: {
    wheels: 1,
    tracks: 1.18,
    winged: 1.38,
    legged: 1.08,
  },
  takeoffMinTitanium: 8,
  /** Estación: batería = nº de recargas completas de robot */
  stationBatteryMax: 5,
  stationSolarBase: 0.015,
  stationSolarPerPanel: 0.045,
  stationChargeRate: 0.45,
  stationLinkRange: 220,
  factoryInventoryMax: 10,
  converterQueueMax: 5,
  astronautMaxHp: 100,
  botMaxHp: 80,
  alienMaxHp: 40,
  cameraLerp: 8,
  /** Radio de visión en tiles (exploración) */
  visionTiles: 5,
  botVisionTiles: 4,
  radarVisionTiles: 10,
  spaceshipVisionTiles: 6,
  /** El radar CBOT revela tiles alrededor del objetivo */
  radarRevealTiles: 3,
  /** Radio de sniff del Sniffer (px) */
  sniffRange: 220,
  nestMaxHp: 140,
  nestSpawnEvery: 45,
  energyDrainPerSecond: 0.008,
  energyMoveFactor: 1,
  energyProgramFactor: 0.6,
  energyMinToMove: 0.02,
};

/** Stats por tipo de unidad (robots) */
export const BOT_STATS = {
  grabber: { speed: 120, hp: 80, label: 'Grabber' },
  shooter: { speed: 110, hp: 90, label: 'Shooter', autoCombat: true, hasShield: true },
  phazer: {
    speed: 105,
    hp: 100,
    label: 'Phazer',
    autoCombat: true,
    hasShield: true,
    shootDamage: 42,
    shootRange: 260,
    shootEnergyCost: 0.3,
    heatPerShot: 0.12,
  },
  sniffer: { speed: 115, hp: 75, label: 'Sniffer', canThump: true },
  builder: { speed: 100, hp: 100, label: 'Builder', repairAmount: 25, canBuild: true },
  recycler: { speed: 105, hp: 85, label: 'Recycler' },
  courier: { speed: 175, hp: 70, label: 'Courier' },
  healer: { speed: 110, hp: 80, label: 'Healer', healAmount: 20 },
};

/** Cada Ti en el Laboratorio desbloquea el siguiente paso */
export const RESEARCH_ORDER = ['shooter', 'phazer', 'tracks', 'winged', 'takeoff'];

/** Stats aliens */
export const ALIEN_STATS = {
  ant: { hp: 40, speed: 70, damage: 8, attackCd: 1.1, label: 'Hormiga' },
  spider: { hp: 55, speed: 55, damage: 12, attackCd: 1.3, label: 'Araña' },
  queen: {
    hp: 320,
    speed: 38,
    damage: 22,
    attackCd: 1.6,
    label: 'Reina',
    spawnEvery: 18,
    size: 72,
  },
};

export const KEYS = {
  up: ['w', 'arrowup'],
  down: ['s', 'arrowdown'],
  left: ['a', 'arrowleft'],
  right: ['d', 'arrowright'],
  action: ['e', 'enter'],
  program: ['p'],
  build: ['b'],
  selectNext: ['tab'],
  drop: ['q'],
};
