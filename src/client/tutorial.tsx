import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BuddyPeek, Button } from '@plop-ui/react';
import { ArrowDown, ArrowLeft, ArrowRight, Droplet, Fish, Flag, Mountain, MousePointer, Thermometer, Tree, Users, Waves } from '@matita/icons';

import { matitaSvg } from './icon-svg';
import { markTutorialComplete } from './tutorial-storage';

type Advance =
  | { kind: 'next' }
  | { kind: 'scratch' }
  | { kind: 'filters' }
  | { kind: 'marker' };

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
    text: 'Below is a snippet taken from the world map. Your goal is to locate the "X" on the map.',
    action: '',
    target: '.challenge-large-frame',
    advance: { kind: 'next' },
  },
  {
    title: 'Scratching',
    text: 'You can scratch through the snippet to reveal more of the map.',
    action: 'Drag across the foil to scratch a little.',
    target: '.challenge-scratch-cover',
    advance: { kind: 'scratch' },
  },
  {
    title: 'Scoring',
    text: 'Be stingy with your scratches though, because the unscratched portion carries bonus points.',
    action: '',
    target: '.challenge-multiplier',
    advance: { kind: 'next' },
  },
  {
    title: 'Brush size',
    text: 'You can control the size of your brush by choosing among the 4 options.',
    action: '',
    target: '.challenge-eraser',
    advance: { kind: 'next' },
  },
  {
    title: 'Hints',
    text: 'There are some hints to help you out:',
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
    text: 'Filters help your hunt and apply to both the world map and the snippet. Temperature and country colors cost 500p each, charged once per round the first time you turn them on.',
    action: 'Open the filters and toggle one.',
    target: '.map-filters-toggle',
    advance: { kind: 'filters' },
  },
  {
    title: 'Place your marker',
    text: 'Click the map where you think the snippet is to place your marker.',
    action: 'Place a marker on the map.',
    target: '.world-map',
    advance: { kind: 'marker' },
  },
  {
    title: 'Matching hints',
    text: 'Hints turn green if they match the number on the snippet.',
    action: '',
    target: '.challenge-guess-survey',
    advance: { kind: 'next' },
  },
  {
    title: 'Ready to play!',
    text: "Yaay! You're now ready to do this on your own. Submit your guess by clicking on the button at the bottom. Play the free wander mode for some practice before you take on the daily game. Note: The games have a timer of 2 mins",
    action: '',
    target: '.challenge-submit-button',
    advance: { kind: 'next' },
  },
];

const hints = [
  { icon: Waves, className: 'challenge-ocean-clue', label: 'Ocean cover', description: '% of ocean on the map' },
  { icon: Flag, className: 'challenge-countries-clue', label: 'Countries', description: '# countries' },
  { icon: Users, className: 'challenge-population-clue', label: 'Population', description: 'Population density' },
  { icon: Thermometer, className: 'challenge-temperature-clue', label: 'Temperature', description: 'Average land temperature' },
  { icon: Fish, className: 'challenge-lakes-clue', label: 'Lakes', description: '# lakes' },
  { icon: Droplet, className: 'challenge-rivers-clue', label: 'Rivers', description: '# rivers' },
  { icon: Mountain, className: 'challenge-mountains-clue', label: 'Mountains', description: '# mountains' },
  { icon: Tree, className: 'challenge-forests-clue', label: 'Forests', description: '# forests' },
];

type TargetBox = { top: number; left: number; width: number; height: number };
type Layout = { target: TargetBox | null; top: number; left: number };

const sameLayout = (a: Layout, b: Layout) => a.top === b.top && a.left === b.left
  && a.target?.top === b.target?.top && a.target?.left === b.target?.left
  && a.target?.width === b.target?.width && a.target?.height === b.target?.height;

