import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@lichess-org/chessground/assets/chessground.base.css';
import '@lichess-org/chessground/assets/chessground.cburnett.css';
import './styles/app.css';
import { createRoot } from 'react-dom/client';
import { boot } from './lib/store/app';
import { inClaude } from './lib/platform';
import { App } from './ui/App';
import { startNav } from './ui/nav';

startNav();
createRoot(document.getElementById('app')!).render(<App />);
void boot();

if (import.meta.env.PROD && !inClaude() && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('./sw.js').catch(() => undefined));
}
