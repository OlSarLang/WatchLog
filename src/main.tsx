import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { initTheme } from './lib/theme';
import { initUpdates } from './lib/update';
import { initTileSize } from './lib/tiles';
import './styles.css';

initTheme();
initUpdates();
initTileSize();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
