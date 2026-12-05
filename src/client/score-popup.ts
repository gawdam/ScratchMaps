import { Building, Car, Footprints, Plane, type SketchIconData } from '@matita/icons';
import { matitaSvg } from './icon-svg';
import { playChime, playClick } from './ui-sound';

export type DistanceTier = { title: string; icon: SketchIconData };

export const distanceTier = (km: number): DistanceTier => {
  if (km < 10) return { title: 'Walking distance!', icon: Footprints };
  if (km < 100) return { title: 'Within city limits!', icon: Building };
  if (km < 500) return { title: 'Can drive there!', icon: Car };
  return { title: 'One flight away!', icon: Plane };
};

export type ScorePopupInput = {
  distanceKm: number;
  timeTaken: number;
  base: number;
  hintCost: number;
  multiplier: number;
  final: number;
};

const stepDelayMs = 650;

/** Shows the score as a ruled-paper calculation whose lines appear one by one. Returns a disposer. */
export const showScorePopup = (parent: HTMLElement, input: ScorePopupInput): (() => void) => {
  const tier = distanceTier(input.distanceKm);
  const popup = document.createElement('div');
  popup.className = 'score-popup';
  popup.setAttribute('role', 'dialog');
  popup.setAttribute('aria-label', 'Score');
  const rows = [
    `<div class="score-row score-time">Solved in ${input.timeTaken} seconds</div>`,
    `<div class="score-row score-title"><span class="score-tier-icon">${matitaSvg(tier.icon, '#1f3a8a', 30)}</span><span>${tier.title}</span></div>`,
    `<div class="score-row score-distance">${Math.round(input.distanceKm).toLocaleString()} km away</div>`,
    `<div class="score-row">Base score = <b>${input.base.toLocaleString()}</b></div>`,
    ...(input.hintCost > 0 ? [`<div class="score-row">Filters = <b>−${input.hintCost.toLocaleString()}</b></div>`] : []),
    `<div class="score-row">Multiplier = <b>× ${input.multiplier.toFixed(2)}</b></div>`,
    `<div class="score-row score-total"><span>Total = <b>${input.final.toLocaleString()}</b></span></div>`,
  ];
  popup.innerHTML = `${rows.join('')}<button type="button" class="score-close">Continue</button>`;
  parent.append(popup);

  const timers: ReturnType<typeof setTimeout>[] = [];
  const items = [...popup.querySelectorAll<HTMLElement>('.score-row')];
  items.forEach((item, index) => {
    timers.push(
      setTimeout(() => {
        item.classList.add('score-show');
        if (index === items.length - 1) playChime();
        else playClick();
      }, 150 + index * stepDelayMs)
    );
  });
  timers.push(
    setTimeout(() => popup.querySelector('.score-close')?.classList.add('score-show'), 150 + items.length * stepDelayMs)
  );

  const dispose = () => {
    for (const timer of timers) clearTimeout(timer);
    popup.remove();
  };
  popup.querySelector('.score-close')?.addEventListener('click', dispose);
  return dispose;
};
