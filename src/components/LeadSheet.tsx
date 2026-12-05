import { useEffect, useRef, useState } from 'react';
import type { Song } from '../song/model';
import { songToMusicXml } from '../song/musicxml';
import { fileBaseFor } from '../song/file';
import { saveFile } from '../song/save';

/**
 * The lead sheet drawn as sheet music on the page, using OpenSheetMusicDisplay
 * (which reads the same MusicXML the app exports). It can be printed, or
 * saved as PDF from the print window.
 */
export function LeadSheet({ song, onClose }: { song: Song; onClose?: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const el = box.current;
    if (!el) return;
    setState('loading');
    void (async () => {
      try {
        // Loaded only when needed: it is a large library.
        const { OpenSheetMusicDisplay } = await import('opensheetmusicdisplay');
        if (cancelled) return;
        el.innerHTML = '';
        const osmd = new OpenSheetMusicDisplay(el, {
          backend: 'svg',
          autoResize: true,
          drawTitle: true,
          drawPartNames: false,
          drawMeasureNumbers: true,
        });
        await osmd.load(songToMusicXml(song));
        if (cancelled) return;
        osmd.render();
        setState('ready');
      } catch (e) {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : String(e));
        setState('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [song]);

  function print() {
    document.documentElement.classList.add('printing-sheet');
    const done = () => {
      document.documentElement.classList.remove('printing-sheet');
      window.removeEventListener('afterprint', done);
    };
    window.addEventListener('afterprint', done);
    window.print();
  }

  /** Saves the drawn sheet as an SVG picture (works inside the Claude app too). */
  function saveSvg() {
    const svgs = box.current?.querySelectorAll('svg');
    if (!svgs?.length) return;
    // One picture per page; save the first page, or all pages stacked.
    const pages = [...svgs];
    const width = Math.max(...pages.map((s) => s.width.baseVal.value));
    let y = 0;
    const parts = pages.map((s) => {
      const part = `<g transform="translate(0 ${y})">${s.innerHTML}</g>`;
      y += s.height.baseVal.value;
      return part;
    });
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${y}" viewBox="0 0 ${width} ${y}"><rect width="100%" height="100%" fill="white"/>${parts.join('')}</svg>`;
    void saveFile(`${fileBaseFor(song)}-lead-sheet.svg`, new Blob([svg], { type: 'image/svg+xml' })).catch(() => {});
  }

  return (
    <section className="panel lead-sheet-panel" aria-labelledby="lead-sheet-heading">
      <div className="toolbar">
        <h2 id="lead-sheet-heading">Lead sheet</h2>
        <button className="primary" disabled={state !== 'ready'} onClick={print}>
          Print or save as PDF
        </button>
        <button disabled={state !== 'ready'} onClick={saveSvg}>
          Save as picture (SVG)
        </button>
        {onClose && (
          <button className="quiet" onClick={onClose}>
            Close
          </button>
        )}
      </div>
      <p className="muted hint">
        The whole song in its song order. To get a PDF, choose “Save as PDF” as the printer in the print window.
      </p>
      {state === 'loading' && <p className="muted">Drawing the lead sheet…</p>}
      {state === 'error' && <p className="error">The lead sheet could not be drawn: {error}</p>}
      <div className="lead-sheet" ref={box} />
    </section>
  );
}
