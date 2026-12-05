import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BuddyPeek, Button } from '@plop-ui/react';

import { markTutorialComplete } from './tutorial-storage';

type Advance =
  | { kind: 'next' }
  | { kind: 'click'; selector: string }
  | { kind: 'scratch' };

type TutorialStep = {
  title: string;
  text: string;
  action: string;
  target?: string;
  advance: Advance;
  onNext?: () => void;
};

const steps: TutorialStep[] = [
  {
    title: 'Your objective',
    text: 'This is the snippet. You have to locate this snippet on the world map.',
    action: 'Tap the snippet to open it before the timer runs out.',
    target: '.challenge-preview-button',
    advance: { kind: 'click', selector: '.challenge-preview-button' },
  },
  {
    title: 'Scratching',
    text: 'You can scratch through the snippet to view more of the map.',
    action: 'Drag across the foil to scratch a little.',
    target: '.challenge-scratch-cover',
    advance: { kind: 'scratch' },
  },
  {
    title: 'Scoring',
    text: 'Be stingy with your scratches though, because the unscratched portion carries bonus points.',
    action: '',
    target: '.challenge-progress',
    advance: { kind: 'next' },
  },
  {
    title: 'Hints',
    text: 'The land survey describes the snippet: ocean cover, countries, population density and temperature, plus the number of lakes, rivers, mountains and forests.',
    action: '',
    target: '.challenge-dialog-clues',
    advance: { kind: 'next' },
  },
  {
    title: 'Solving the puzzle',
    text: 'Look for geographical clues such as coastlines, borders, rivers, mountains and forests, and match the snippet to a location on the world map.',
    action: '',
    advance: { kind: 'next' },
    onNext: () => {
      document.querySelector<HTMLButtonElement>('.challenge-close')?.click();
    },
  },
  {
    title: 'Filters',
    text: 'Filters help your hunt and apply to both the world map and the snippet. Population density ($100), temperature ($200) and country colors ($500) cost base points, charged once per round the first time you turn them on.',
    action: 'Open the filters and toggle one.',
    target: '.map-filters',
    advance: { kind: 'click', selector: '.map-filter-button' },
  },
  {
    title: 'Place your marker',
    text: 'Click the map where you think the snippet is to place your marker, then submit your guess.',
    action: 'Place a marker and press Submit guess.',
    advance: { kind: 'click', selector: '.challenge-submit-button' },
  },
];

type Layout = { spotlight: { top: number; left: number; width: number; height: number } | null; top: number; left: number };

const sameLayout = (a: Layout, b: Layout) => a.top === b.top && a.left === b.left
  && a.spotlight?.top === b.spotlight?.top && a.spotlight?.left === b.spotlight?.left
  && a.spotlight?.width === b.spotlight?.width && a.spotlight?.height === b.spotlight?.height;

