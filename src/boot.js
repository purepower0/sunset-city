// Loads first and stays tiny: puts the loading screen up, then fetches the (much bigger) game behind it.
import { LoadingScreen } from './loading.js';

const screen = new LoadingScreen();
window.__loading = screen;
(async () => {
  try {
    const { game } = await import('./main.js');
    await game.init((f, t) => screen.progress(f, t));
    screen.ready();
    await screen.entered;
    game.start();
  } catch (e) { console.error(e); screen.fail(e.message); }
})();