export const Tutorial = ({ onFinish }: { onFinish: () => void }) => {
  const [index, setIndex] = useState(0);
  const [dialog] = useState(() => {
    const element = document.querySelector('.challenge-dialog');
    return element instanceof HTMLDialogElement ? element : null;
  });
  const [dialogOpen, setDialogOpen] = useState(() => dialog?.open ?? false);
  const [layout, setLayout] = useState<Layout>({ target: null, top: 0, left: 0 });
  const [scratchStarted, setScratchStarted] = useState(false);
  const [filterExpanded, setFilterExpanded] = useState(false);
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
    if (step?.advance.kind !== 'filters') return;
    const toggle = document.querySelector('.map-filters-toggle');
    if (!toggle) return;
    const update = () => setFilterExpanded(toggle.getAttribute('aria-expanded') === 'true');
    update();
    const observer = new MutationObserver(update);
    observer.observe(toggle, { attributes: true, attributeFilter: ['aria-expanded'] });
    const onClick = (event: MouseEvent) => {
      if (toggle.getAttribute('aria-expanded') === 'true'
        && event.target instanceof Element
        && event.target.closest('.map-filters-panel .map-filter-button:first-child')) advanceRef.current();
    };
    document.addEventListener('click', onClick, true);
    return () => {
      observer.disconnect();
      document.removeEventListener('click', onClick, true);
    };
  }, [step]);

  useEffect(() => {
    if (step?.advance.kind !== 'scratch') return;
    const onStart = () => setScratchStarted(true);
    const onCancel = () => setScratchStarted(false);
    const onComplete = () => advanceRef.current();
    document.addEventListener('challenge:scratch-started', onStart);
    document.addEventListener('challenge:scratch-cancelled', onCancel);
    document.addEventListener('challenge:scratch-complete', onComplete);
    return () => {
      document.removeEventListener('challenge:scratch-started', onStart);
      document.removeEventListener('challenge:scratch-cancelled', onCancel);
      document.removeEventListener('challenge:scratch-complete', onComplete);
    };
  }, [step]);

  useEffect(() => {
    if (step?.advance.kind !== 'marker') return;
    const onMarker = () => advanceRef.current();
    document.addEventListener('challenge:marker-placed', onMarker);
    return () => document.removeEventListener('challenge:marker-placed', onMarker);
  }, [step]);

  useEffect(() => {
    if (index < 8) return;
    const onSubmit = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest('.challenge-submit-button')) {
        markTutorialComplete();
        onFinish();
      }
    };
    document.addEventListener('click', onSubmit, true);
    return () => document.removeEventListener('click', onSubmit, true);
  }, [index, onFinish]);

  const targetSelector = index <= 4 && !dialogOpen
    ? '.challenge-preview-button'
    : step?.advance.kind === 'filters' && filterExpanded
      ? '.map-filters-panel .map-filter-button:first-child'
      : step?.target;

  useEffect(() => {
    let frame = 0;
    let previous: Layout = { target: null, top: 0, left: 0 };
    const update = () => {
      const card = cardRef.current;
      const found = targetSelector ? document.querySelector(targetSelector) : null;
      const rect = found?.getBoundingClientRect();
      const box = rect && rect.width > 0 && rect.height > 0 ? rect : null;
      const protectedElement = step?.target === '.challenge-dialog-clues' && dialogOpen
        ? found
        : step?.advance.kind === 'filters' && filterExpanded
          ? document.querySelector('.map-filters')
          : null;
      const protectedRect = protectedElement?.getBoundingClientRect();
      const protectedBox = protectedRect && protectedRect.width > 0 && protectedRect.height > 0 ? protectedRect : null;
      if (card) {
        const width = card.offsetWidth;
        const height = card.offsetHeight;
        const viewportWidth = window.innerWidth;
        const viewportHeight = window.innerHeight;
        let top = viewportHeight - height - 16;
        let left = (viewportWidth - width) / 2;
        if (step?.advance.kind === 'scratch') {
          top = 8;
          if (box && box.left >= width + 16) left = 8;
          else if (box && viewportWidth - box.right >= width + 16) left = viewportWidth - width - 8;
        } else if (protectedBox) {
          left = Math.min(Math.max(protectedBox.left + protectedBox.width / 2 - width / 2, 8), Math.max(8, viewportWidth - width - 8));
          if (protectedBox.bottom + 16 + height <= viewportHeight - 8) {
            top = protectedBox.bottom + 16;
          } else if (protectedBox.left >= width + 16) {
            left = protectedBox.left - width - 8;
            top = Math.min(Math.max(protectedBox.top, 8), Math.max(8, viewportHeight - height - 8));
          } else if (protectedBox.top >= height + 16) {
            top = protectedBox.top - height - 8;
          } else {
            top = Math.max(8, viewportHeight - height - 8);
          }
        } else if (box) {
          left = Math.min(Math.max(box.left + box.width / 2 - width / 2, 8), Math.max(8, viewportWidth - width - 8));
          if (box.top >= height + 50) top = box.top - height - 50;
          else if (viewportHeight - box.bottom >= height + 12) top = box.bottom + 8;
        }
        const next: Layout = {
          target: box ? { top: box.top, left: box.left, width: box.width, height: box.height } : null,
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
  }, [step, targetSelector, dialogOpen, filterExpanded]);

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
  const needsDialog = index <= 4 && !dialogOpen;
  const box = layout.target;
  const arrowDirection = step.advance.kind === 'marker' || (box && box.top >= 46) ? 'down'
    : box && box.left >= 46 ? 'right' : 'left';
  const arrowIcon = arrowDirection === 'down' ? ArrowDown : arrowDirection === 'right' ? ArrowRight : ArrowLeft;
  const arrowStyle = box && step.advance.kind === 'marker' ? {
    top: box.top + box.height / 2 - 54,
    left: box.left + box.width / 2 - 18,
  } : box ? {
    top: arrowDirection === 'down' ? box.top - 42 : box.top + box.height / 2 - 18,
    left: arrowDirection === 'down' ? box.left + box.width / 2 - 18
      : arrowDirection === 'right' ? box.left - 42 : box.left + box.width + 6,
  } : undefined;
  const showPointer = box && ((step.advance.kind === 'scratch' && dialogOpen && !scratchStarted) || step.advance.kind === 'filters');
  const ui: ReactNode = (
    <div className="tutorial-layer">
      {box && <span className="tutorial-arrow" style={arrowStyle} aria-hidden="true" dangerouslySetInnerHTML={{ __html: matitaSvg(arrowIcon, 'currentColor', 36, 4) }} />}
      {showPointer && (
        <span
          className={`tutorial-pointer ${step.advance.kind === 'scratch' ? 'tutorial-pointer-scratch' : 'tutorial-pointer-click'}`}
          style={{ top: box.top + box.height * 0.35, left: box.left + box.width * 0.3 }}
          aria-hidden="true"
          dangerouslySetInnerHTML={{ __html: matitaSvg(MousePointer, 'currentColor', 32) }}
        />
      )}
      <div className={`tutorial-card-wrap${index === 4 ? ' tutorial-card-wrap-hints' : ''}${step.advance.kind === 'scratch' ? ' tutorial-card-wrap-scratch' : ''}${step.advance.kind === 'filters' && filterExpanded ? ' tutorial-card-wrap-filters-open' : ''}`} ref={cardRef} style={{ top: layout.top, left: layout.left }}>
        <BuddyPeek mood="preview" size="sm">
          <div className={`tutorial-card${index === 4 ? ' tutorial-card-hints' : ''}`} role="dialog" aria-label="Tutorial">
            <p className="tutorial-step">{index + 1} / {steps.length} · {step.title}</p>
            <p className="tutorial-text">{step.text}</p>
            {index === 4 && (
              <table className="tutorial-hints">
                <tbody>
                  {hints.map(({ icon, className, label, description }) => (
                    <tr key={label}>
                      <td><span className={`challenge-clue ${className}`}><span aria-hidden="true" dangerouslySetInnerHTML={{ __html: matitaSvg(icon, 'currentColor', 18) }} /></span></td>
                      <th scope="row">{label}</th><td>{description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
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
