import { Game } from './game.js';

const canvas = document.getElementById('game');
const uiRoot = document.getElementById('ui');

const boot = document.getElementById('boot');
boot.textContent = 'Cargando assets…';

const game = new Game(canvas, uiRoot);
game
  .start()
  .then(() => {
    boot.classList.add('hidden');
  })
  .catch((err) => {
    console.error(err);
    boot.textContent = `Error al cargar: ${err.message}`;
  });
