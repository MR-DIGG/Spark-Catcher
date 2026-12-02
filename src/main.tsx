import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import { applyTheme, loadTheme } from './theme';
import { closePopoversOnOutsideClick } from './popovers';

// Apply the saved theme before the first paint, so the page never flashes white.
applyTheme(loadTheme());
closePopoversOnOutsideClick();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
