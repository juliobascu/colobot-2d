import { SAMPLE_PROGRAMS } from '../scripting/CBOT.js';

const BUILD_KINDS = [
  'converter',
  'radarStation',
  'botFactory',
  'powerPlant',
  'powerStation',
  'solarPanel',
  'storagePad',
  'storageCrate',
  'derrick',
  'defenseTower',
  'researchCenter',
  'repairCenter',
  'nuclearPlant',
  'lightningConductor',
  'exchangePost',
  'vault',
  'houston',
];

/** Nombres cortos + pista para la UI */
const BUILD_UI = {
  converter: { name: 'Convertidor', hint: 'Mineral → lingote' },
  radarStation: { name: 'Radar', hint: 'Activa tecla R' },
  botFactory: { name: 'Fábrica', hint: 'Inventario + menú' },
  powerPlant: { name: 'Planta', hint: 'Fabrica celdas' },
  powerStation: { name: 'Recarga', hint: 'Batería solar / E' },
  solarPanel: { name: 'Panel solar', hint: 'Carga la estación' },
  storagePad: { name: 'Almacén', hint: 'Guardar titanio' },
  storageCrate: { name: 'Caja', hint: 'Más capacidad' },
  derrick: { name: 'Derrick', hint: '1 ore / 10–30 s' },
  defenseTower: { name: 'Torreta', hint: 'Defensa auto' },
  researchCenter: { name: 'Laboratorio', hint: 'Shooter→…→takeoff' },
  repairCenter: { name: 'Reparación', hint: 'Cura robots cerca' },
  nuclearPlant: { name: 'Nuclear', hint: 'Uranio → celda N' },
  lightningConductor: { name: 'Pararrayos', hint: 'Protege de rayos' },
  exchangePost: { name: 'Intercambio', hint: '1 Ti → 1 celda' },
  vault: { name: 'Bóveda', hint: 'Almacén ×50' },
  houston: { name: 'Houston', hint: 'Suministros periódicos' },
};

const FACTORY_UI = {
  grabber: { name: 'Recolector', hint: 'Agarrar recursos' },
  courier: { name: 'Mensajero', hint: 'Más rápido' },
  sniffer: { name: 'Sniffer', hint: 'Marca depósitos' },
  builder: { name: 'Ingeniero', hint: 'Repara / build()' },
  recycler: { name: 'Reciclador', hint: 'Chatarra → Ti' },
  shooter: { name: 'Combatiente', hint: 'Apunta y dispara' },
  healer: { name: 'Médico', hint: 'Cura robots (F)' },
  phazer: { name: 'Phazer', hint: 'Cañón pesado' },
};

function assetIconUrl(entry) {
  if (!entry) return '';
  return entry.src || entry.fallbackSrc || '';
}

export class UI {
  constructor(root, game) {
    this.root = root;
    this.game = game;
    this.logs = [];
    this.inMenu = true;
    this.#build();
  }

