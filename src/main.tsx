import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import { applyTheme, loadTheme } from './theme';
import { closePopoversOnOutsideClick } from './popovers';
import { desktop } from './desktop';
import { decodeAudioFile } from './audio/recorder';

// Apply the saved theme before the first paint, so the page never flashes white.
applyTheme(loadTheme());
closePopoversOnOutsideClick();

// In the PC app, voice memos given to Truly are read here, with the page's audio decoder.
desktop()?.onDecodeAudio((bytes) => decodeAudioFile(new Blob([bytes])));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
