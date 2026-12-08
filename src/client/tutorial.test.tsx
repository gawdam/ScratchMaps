import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Tutorial } from './tutorial';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.removeItem('scratchmaps-tutorial-complete');
  document.body.replaceChildren();
});

describe('tutorial', () => {
  it.each(['Done', 'Submit', 'Submit after marker'])('guides the player to marker placement and finishes with %s', async (finishAction) => {
    vi.useFakeTimers();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    document.body.innerHTML = `
      <dialog class="challenge-dialog" open>
        <div class="challenge-brand">Scratch Maps</div>
        <div class="challenge-large-frame"><canvas class="challenge-scratch-cover"></canvas></div>
        <div class="challenge-progress"><span class="challenge-multiplier">2.00x</span></div>
        <div class="challenge-dialog-clues"></div>
        <fieldset class="challenge-eraser"></fieldset>
        <button class="challenge-close"></button>
      </dialog>
      <div class="world-map"></div>
      <div class="map-filters">
        <button class="map-filters-toggle" aria-expanded="false"></button>
        <div class="map-filters-panel" hidden>
          <button class="map-filter-button"></button><button class="map-filter-button"></button>
        </div>
      </div>
      <div class="challenge-guess-survey"></div>
      <button class="challenge-submit-button"></button>
      <div id="tutorial-root"></div>
    `;
    const dialog = document.querySelector<HTMLDialogElement>('.challenge-dialog');
    const toggle = document.querySelector<HTMLButtonElement>('.map-filters-toggle');
    const panel = document.querySelector<HTMLElement>('.map-filters-panel');
    const filters = document.querySelector<HTMLElement>('.map-filters');
    const rootElement = document.querySelector('#tutorial-root');
    if (!dialog || !toggle || !panel || !filters || !rootElement) throw new Error('Missing tutorial test elements.');
    dialog.querySelector('.challenge-close')?.addEventListener('click', () => { dialog.open = false; });
    toggle.addEventListener('click', () => {
      panel.hidden = !panel.hidden;
      toggle.setAttribute('aria-expanded', String(!panel.hidden));
    });
    for (const element of document.querySelectorAll<HTMLElement>('.challenge-large-frame, .challenge-scratch-cover, .challenge-progress, .challenge-dialog-clues, .challenge-eraser, .map-filters-toggle, .map-filter-button, .challenge-submit-button, .world-map')) {
      vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 180, 90));
    }
    const filterBounds = vi.spyOn(filters, 'getBoundingClientRect').mockReturnValue(new DOMRect(960, 80, 54, 300));
    const multiplier = document.querySelector<HTMLElement>('.challenge-multiplier');
    const guessSurvey = document.querySelector<HTMLElement>('.challenge-guess-survey');
    if (!multiplier || !guessSurvey) throw new Error('Missing tutorial targets.');
    vi.spyOn(multiplier, 'getBoundingClientRect').mockReturnValue(new DOMRect(400, 200, 60, 20));
    vi.spyOn(guessSurvey, 'getBoundingClientRect').mockReturnValue(new DOMRect(300, 240, 240, 60));
    const firstFilter = panel.querySelector<HTMLElement>('.map-filter-button');
    if (!firstFilter) throw new Error('Missing first filter.');
    vi.spyOn(firstFilter, 'getBoundingClientRect').mockReturnValue(new DOMRect(300, 200, 80, 40));
    const finish = vi.fn();
    const root = createRoot(rootElement);
    const next = async () => {
      await act(async () => { document.querySelector<HTMLButtonElement>('[data-tutorial-action="next"] button')?.click(); });
    };
    const advanceFrame = async () => {
      await act(async () => { await vi.advanceTimersByTimeAsync(32); });
    };
    try {
      await act(async () => { root.render(<Tutorial onFinish={finish} />); });
      let card = document.querySelector<HTMLElement>('.tutorial-card-wrap');
      if (!card) throw new Error('Missing tutorial card.');
      Object.defineProperties(card, { offsetWidth: { value: 300 }, offsetHeight: { value: 180 } });
      await advanceFrame();
      expect(document.querySelector('.tutorial-card')?.textContent).toContain('Your goal is to locate the "X" on the map.');
      expect(document.querySelector('.tutorial-arrow')).not.toBeNull();
      expect(document.querySelector('.tutorial-arrow svg')?.getAttribute('stroke-width')).toBe('4');
      expect(document.querySelector('.tutorial-spotlight')).toBeNull();

      await next();
      await advanceFrame();
      expect(document.querySelector('.tutorial-pointer-scratch')).not.toBeNull();
      expect(dialog.classList.contains('tutorial-scratching')).toBe(false);
      expect(dialog.style.getPropertyValue('--tutorial-scratch-offset')).toBe('');
      expect(dialog.querySelector('.challenge-brand')?.textContent).toBe('Scratch Maps');
      await act(async () => { document.dispatchEvent(new Event('challenge:scratch-started')); });
      expect(document.querySelector('.tutorial-pointer-scratch')).toBeNull();
      expect(document.querySelector('.tutorial-step')?.textContent).toContain('2 / 10');
      await act(async () => { document.dispatchEvent(new Event('challenge:scratch-cancelled')); });
      expect(document.querySelector('.tutorial-pointer-scratch')).not.toBeNull();
      await act(async () => { document.dispatchEvent(new Event('challenge:scratch-started')); });
      await act(async () => { document.dispatchEvent(new Event('challenge:scratch-complete')); });
      expect(document.querySelector('.tutorial-step')?.textContent).toContain('3 / 10');
      expect(dialog.classList.contains('tutorial-scratching')).toBe(false);
      await advanceFrame();
      expect(document.querySelector<HTMLElement>('.tutorial-arrow')?.style.left).toBe('412px');
      expect(document.querySelector<HTMLElement>('.tutorial-arrow')?.style.top).toBe('158px');

      await next();
      await advanceFrame();
      expect(document.querySelector('.tutorial-step')?.textContent).toContain('4 / 10');
      expect(document.querySelector('.tutorial-text')?.textContent).toBe('You can control the size of your brush by choosing among the 4 options.');
      expect(document.querySelector<HTMLElement>('.tutorial-arrow')?.style.top).toBe('58px');
      await next();
      await advanceFrame();
      expect(document.querySelector('.tutorial-step')?.textContent).toContain('5 / 10');
      expect(card.style.top).toBe('206px');
      expect(document.querySelectorAll('.tutorial-hints tbody tr')).toHaveLength(8);
      expect(document.querySelector('.tutorial-hints')?.textContent).toContain('Ocean cover');
      await next();
      await next();
      card = document.querySelector<HTMLElement>('.tutorial-card-wrap');
      if (!card) throw new Error('Missing tutorial card after closing the snippet.');
      Object.defineProperties(card, { offsetWidth: { value: 300 }, offsetHeight: { value: 180 } });
      await advanceFrame();
      expect(document.querySelector('.tutorial-step')?.textContent).toContain('7 / 10');
      expect(document.querySelector('.tutorial-pointer-click')).not.toBeNull();
      expect(document.querySelector<HTMLElement>('.tutorial-pointer-click')?.style.left).toBe('154px');
      await act(async () => { toggle.click(); });
      await advanceFrame();
      expect(document.querySelector('.tutorial-step')?.textContent).toContain('7 / 10');
      expect(card.style.top).toBe('396px');
      expect(document.querySelector<HTMLElement>('.tutorial-pointer-click')?.style.left).toBe('324px');
      filterBounds.mockReturnValue(new DOMRect(960, 80, 54, 650));
      await advanceFrame();
      expect(card.style.left).toBe('652px');
      const filterButtons = panel.querySelectorAll<HTMLButtonElement>('.map-filter-button');
      await act(async () => { filterButtons[1]?.click(); });
      expect(document.querySelector('.tutorial-step')?.textContent).toContain('7 / 10');
      await act(async () => { filterButtons[0]?.click(); });
      expect(document.querySelector('.tutorial-step')?.textContent).toContain('8 / 10');
      await act(async () => { document.dispatchEvent(new Event('challenge:marker-placed')); });
      expect(document.querySelector('.tutorial-step')?.textContent).toContain('9 / 10');
      expect(document.querySelector('.tutorial-text')?.textContent).toBe('Hints turn green if they match the number on the snippet.');
      await advanceFrame();
      expect(document.querySelector<HTMLElement>('.tutorial-arrow')?.style.left).toBe('402px');
      expect(document.querySelector<HTMLElement>('.tutorial-arrow')?.style.top).toBe('198px');
      expect(finish).not.toHaveBeenCalled();
      if (finishAction !== 'Submit after marker') {
        await next();
        expect(document.querySelector('.tutorial-step')?.textContent).toContain('10 / 10');
        expect(document.querySelector('.tutorial-text')?.textContent).toContain("Yaay! You're now ready");
      }
      if (finishAction === 'Done') await next();
      else await act(async () => { document.querySelector<HTMLButtonElement>('.challenge-submit-button')?.click(); });
      expect(finish).toHaveBeenCalledOnce();
    } finally {
      await act(async () => { root.unmount(); });
    }
  });
});
