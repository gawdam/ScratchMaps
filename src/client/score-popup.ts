import { Building, Car, Footprints, Map, MessageCircle, Plane, type SketchIconData } from '@matita/icons';
import { matitaSvg } from './icon-svg';
import { playChime, playClick } from './ui-sound';
import type { DailyLeaderboard } from '../shared/daily-game';

export type DistanceTier = { title: string; icon: SketchIconData };

export const distanceTier = (km: number): DistanceTier => {
  if (km < 10) return { title: 'Walking distance!', icon: Footprints };
  if (km < 100) return { title: 'Within city limits!', icon: Building };
  if (km < 500) return { title: 'Can drive there!', icon: Car };
  return { title: 'One flight away!', icon: Plane };
};

export type ScorePopupInput = {
  distanceKm: number;
  timeTaken?: number;
  base: number;
  hintCost: number;
  multiplier: number;
  final: number;
};

const stepDelayMs = 650;

export const scoreRows = (input: ScorePopupInput): string[] => {
  const tier = distanceTier(input.distanceKm);
  return [
    ...(input.timeTaken === undefined ? [] : [`<div class="score-row score-time">Solved in <span class="score-number">${input.timeTaken}</span> seconds</div>`]),
    `<div class="score-row score-title"><span class="score-tier-icon">${matitaSvg(tier.icon, '#1f3a8a', 30)}</span><span>${tier.title}</span></div>`,
    `<div class="score-row score-distance"><span class="score-number">${Math.round(input.distanceKm).toLocaleString()}</span> km away</div>`,
    `<div class="score-row">Base score = <b class="score-number">${input.base.toLocaleString()}</b></div>`,
    ...(input.hintCost > 0 ? [`<div class="score-row">Filters = <b>−<span class="score-number">${input.hintCost.toLocaleString()}</span></b></div>`] : []),
    `<div class="score-row">Multiplier = <b>× <span class="score-number">${input.multiplier.toFixed(2)}</span></b></div>`,
    `<div class="score-row score-total"><span>Total = <b class="score-number">${input.final.toLocaleString()}</b></span></div>`,
  ];
};

type RankDisplay = Pick<DailyLeaderboard, 'own' | 'total' | 'unranked'>;

export const rankMarkup = ({ own, total, unranked }: RankDisplay): string =>
  `Rank #<span class="score-number">${own.rank.toLocaleString()}</span>${unranked > 0 ? ' (ranked players)' : ''}` +
  (unranked === 0 && total > 100 && own.rank * 10 <= total
    ? ' <span class="score-top-tag">Top <span class="score-number">10%</span></span>' : '');

/** Shows the score as a ruled-paper calculation whose lines appear one by one. Returns a disposer. */
export const showScorePopup = (
  parent: HTMLElement, input: ScorePopupInput, onNewGame?: () => void, onClose?: (event: MouseEvent) => void,
  onResults?: () => void, loadRank?: () => Promise<RankDisplay>, onShare?: () => void
): (() => void) => {
  const popup = document.createElement('div');
  popup.className = 'score-popup score-paper';
  popup.setAttribute('role', 'dialog');
  popup.setAttribute('aria-label', 'Score');
  popup.innerHTML = `${scoreRows(input).join('')}${loadRank ? '<div class="score-row score-ranking" role="status">Loading rank...</div>' : ''}${onShare ? `<div class="score-share score-actions"><p>Share your clues with other players.</p><button type="button" class="score-share-button">${matitaSvg(MessageCircle, 'currentColor', 18)} Share your score</button></div>` : ''}<div class="score-actions"><button type="button" class="score-close">${onClose ? 'Return to post' : 'Continue'}</button>${onNewGame ? '<button type="button" class="score-new-game">New game</button>' : ''}${onResults ? `<button type="button" class="score-results">${matitaSvg(Map, 'currentColor', 18)} Show results</button>` : ''}</div>`;
  parent.append(popup);
  let disposed = false;
  const ranking = popup.querySelector<HTMLElement>('.score-ranking');
  if (ranking && loadRank) {
    void loadRank().then((leaderboard) => {
      if (!disposed) ranking.innerHTML = rankMarkup(leaderboard);
    }).catch((error: unknown) => {
      if (disposed) return;
      console.error('Unable to load daily rank:', error);
      ranking.textContent = 'Rank unavailable.';
    });
  }

  const timers: ReturnType<typeof setTimeout>[] = [];
  const items = [...popup.querySelectorAll<HTMLElement>('.score-row')];
  items.forEach((item, index) => {
    timers.push(
      setTimeout(() => {
        item.classList.add('score-show');
        if (item.classList.contains('score-total')) playChime();
        else playClick();
      }, 150 + index * stepDelayMs)
    );
  });
  timers.push(
    setTimeout(() => popup.querySelectorAll('.score-actions').forEach((action) => action.classList.add('score-show')), 150 + items.length * stepDelayMs)
  );

  const dispose = () => {
    disposed = true;
    for (const timer of timers) clearTimeout(timer);
    popup.remove();
  };
  popup.querySelector<HTMLButtonElement>('.score-close')?.addEventListener('click', (event) => {
    dispose();
    onClose?.(event);
  });
  popup.querySelector('.score-new-game')?.addEventListener('click', () => {
    dispose();
    onNewGame?.();
  });
  popup.querySelector('.score-results')?.addEventListener('click', () => {
    dispose();
    onResults?.();
  });
  popup.querySelector('.score-share-button')?.addEventListener('click', () => onShare?.());
  return dispose;
};