export const Tutorial = ({ onFinish }: { onFinish: () => void }) => {
  const [index, setIndex] = useState(0);
  const [dialog] = useState(() => {
    const element = document.querySelector('.challenge-dialog');
    return element instanceof HTMLDialogElement ? element : null;
  });
  const [dialogOpen, setDialogOpen] = useState(() => dialog?.open ?? false);
  const [layout, setLayout] = useState<Layout>({ spotlight: null, top: 0, left: 0 });
  const cardRef = useRef<HTMLDivElement>(null);
  const step = steps[index];
  const last = index === steps.length - 1;

  const finish = () => {
    markTutorialComplete();
    onFinish();
  };
  const advance = () => {
    step?.onNext?.();
    if (last) finish();
    else setIndex(index + 1);
  };
  const advanceRef = useRef(advance);
  useEffect(() => {
    advanceRef.current = advance;
  });

  useEffect(() => {
    const onTimeout = () => onFinish();
    document.addEventListener('challenge:timeout', onTimeout);
    return () => document.removeEventListener('challenge:timeout', onTimeout);
  }, [onFinish]);

  useEffect(() => {
    if (!dialog) return;
    const observer = new MutationObserver(() => setDialogOpen(dialog.open));
    observer.observe(dialog, { attributes: true, attributeFilter: ['open'] });
    return () => observer.disconnect();
  }, [dialog]);

  useEffect(() => {
    if (step?.advance.kind !== 'click') return;
    const { selector } = step.advance;
    const onClick = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest(selector)) advanceRef.current();
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [step]);

  useEffect(() => {
    if (step?.advance.kind !== 'scratch') return;
    const bar = document.querySelector('.challenge-progress');
    if (!bar) return;
    const observer = new MutationObserver(() => {
      if (Number(bar.getAttribute('aria-valuenow')) < 99.5) advanceRef.current();
    });
    observer.observe(bar, { attributes: true, attributeFilter: ['aria-valuenow'] });
    return () => observer.disconnect();
  }, [step]);

  useEffect(() => {
    let frame = 0;
    let previous: Layout = { spotlight: null, top: 0, left: 0 };
    const update = () => {
      const card = cardRef.current;
      const found = step?.target ? document.querySelector(step.target) : null;
      const rect = found?.getBoundingClientRect();
      const box = rect && rect.width > 0 && rect.height > 0 ? rect : null;
      if (card) {
        const width = card.offsetWidth;
        const height = card.offsetHeight + 44;
        const viewportWidth = window.innerWidth;
        const viewportHeight = window.innerHeight;
        let top = viewportHeight - height - 16;
        let left = (viewportWidth - width) / 2;
        if (box) {
          left = Math.min(Math.max(box.left + box.width / 2 - width / 2, 8), Math.max(8, viewportWidth - width - 8));
          if (box.top >= height + 12) top = box.top - height - 8;
          else if (viewportHeight - box.bottom >= height + 12) top = box.bottom + 8;
        }
        const next: Layout = {
          spotlight: box ? { top: box.top - 4, left: box.left - 4, width: box.width + 8, height: box.height + 8 } : null,
          top: Math.round(top),
          left: Math.round(left),
        };
        if (!sameLayout(previous, next)) {
          previous = next;
          setLayout(next);
        }
      }
      frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [step, dialogOpen]);

  useEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const onClick = (event: MouseEvent) => {
      const action = event.target instanceof Element ? event.target.closest('[data-tutorial-action]') : null;
      if (action?.getAttribute('data-tutorial-action') === 'skip') finish();
      if (action?.getAttribute('data-tutorial-action') === 'next') advanceRef.current();
    };
    card.addEventListener('click', onClick);
    return () => card.removeEventListener('click', onClick);
  });

  if (!step) return null;
  const needsDialog = index >= 1 && index <= 3 && !dialogOpen;
  const ui: ReactNode = (
    <div className="tutorial-layer">
      {layout.spotlight && <div className="tutorial-spotlight" style={layout.spotlight} />}
      <div className="tutorial-card-wrap" ref={cardRef} style={{ top: layout.top, left: layout.left }}>
        <BuddyPeek mood="preview" size="sm">
          <div className="tutorial-card" role="dialog" aria-label="Tutorial">
            <p className="tutorial-step">{index + 1} / {steps.length} · {step.title}</p>
            <p className="tutorial-text">{step.text}</p>
            {step.action && <p className="tutorial-action">{step.action}</p>}
            {needsDialog && <p className="tutorial-action">Tap the snippet to reopen it.</p>}
            <div className="tutorial-buttons">
              <span data-tutorial-action="skip"><Button variant="plain" size="sm">Skip</Button></span>
              {step.advance.kind === 'next' && (
                <span data-tutorial-action="next"><Button variant="tomato" size="sm">{last ? 'Done' : 'Next'}</Button></span>
              )}
            </div>
          </div>
        </BuddyPeek>
      </div>
    </div>
  );
  return dialog && dialogOpen ? createPortal(ui, dialog) : ui;
};
