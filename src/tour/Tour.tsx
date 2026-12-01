import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { TOUR_STEPS } from './steps';

const find = (name?: string) => (name ? document.querySelector<HTMLElement>(`[data-tour="${name}"]`) : null);

/**
 * Text bubbles that walk through the app. Each bubble points at a part of
 * the screen (highlighted) and has Back, Next and Skip.
 */
export function Tour({ onClose }: { onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<DOMRect | null>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const step = TOUR_STEPS[index];
  const last = index === TOUR_STEPS.length - 1;

  // Skip steps whose part of the screen isn't there (for example, no section is open).
  // A waiting step is shown while its target is there, and moves on once the thing it waits for appears.
  useEffect(() => {
    const tick = () => {
      if (step.waitFor && find(step.waitFor)) setIndex((i) => i + 1);
      const el = find(step.target);
      setBox(el ? el.getBoundingClientRect() : null);
    };
    const el = find(step.target);
    if (step.target && !el && !step.waitFor) {
      setIndex((i) => Math.min(i + 1, TOUR_STEPS.length - 1));
      return;
    }
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    tick();
    const timer = setInterval(tick, 250);
    window.addEventListener('resize', tick);
    window.addEventListener('scroll', tick, true);
    return () => {
      clearInterval(timer);
      window.removeEventListener('resize', tick);
      window.removeEventListener('scroll', tick, true);
    };
  }, [step]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Put the bubble below the highlighted part if there's room, otherwise above, otherwise in the middle.
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    const b = bubble.current;
    if (!b) return;
    const w = b.offsetWidth;
    const h = b.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (!box) return setPos({ top: Math.max(16, (vh - h) / 2), left: Math.max(16, (vw - w) / 2) });
    const left = Math.min(Math.max(16, box.left), vw - w - 16);
    const below = box.bottom + 12;
    const above = box.top - h - 12;
    const top = below + h < vh ? below : above > 0 ? above : Math.max(16, vh - h - 16);
    setPos({ top, left });
  }, [box, index]);

  return (
    <div className="tour" role="dialog" aria-modal="false" aria-labelledby="tour-title">
      {box && (
        <div
          className="tour-highlight"
          style={{ top: box.top - 6, left: box.left - 6, width: box.width + 12, height: box.height + 12 }}
        />
      )}
      <div ref={bubble} className="tour-bubble" style={pos ? { top: pos.top, left: pos.left } : { visibility: 'hidden' }}>
        <p className="tour-count muted">
          {index + 1} of {TOUR_STEPS.length}
        </p>
        <h2 id="tour-title">{step.title}</h2>
        <p>{step.text}</p>
        <div className="toolbar">
          {index > 0 && !step.waitFor && !TOUR_STEPS[index - 1].waitFor && (
            <button className="quiet" onClick={() => setIndex(index - 1)}>
              Back
            </button>
          )}
          {step.waitFor ? (
            <span className="muted">Waiting for you to click it…</span>
          ) : (
            <button className="primary" autoFocus onClick={() => (last ? onClose() : setIndex(index + 1))}>
              {last ? 'Done' : 'Next'}
            </button>
          )}
          {!last && (
            <button className="quiet" onClick={onClose}>
              Skip tour
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