  #build() {
    this.root.innerHTML = `
      <div class="menu-overlay" id="main-menu">
        <div class="menu-card crt-panel">
          <div class="led-row" aria-hidden="true">
            <i></i><i></i><i></i><i></i><i class="hot"></i>
          </div>
          <div class="hud-eyebrow">01 AB\\\\34\\\\COM · COLONY OS</div>
          <h1>COLOBOT 2D</h1>
          <p class="muted">TERMINAL DE COLONIZACIÓN · RTS + CBOT</p>
          <button class="menu-btn primary" data-level="tutorial">▶ TUTORIAL GUIADO</button>
          <button class="menu-btn" data-level="mission02">⛏ MISIÓN 02 — DEPÓSITOS</button>
          <button class="menu-btn" data-level="mission03">⚡ MISIÓN 03 — TORMENTA</button>
          <button class="menu-btn" data-level="mission04">♛ MISIÓN 04 — REINA</button>
          <button class="menu-btn" data-level="freeplay">🕹 MODO LIBRE</button>
          <p class="menu-hint">Hover 1s sobre objetos · paneles alrededor del viewport</p>
        </div>
      </div>

      <header class="hud-top crt-panel" id="hud-top">
        <div class="led-row compact" aria-hidden="true">
          <i></i><i></i><i></i><i></i><i class="hot"></i>
        </div>
        <div class="top-brand">
          <span class="hud-eyebrow">SHIPCOM // LINK OK</span>
          <strong class="top-title">COLOBOT <em>2D</em></strong>
        </div>
        <div class="top-objective">
          <span class="hud-label">MISSION</span>
          <div id="objective">—</div>
        </div>
        <div class="top-meters">
          <div class="digit-box"><span>SYNC</span><strong id="time">0000</strong></div>
          <div class="digit-box"><span>Ti STORE</span><strong id="stock-ti">0</strong></div>
        </div>
        <button class="pad-btn ghost" id="btn-mute" title="Sonido">♪</button>
        <button class="pad-btn ghost" id="btn-menu">MENU</button>
      </header>

      <aside class="hud-left crt-panel" id="hud-left">
        <div class="hud-label">UNIT STATUS</div>
        <div class="stat-row"><span>SEL</span><strong id="sel-name">—</strong></div>
        <div class="stat-row"><span>CARGO</span><strong id="sel-carry">nada</strong></div>
        <div class="stat-row"><span>CELL</span><strong id="sel-cell">—</strong></div>
        <div class="stat-row"><span>HP</span><strong id="sel-hp">—</strong></div>
        <div class="stat-row"><span>PWR</span><strong id="sel-energy">—</strong></div>
        <div class="energy-rail"><i id="energy-fill"></i></div>
        <div class="hud-label" id="struct-label">STRUCTURE</div>
        <div class="stat-row"><span>TIPO</span><strong id="struct-name">—</strong></div>
        <div class="stat-row"><span>INFO</span><strong id="struct-info">—</strong></div>
        <div class="energy-rail struct-rail"><i id="struct-fill"></i></div>
        <div class="oscope" aria-hidden="true">
          <svg viewBox="0 0 200 48" preserveAspectRatio="none">
            <path class="wave-a" d="M0 24 Q25 8 50 24 T100 24 T150 24 T200 24" fill="none" stroke="currentColor" stroke-width="1.4"/>
            <path class="wave-b" d="M0 30 Q25 40 50 30 T100 30 T150 30 T200 30" fill="none" stroke="currentColor" stroke-width="1" opacity="0.5"/>
          </svg>
        </div>
        <div class="coach hidden" id="coach">
          <div class="coach-step" id="coach-step">TUTORIAL</div>
          <h2 id="coach-title">…</h2>
          <p id="coach-text"></p>
          <div class="coach-progress"><span id="coach-bar"></span></div>
        </div>
        <p class="muted brief-side" id="briefing"></p>
      </aside>

      <aside class="hud-right crt-panel" id="hud-right">
        <div class="hud-label">SYSTEM</div>
        <div class="wire-holo">
          <img src="assets/ui/hud-wireframe.jpg" alt="" />
          <div class="holo-scan"></div>
        </div>
        <div class="sys-bars">
          <div class="sys-bar"><span>NAV</span><i style="--p:88%"></i></div>
          <div class="sys-bar"><span>COM</span><i style="--p:72%"></i></div>
          <div class="sys-bar"><span>PWR</span><i id="sys-pwr" style="--p:100%"></i></div>
        </div>
        <div class="hud-label">FACTORY <span id="factory-inv-label" class="muted"></span></div>
        <div class="factory-col" id="factory-btns">
          <button class="pad-btn factory" data-factory="grabber"></button>
          <button class="pad-btn factory" data-factory="courier"></button>
          <button class="pad-btn factory" data-factory="sniffer"></button>
          <button class="pad-btn factory" data-factory="builder"></button>
          <button class="pad-btn factory" data-factory="recycler"></button>
          <button class="pad-btn factory" data-factory="shooter"></button>
          <button class="pad-btn factory" data-factory="healer"></button>
          <button class="pad-btn factory" data-factory="phazer"></button>
        </div>
        <div class="hud-label">CTRL</div>
        <ul class="help">
          <li><kbd>WASD</kbd> mover</li>
            <li><kbd>E</kbd> agarrar / sacar almacén</li>
            <li><kbd>R</kbd> radar (Grabber: mineral · Sniffer: depósito)</li>
            <li><kbd>F</kbd> sniff / skill del bot</li>
            <li><kbd>P</kbd> CBOT</li>
        </ul>
      </aside>

      <footer class="hud-bottom crt-panel" id="hud-bottom">
        <div class="bottom-build">
          <div class="hud-label">BUILD BAY</div>
          <div class="build-pads" id="build-btns"></div>
        </div>
        <div class="bottom-log">
          <div class="hud-label">COMMS LOG</div>
          <div class="log-box" id="log-panel"></div>
        </div>
        <div class="bottom-knobs" aria-hidden="true">
          <span class="knob"></span>
          <span class="knob"></span>
          <span class="knob"></span>
        </div>
      </footer>

      <div class="overlay hidden" id="program-overlay">
        <div class="modal crt-panel prog-modal">
          <header>
            <h2>CBOT TERMINAL — <span id="prog-bot-name"></span></h2>
            <button id="prog-close">✕</button>
          </header>
          <div class="prog-layout">
            <aside class="prog-lib">
              <div class="hud-label">BIBLIOTECA</div>
              <div class="prog-lib-list" id="prog-lib-list"></div>
              <div class="hud-label">EJEMPLOS</div>
              <div class="prog-tools">
                <button type="button" data-sample="gatherOre">Ej. 1 ciclo</button>
                <button type="button" data-sample="rechargeLoop">Ej. recarga</button>
                <button type="button" data-sample="gatherLoop">Ej. loop</button>
                <button type="button" data-sample="takeFromStorage">Ej. sacar</button>
                <button type="button" data-sample="sniffLoop">Ej. sniffer</button>
                <button type="button" data-sample="repairLoop">Ej. repair</button>
                <button type="button" data-sample="recycleLoop">Ej. recycle</button>
                <button type="button" data-sample="healLoop">Ej. heal</button>
                <button type="button" data-sample="patrol">Ej. patrulla</button>
                <button type="button" data-sample="shieldDefend">Ej. escudo</button>
                <button type="button" data-sample="thumpLoop">Ej. thump</button>
                <button type="button" data-sample="rangeFire">Ej. distancia</button>
                <button type="button" data-sample="sendHelp">Ej. send</button>
                <button type="button" data-sample="waitSignal">Ej. receive</button>
                <button type="button" data-sample="defend">Ej. defensa</button>
                <button type="button" data-sample="fullColony">Ej. colonia</button>
                <button type="button" data-sample="cellSwap">Ej. celda</button>
                <button type="button" data-sample="exchangeLoop">Ej. intercambio</button>
                <button type="button" data-sample="houstonLoop">Ej. houston</button>
                <button type="button" data-sample="factoryLoop">Ej. produce</button>
                <button type="button" data-sample="huntQueen">Ej. reina</button>
                <button type="button" data-sample="researchRun">Ej. research</button>
                <button type="button" data-sample="takeoffRun">Ej. takeoff</button>
              </div>
            </aside>
            <div class="prog-editor">
              <div class="prog-save-row">
                <input id="prog-name" type="text" maxlength="40" placeholder="Nombre del programa" />
                <button type="button" id="prog-save" class="primary">GUARDAR</button>
                <button type="button" id="prog-delete">BORRAR</button>
              </div>
              <textarea id="prog-source" spellcheck="false"></textarea>
              <footer>
                <button type="button" id="prog-run" class="primary">EJECUTAR</button>
                <button type="button" id="prog-stop">STOP</button>
                <button type="button" id="prog-compile">COMPILE</button>
                <span class="muted" id="prog-status">Guardados = todos los robots</span>
              </footer>
            </div>
          </div>
        </div>
      </div>

      <div class="banner hidden" id="end-banner"></div>
    `;

    this._editingProgramId = null;
    this._buildIconsReady = false;

    const buildBox = this.root.querySelector('#build-btns');
    for (const k of BUILD_KINDS) {
      const btn = document.createElement('button');
      btn.dataset.build = k;
      btn.className = 'pad-btn build';
      buildBox.appendChild(btn);
    }

    this.root.addEventListener('click', (e) => {
      const t = e.target.closest('button') || e.target;
      if (t.dataset?.level) {
        this.game.loadLevel(t.dataset.level);
        return;
      }
      if (t.id === 'btn-menu') {
        this.showMenu();
        this.game.pauseToMenu();
        return;
      }
      if (t.id === 'btn-mute') {
        const on = this.game.audio.toggleMute();
        t.textContent = on ? '♪' : '♪̸';
        t.title = on ? 'Sonido ON' : 'Sonido OFF';
        if (on) this.game.audio.play('ui');
        return;
      }
      if (t.dataset?.build) {
        this.game.audio.play('ui');
        this.game.world.startBuild(t.dataset.build);
      }
      if (t.dataset?.factory) {
        this.game.audio.play('ui');
        this.game.queueFactory(t.dataset.factory);
      }
      if (t.dataset?.sample) {
        this.root.querySelector('#prog-source').value = SAMPLE_PROGRAMS[t.dataset.sample];
        this.root.querySelector('#prog-name').value = t.dataset.sample;
        this._editingProgramId = null;
        this.#setProgStatus(`Ejemplo: ${t.dataset.sample}`);
      }
      if (t.dataset?.progId) {
        this.#loadSavedProgram(t.dataset.progId);
      }
      if (t.id === 'prog-close') this.hideProgram();
      if (t.id === 'prog-save') this.#saveCurrentProgram();
      if (t.id === 'prog-delete') this.#deleteCurrentProgram();
      if (t.id === 'prog-run') {
        this.game.runProgram(this.root.querySelector('#prog-source').value, {
          name: this.root.querySelector('#prog-name').value.trim() || 'sin nombre',
          id: this._editingProgramId,
        });
      }
      if (t.id === 'prog-stop') this.game.stopProgram();
      if (t.id === 'prog-compile') this.game.compileProgram(this.root.querySelector('#prog-source').value);
    });
  }

  #paintActionButtons(assets) {
    if (this._buildIconsReady || !assets?.ready) return;
    for (const btn of this.root.querySelectorAll('[data-build]')) {
      const kind = btn.dataset.build;
      const entry = assets.getEntry('buildings', kind);
      const ui = BUILD_UI[kind] || { name: entry?.label || kind, hint: '' };
      const icon = assetIconUrl(entry);
      btn.innerHTML = `
        <img class="btn-icon" src="${icon}" alt="" draggable="false" />
        <span class="pad-txt">${ui.name}</span>
        <span class="pad-cost">—</span>
      `;
      btn.title = `${ui.name} — ${ui.hint}`;
    }
    for (const btn of this.root.querySelectorAll('[data-factory]')) {
      const kind = btn.dataset.factory;
      const entry = assets.getEntry('units', kind);
      const ui = FACTORY_UI[kind] || { name: entry?.label || kind, hint: '' };
      const icon = assetIconUrl(entry);
      btn.innerHTML = `
        <img class="btn-icon" src="${icon}" alt="" draggable="false" />
        <span class="pad-txt">${ui.name}</span>
        <span class="pad-cost">1 Ti</span>
      `;
      btn.title = `${ui.name} — ${ui.hint}`;
    }
    this._buildIconsReady = true;
  }

  #setProgStatus(msg) {
    const el = this.root.querySelector('#prog-status');
    if (el) el.textContent = msg;
  }

  #refreshProgramList() {
    const box = this.root.querySelector('#prog-lib-list');
    if (!box) return;
    const list = this.game.programs?.list() || [];
    if (!list.length) {
      box.innerHTML = '<div class="muted prog-lib-empty">Vacía — escribe y GUARDAR</div>';
      return;
    }
    box.innerHTML = list
      .map(
        (p) =>
          `<button type="button" class="prog-lib-item${p.id === this._editingProgramId ? ' active' : ''}" data-prog-id="${p.id}">${this.#escape(p.name)}</button>`
      )
      .join('');
  }

  #escape(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  #loadSavedProgram(id) {
    const p = this.game.programs?.get(id);
    if (!p) return;
    this._editingProgramId = p.id;
    this.root.querySelector('#prog-name').value = p.name;
    this.root.querySelector('#prog-source').value = p.source;
    this.#refreshProgramList();
    this.#setProgStatus(`Cargado: ${p.name}`);
  }

  #saveCurrentProgram() {
    const name = this.root.querySelector('#prog-name').value;
    const source = this.root.querySelector('#prog-source').value;
    if (!source.trim()) {
      this.#setProgStatus('Nada que guardar');
      this.log('CBOT: el editor está vacío.');
      return;
    }
    const saved = this.game.programs.save(name, source, this._editingProgramId);
    this._editingProgramId = saved.id;
    this.root.querySelector('#prog-name').value = saved.name;
    this.#refreshProgramList();
    this.#setProgStatus(`Guardado: ${saved.name}`);
    this.log(`Programa guardado: "${saved.name}" (disponible en todos los robots).`);
  }

  #deleteCurrentProgram() {
    if (!this._editingProgramId) {
      this.#setProgStatus('Selecciona uno de la biblioteca');
      return;
    }
    const p = this.game.programs.get(this._editingProgramId);
    const name = p?.name || '';
    if (!this.game.programs.remove(this._editingProgramId)) return;
    this._editingProgramId = null;
    this.root.querySelector('#prog-name').value = '';
    this.#refreshProgramList();
    this.#setProgStatus(`Borrado: ${name}`);
    this.log(`Programa borrado: "${name}".`);
  }

  showMenu() {
    this.inMenu = true;
    this.root.querySelector('#main-menu').classList.remove('hidden');
    this.root.querySelector('#coach').classList.add('hidden');
    this.root.classList.add('menu-open');
  }

  hideMenu() {
    this.inMenu = false;
    this.root.querySelector('#main-menu').classList.add('hidden');
    this.root.classList.remove('menu-open');
  }

  log(msg) {
    this.logs.unshift(`[${new Date().toLocaleTimeString()}] ${msg}`);
    this.logs = this.logs.slice(0, 40);
    const el = this.root.querySelector('#log-panel');
    if (!el) return;
    el.innerHTML = this.logs.map((l) => `<div>${l}</div>`).join('');
  }

  setTutorialStep(step, n, total) {
    const coach = this.root.querySelector('#coach');
    coach.classList.remove('hidden', 'done');
    this.root.querySelector('#coach-step').textContent = `PASO ${n} / ${total}`;
    this.root.querySelector('#coach-title').textContent = step.title;
    this.root.querySelector('#coach-text').textContent = step.text;
    this.root.querySelector('#coach-bar').style.width = `${(n / total) * 100}%`;
    this.root.querySelector('#objective').textContent = step.title;
  }

  setTutorialComplete() {
    const coach = this.root.querySelector('#coach');
    coach.classList.remove('hidden');
    coach.classList.add('done');
    this.root.querySelector('#coach-step').textContent = 'COMPLETO';
    this.root.querySelector('#coach-title').textContent = 'Objetivo cumplido';
    this.root.querySelector('#coach-text').textContent =
      'Puedes seguir explorando o volver al menú.';
    this.root.querySelector('#coach-bar').style.width = '100%';
  }

  showProgram(bot, source = '') {
    this.root.querySelector('#program-overlay').classList.remove('hidden');
    this.root.querySelector('#prog-bot-name').textContent = bot.name;
    const ta = this.root.querySelector('#prog-source');
    const nameEl = this.root.querySelector('#prog-name');
    if (source) {
      ta.value = source;
      this._editingProgramId = null;
      if (nameEl && !nameEl.value) nameEl.value = '';
    } else if (bot.cbot?.source) {
      ta.value = bot.cbot.source;
      if (nameEl) nameEl.value = bot.cbot.programName || '';
      this._editingProgramId = bot.cbot.programId || null;
    }
    this.#refreshProgramList();
    this.#setProgStatus(
      bot.cbot?.running
        ? `En ejecución: ${bot.cbot.programName || 'programa'}`
        : 'Edita, GUARDA y EJECUTA'
    );
    ta.focus();
  }

  hideProgram() {
    this.root.querySelector('#program-overlay').classList.add('hidden');
  }

  isProgramOpen() {
    return !this.root.querySelector('#program-overlay').classList.contains('hidden');
  }

  update(world, assets) {
    if (this.inMenu) return;
    const sel = world.selected;
    this.root.querySelector('#sel-name').textContent = sel?.name || '—';
    this.root.querySelector('#sel-carry').textContent = sel?.carrying?.kind || 'nada';
    const cellEl = this.root.querySelector('#sel-cell');
    if (cellEl) {
      if (!sel || sel.kind === 'astronaut') cellEl.textContent = '—';
      else if (!sel.cellSlot) cellEl.textContent = 'VACÍO';
      else cellEl.textContent = sel.cellSlot.kind === 'nuclearCell' ? 'NUCLEAR' : 'NORMAL';
    }
    this.root.querySelector('#sel-hp').textContent = sel ? `${Math.ceil(sel.hp)}/${sel.maxHp}` : '—';
    let energyPct = 100;
    if (sel?.kind === 'astronaut') {
      this.root.querySelector('#sel-energy').textContent = '∞';
      energyPct = 100;
    } else if (sel && !sel.cellSlot) {
      this.root.querySelector('#sel-energy').textContent = 'SIN CELDA';
      energyPct = 0;
    } else {
      energyPct = Math.round((sel?.energy ?? 1) * 100);
      this.root.querySelector('#sel-energy').textContent = sel ? `${energyPct}%` : '—';
    }
    const fill = this.root.querySelector('#energy-fill');
    if (fill) fill.style.width = `${energyPct}%`;
    const sysPwr = this.root.querySelector('#sys-pwr');
    if (sysPwr) sysPwr.style.setProperty('--p', `${energyPct}%`);

    const sb = world.selectedBuilding;
    const sName = this.root.querySelector('#struct-name');
    const sInfo = this.root.querySelector('#struct-info');
    const sFill = this.root.querySelector('#struct-fill');
    if (sName && sInfo) {
      if (sb) {
        const entry = assets.getEntry('buildings', sb.kind);
        sName.textContent = entry?.label || sb.kind;
        if (sb.kind === 'botFactory') {
          sInfo.textContent = `Inv ${sb.inventory || 0}/${sb.inventoryMax || 10} Ti${sb.busy > 0 ? ' · FAB' : ''}`;
          if (sFill) sFill.style.width = `${((sb.inventory || 0) / (sb.inventoryMax || 10)) * 100}%`;
        } else if (sb.kind === 'powerStation') {
          const max = sb.batteryMax || 5;
          sInfo.textContent = `Bat ${(sb.battery || 0).toFixed(1)}/${max} · ✦${sb.panelCount || 0}`;
          if (sFill) sFill.style.width = `${((sb.battery || 0) / max) * 100}%`;
        } else if (sb.kind === 'converter') {
          sInfo.textContent =
            sb.busy > 0
              ? `Trabajando · cola ${sb.inputQueue || 0}`
              : `Cola ${sb.inputQueue || 0}/5`;
          if (sFill) sFill.style.width = sb.busy > 0 ? '55%' : `${((sb.inputQueue || 0) / 5) * 100}%`;
        } else {
          sInfo.textContent = `HP ${Math.ceil(sb.hp)}/${sb.maxHp}`;
          if (sFill) sFill.style.width = `${(sb.hp / sb.maxHp) * 100}%`;
        }
      } else {
        sName.textContent = '—';
        sInfo.textContent = 'clic edificio';
        if (sFill) sFill.style.width = '0%';
      }
    }

    const fac =
      world.selectedBuilding?.kind === 'botFactory'
        ? world.selectedBuilding
        : world.buildings.find((b) => b.kind === 'botFactory');
    const facLabel = this.root.querySelector('#factory-inv-label');
    if (facLabel) {
      facLabel.textContent = fac ? `· ${fac.inventory || 0}/${fac.inventoryMax || 10} Ti` : '';
    }

    this.root.querySelector('#time').textContent = Math.floor(world.time).toString().padStart(4, '0');
    const stockEl = this.root.querySelector('#stock-ti');
    if (stockEl) stockEl.textContent = String(world.stockpile?.titanium ?? 0);

    if (world.objective && !world.tutorial) {
      this.root.querySelector('#objective').textContent = world.won
        ? `✓ ${world.objective.description}`
        : world.objective.description;
    }

    this.#paintActionButtons(assets);

    for (const btn of this.root.querySelectorAll('[data-build]')) {
      const kind = btn.dataset.build;
      const entry = assets.getEntry('buildings', kind);
      const ui = BUILD_UI[kind] || { name: entry?.label || kind, hint: '' };
      const locked = world.tutorialUnlocks && !world.tutorialUnlocks.has(kind);
      const free = (entry?.costTitanium ?? 1) === 0;
      const reallyLocked = locked && !free;
      const cost = entry?.costTitanium ?? 0;
      const costEl = btn.querySelector('.pad-cost');
      if (costEl) costEl.textContent = reallyLocked ? '🔒' : free ? 'gratis' : `${cost} Ti`;
      btn.title = reallyLocked
        ? `Bloqueado: ${ui.name}`
        : `${ui.name} — ${ui.hint}${cost ? ` · ${cost} Ti` : ' · gratis'}`;
      btn.disabled = !!reallyLocked;
      btn.classList.toggle('locked', !!reallyLocked);
      btn.classList.toggle('selected-build', world.buildMode === kind);
    }

    for (const btn of this.root.querySelectorAll('[data-factory]')) {
      const kind = btn.dataset.factory;
      const entry = assets.getEntry('units', kind);
      const ui = FACTORY_UI[kind] || { name: entry?.label || kind, hint: '' };
      const needResearch =
        (kind === 'shooter' || kind === 'healer' || kind === 'phazer') &&
        !world.researched.has(kind);
      const noInv = !fac || (fac.inventory || 0) < 1;
      const busy = !!(fac?.busy > 0 || fac?.queue);
      const costEl = btn.querySelector('.pad-cost');
      if (costEl) {
        costEl.textContent = needResearch ? '🔒 Lab' : noInv ? 'sin Ti' : busy ? 'ocupada' : '1 Ti';
      }
      btn.title = needResearch
        ? `${ui.name} — investiga en el Laboratorio`
        : noInv
          ? 'Lleva titanio a la fábrica (E) y luego elige aquí'
          : `${ui.name} — ${ui.hint}`;
      btn.disabled = !!(needResearch || noInv || busy || !fac);
      btn.classList.toggle('locked', !!(needResearch || noInv || !fac));
      btn.classList.toggle('factory-ready', !!(fac && !needResearch && !noInv && !busy));
    }

    const banner = this.root.querySelector('#end-banner');
    if (world.lost) {
      banner.classList.remove('hidden');
      banner.className = 'banner lose';
      banner.textContent = 'MISIÓN FALLIDA';
    } else if (world.won && world.time - world.winAt < 5) {
      banner.classList.remove('hidden');
      banner.className = 'banner win';
      banner.textContent = 'OBJETIVO CUMPLIDO';
    } else {
      banner.classList.add('hidden');
    }
  }

  setBriefing(text) {
    this.root.querySelector('#briefing').textContent = text || '';
  }
}
