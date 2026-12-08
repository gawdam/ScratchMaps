import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import L from 'leaflet';
import { addLocationChallenge, createGuessFootprint } from './location-challenge';
import { markerColor } from './map-style';
import { getSnippetBounds, snippetHeight, snippetWidth } from './snippet-renderer';

const temperatureLoad = vi.hoisted(() => vi.fn());
const waitForSnippet = vi.hoisted(() => vi.fn(async () => {}));
const saveDailyMock = vi.hoisted(() => vi.fn());
const finishDailyMock = vi.hoisted(() => vi.fn());
const leaderboardMock = vi.hoisted(() => vi.fn());
const journeyProgress = vi.hoisted(() => vi.fn());
const journeyReveal = vi.hoisted(() => vi.fn());
const journeyFinish = vi.hoisted(() => vi.fn());
const journeyRestore = vi.hoisted(() => vi.fn());
vi.mock('./daily-journey', () => ({
  dailyJourneyProgress: journeyProgress, dailyJourneyReveal: journeyReveal, finishDailyJourney: journeyFinish,
  restoreDailyJourneyProgress: journeyRestore,
}));
vi.mock('./trpc', () => ({
  trpc: { daily: { save: { mutate: saveDailyMock }, finish: { mutate: finishDailyMock }, leaderboard: { query: leaderboardMock } } },
}));
vi.mock('@devvit/web/client', () => ({ exitExpandedMode: vi.fn() }));
const showModalDescriptor = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
const closeDescriptor = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
beforeAll(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true, value() { this.open = true; },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true, value() { this.open = false; this.dispatchEvent(new Event('close')); },
  });
});
afterAll(() => {
  if (showModalDescriptor) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', showModalDescriptor);
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  if (closeDescriptor) Object.defineProperty(HTMLDialogElement.prototype, 'close', closeDescriptor);
  else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
});
vi.mock('./challenge-location', () => ({
  createDailyRandom: () => Math.random,
  createLocationPicker: () => () => [51.501941, -0.118668],
}));
vi.mock('./population-count', () => ({
  loadPopulationCounts: async () => ({}),
  estimatePopulation: () => 1_230_000,
  populationBracket: () => 'MEDIUM',
}));
vi.mock('./temperature-heatmap', () => ({
  loadTemperatureImage: temperatureLoad,
  drawTemperatureSnippet: vi.fn(),
  estimateAverageTemperature: () => 18.4,
}));
vi.mock('./snippet-renderer', async (importOriginal) => {
  const original = await importOriginal<typeof import('./snippet-renderer')>();
  return {
    ...original,
    createLandSurveyor: () => () => ({ oceanPercent: 20, countries: 2, lakes: 3, rivers: 2, mountains: 4, forests: 5, antarctica: false }),
    createSnippetRenderer: () => async () => {
      await waitForSnippet();
      return {
      background: 'data:image/png;base64,YmFzZQ==',
      colors: 'data:image/png;base64,Y29sb3Jz',
      foregrounds: Array.from({ length: 4 }, (_, index) => `data:image/png;base64,${btoa(`foreground${index}`)}`),
      clues: { oceanPercent: 20, countries: 2, lakes: 3, mountains: 4, forests: 5, rivers: 2 },
      };
    },
  };
});

const toggle = (map: L.Map, layer: L.Layer) => {
  const added = !map.hasLayer(layer);
  if (added) map.addLayer(layer);
  else map.removeLayer(layer);
  map.fire(added ? 'overlayadd' : 'overlayremove', { layer });
};

describe('guess footprint', () => {
  it('renders a translucent rounded box that stays aligned as the map zooms', () => {
    const container = document.createElement('div');
    Object.defineProperties(container, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
    document.body.append(container);
    const map = L.map(container, { zoomControl: false }).setView([20, 10], 5);
    map.createPane('challenge-guess');
    try {
      const bounds = getSnippetBounds(L.latLng(20, 10));
      const footprint = createGuessFootprint(bounds).addTo(map);
      const svg = footprint.getElement();
      if (!svg) throw new Error('Guess footprint was not added to the map.');
      const rect = svg.querySelector('rect');
      expect(rect?.getAttribute('fill-opacity')).toBe('0.1');
      expect(rect?.getAttribute('stroke')).toBe(markerColor);
      expect(footprint.getBounds().equals(bounds)).toBe(true);
      expect(parseFloat(svg.style.width)).toBeCloseTo(snippetWidth, 0);
      map.setZoom(6, { animate: false });
      expect(parseFloat(svg.style.width)).toBeCloseTo(snippetWidth * 2, 0);
      expect(parseFloat(svg.style.height)).toBeCloseTo(snippetHeight * 2, 0);
    } finally {
      map.remove();
      container.remove();
    }
  });
});

describe('daily challenge', () => {
  it.each(['completion', 'takeover', 'timeout', 'finish-error'])('restores progress and handles %s', async (outcome) => {
    temperatureLoad.mockResolvedValue(document.createElement('img'));
    saveDailyMock.mockReset().mockResolvedValue(true);
    finishDailyMock.mockReset().mockResolvedValue({});
    leaderboardMock.mockReset().mockResolvedValue({ own: { rank: 102, topPercent: 20 }, total: 510, unranked: 0 });
    journeyProgress.mockReset();
    journeyReveal.mockReset();
    journeyFinish.mockReset();
    journeyRestore.mockReset();
    const drawImage = vi.fn();
    const getContext = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'getContext');
    const decode = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'decode');
    const toDataURL = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'toDataURL');
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true, value: () => ({
        fillRect() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
        fill() {}, arc() {}, drawImage, stroke() {}, setLineDash() {},
        getImageData: () => ({ data: new Uint8ClampedArray([0, 0, 0, 255]) }),
      }),
    });
    Object.defineProperty(HTMLCanvasElement.prototype, 'toDataURL', { configurable: true, value: () => 'data:image/png;base64,c2F2ZWQ=' });
    Object.defineProperty(HTMLImageElement.prototype, 'decode', { configurable: true, value: async () => {} });
    const container = document.createElement('div');
    Object.defineProperties(container, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
    document.body.append(container);
    const map = L.map(container, { zoomControl: false }).setView([0, 0], 2);
    const layers = {
      coloredCountries: L.layerGroup(), rivers: L.layerGroup(), landmarkMarkers: L.layerGroup(),
      capitalMarkers: L.layerGroup(), temperature: L.layerGroup(),
    };
    vi.useFakeTimers();
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const onError = vi.fn();
    const onResults = vi.fn();
    const challenge = addLocationChallenge(map, layers, new Map(), { type: 'FeatureCollection', features: [] }, {
      mountain: { url: '', color: '', size: 1 }, forest: { url: '', color: '', size: 1 },
    }, { land: '#ffffff', ocean: '#000000' }, {
      timed: true,
      daily: {
        seed: 'post-a', session: 'session', onError, onResults,
        progress: {
          elapsedMs: 60_000, cover: 'data:image/png;base64,c2F2ZWQ=', revealed: false,
          guess: outcome === 'timeout' ? null : [20, 10], filters: ['colors'], visibleLayers: ['colors', 'rivers'],
          mapCenter: [20, 10], mapZoom: 5, dialogOpen: false, eraserSize: 64,
        },
      },
    });
    try {
      await challenge.prepare();
      expect(journeyRestore).toHaveBeenCalledWith(outcome !== 'timeout');
      expect(drawImage).toHaveBeenCalledOnce();
      expect(map.getZoom()).toBe(5);
      expect(map.getCenter().lat).toBeCloseTo(20);
      expect(map.hasLayer(layers.coloredCountries)).toBe(true);
      expect(challenge.isFilterPurchased('colors')).toBe(true);
      expect(container.querySelector<HTMLInputElement>('[name="eraser-size"][value="64"]')?.checked).toBe(true);
      expect(container.querySelector<HTMLButtonElement>('.challenge-new')?.hidden).toBe(true);
      if (outcome === 'completion') hidden.mockReturnValue(true);
      challenge.activate();
      expect(journeyProgress).not.toHaveBeenCalled();
      expect(container.querySelector('.challenge-dialog')?.hasAttribute('open')).toBe(false);
      expect(container.querySelector('.challenge-timer')?.textContent).toBe('1:00');
      if (outcome === 'timeout') {
        await vi.advanceTimersByTimeAsync(60_000);
        expect(finishDailyMock).toHaveBeenCalledOnce();
        expect(journeyFinish).toHaveBeenCalledOnce();
        expect(journeyFinish).toHaveBeenCalledWith(true);
        expect(journeyProgress).not.toHaveBeenCalled();
        const submittedGuess = finishDailyMock.mock.calls[0]?.[0].guess;
        expect(submittedGuess[0]).toBeCloseTo(20);
        expect(submittedGuess[1]).toBeCloseTo(10);
        return;
      }
      if (outcome === 'completion') {
        await vi.advanceTimersByTimeAsync(2_000);
        expect(container.querySelector('.challenge-timer')?.textContent).toBe('1:00');
        hidden.mockReturnValue(false);
        document.dispatchEvent(new Event('visibilitychange'));
      }
      if (outcome === 'takeover') {
        saveDailyMock.mockRejectedValueOnce(new Error('another window'));
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
          await vi.advanceTimersByTimeAsync(1_000);
          expect(onError).toHaveBeenCalledOnce();
          const stoppedAt = container.querySelector('.challenge-timer')?.textContent;
          await vi.advanceTimersByTimeAsync(5_000);
          expect(container.querySelector('.challenge-timer')?.textContent).toBe(stoppedAt);
          expect(finishDailyMock).not.toHaveBeenCalled();
          expect(journeyFinish).not.toHaveBeenCalled();
        } finally {
          log.mockRestore();
        }
        return;
      }
      const previewButton = container.querySelector<HTMLButtonElement>('.challenge-preview-button');
      const canvas = container.querySelector<HTMLCanvasElement>('.challenge-scratch-cover');
      if (!previewButton || !canvas) throw new Error('Missing daily snippet preview.');
      canvas.setPointerCapture = vi.fn();
      vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 560, 392));
      const pointer = (type: string, x: number) => {
        const event = new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: 5 });
        Object.defineProperty(event, 'pointerId', { value: 1 });
        return event;
      };
      previewButton.click();
      await vi.advanceTimersByTimeAsync(0);
      for (const cancelledEvent of ['pointercancel', 'lostpointercapture']) {
        saveDailyMock.mockClear();
        canvas.dispatchEvent(pointer('pointerdown', 5));
        canvas.dispatchEvent(pointer('pointermove', 20));
        canvas.dispatchEvent(pointer(cancelledEvent, 20));
        await vi.advanceTimersByTimeAsync(0);
        expect(saveDailyMock).toHaveBeenCalledOnce();
        expect(saveDailyMock.mock.calls[0]?.[0].progress.cover).toBe('data:image/png;base64,c2F2ZWQ=');
      }
      expect(journeyProgress).not.toHaveBeenCalled();
      canvas.dispatchEvent(pointer('pointerdown', 5));
      canvas.dispatchEvent(pointer('pointermove', 20));
      expect(journeyProgress).not.toHaveBeenCalled();
      canvas.dispatchEvent(pointer('pointerup', 20));
      expect(journeyProgress).toHaveBeenCalledWith(0.25, 'daily_scratch');
      container.querySelector<HTMLButtonElement>('.challenge-close')?.click();
      map.fire('click', { latlng: L.latLng(20, 10) });
      expect(journeyProgress).toHaveBeenCalledWith(0.5, 'daily_guess');
      await vi.advanceTimersByTimeAsync(1_000);
      expect(saveDailyMock).toHaveBeenCalled();
      const saved = saveDailyMock.mock.calls.at(-1)?.[0];
      expect(saved.progress.guess).toEqual([20, 10]);
      expect(saved.progress.cover).toBe('data:image/png;base64,c2F2ZWQ=');
      previewButton.click();
      container.querySelector<HTMLButtonElement>('.challenge-reveal-dialog')?.click();
      expect(journeyReveal).toHaveBeenCalledOnce();
      container.querySelector<HTMLButtonElement>('.challenge-close')?.click();
      hidden.mockReturnValue(true);
      document.dispatchEvent(new Event('visibilitychange'));
      await vi.advanceTimersByTimeAsync(30_000);
      expect(container.querySelector('.challenge-timer')?.textContent).toBe('0:59');
      hidden.mockReturnValue(false);
      document.dispatchEvent(new Event('visibilitychange'));
      if (outcome === 'finish-error') {
        finishDailyMock.mockRejectedValueOnce(new Error('save failed'));
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        try {
          container.querySelector<HTMLButtonElement>('.challenge-submit-button')?.click();
          await vi.advanceTimersByTimeAsync(0);
          expect(onError).toHaveBeenCalledOnce();
          expect(journeyFinish).not.toHaveBeenCalled();
        } finally {
          log.mockRestore();
        }
        return;
      }
      container.querySelector<HTMLButtonElement>('.challenge-submit-button')?.click();
      await vi.advanceTimersByTimeAsync(2_700);
      expect(finishDailyMock).toHaveBeenCalledOnce();
      expect(journeyFinish).toHaveBeenCalledOnce();
      expect(journeyFinish).toHaveBeenCalledWith(false);
      expect(finishDailyMock.mock.calls[0]?.[0].result.timeTaken).toBe(61);
      expect(finishDailyMock.mock.calls[0]?.[0].guess).toEqual([20, 10]);
      expect(container.querySelector('.score-new-game')).toBeNull();
      expect(container.querySelector('.score-close')?.textContent).toBe('Return to post');
      expect(container.querySelector('.score-ranking')?.textContent).toBe('Rank #102');
      container.querySelector<HTMLButtonElement>('.score-share-button')?.click();
      expect(container.querySelector<HTMLDialogElement>('.share-score-dialog')?.open).toBe(true);
      container.querySelector<HTMLButtonElement>('.share-score-cancel')?.click();
      container.querySelector<HTMLButtonElement>('.score-results')?.click();
      expect(onResults).toHaveBeenCalledOnce();
      expect(onError).not.toHaveBeenCalled();
    } finally {
      challenge.remove();
      map.remove();
      container.remove();
      hidden.mockRestore();
      vi.useRealTimers();
      if (getContext) Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', getContext);
      if (toDataURL) Object.defineProperty(HTMLCanvasElement.prototype, 'toDataURL', toDataURL);
      if (decode) Object.defineProperty(HTMLImageElement.prototype, 'decode', decode);
      else Reflect.deleteProperty(HTMLImageElement.prototype, 'decode');
    }
  });
});

describe('paid map filters', () => {
  it('charges temperature and colors 500p each once per round and applies them to the snippet', async () => {
    journeyProgress.mockReset();
    journeyReveal.mockReset();
    journeyFinish.mockReset();
    journeyRestore.mockReset();
    temperatureLoad.mockReset();
    temperatureLoad.mockResolvedValue(document.createElement('img'));
    const canvasContext = {
      fillRect() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
      fill() {}, arc() {}, drawImage() {}, stroke() {}, setLineDash() {},
      getImageData: () => ({ data: new Uint8ClampedArray([0, 0, 0, 255]) }),
    };
    const getContext = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'getContext');
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { configurable: true, value: () => canvasContext });
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    const container = document.createElement('div');
    Object.defineProperties(container, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
    document.body.append(container);
    const map = L.map(container, { zoomControl: false }).setView([20, 10], 5);
    const layers = {
      coloredCountries: L.layerGroup(), rivers: L.layerGroup(), landmarkMarkers: L.layerGroup(),
      capitalMarkers: L.layerGroup(), temperature: L.layerGroup(),
    };
    const challenge = addLocationChallenge(map, layers, new Map(), { type: 'FeatureCollection', features: [] }, {
      mountain: { url: '', color: '', size: 1 },
      forest: { url: '', color: '', size: 1 },
    }, { land: '#ffffff', ocean: '#000000' });
    try {
      await challenge.prepare();
      challenge.activate();
      await vi.waitFor(() => expect(container.querySelector('.challenge-dialog-clues')?.hasAttribute('hidden')).toBe(false));
      expect([...container.querySelectorAll('.challenge-survey-features .challenge-clue')].map((element) => [element.getAttribute('aria-label'), element.textContent])).toEqual([
        ['Lakes: 3', '3'], ['Rivers: 2', '2'], ['Mountains: 4', '4'], ['Forests: 5', '5'],
      ]);
      await vi.waitFor(() => expect(container.querySelector('.challenge-population')?.textContent).toBe('MED'));
      await vi.waitFor(() => expect(container.querySelector('.challenge-average-temperature')?.textContent).toBe('18°C'));
      expect(container.querySelector('.challenge-survey-temperature')?.textContent).toBe('18°C');
      expect(container.querySelector('.challenge-hints')).toBeNull();
      const colors = container.querySelector('.challenge-preview-colors');
      const temperature = container.querySelector('.challenge-temperature-overlay');
      expect(container.querySelector('.challenge-population-overlay')).toBeNull();
      if (!(colors instanceof HTMLImageElement) || !(temperature instanceof HTMLCanvasElement)) {
        throw new Error('Missing snippet filter layers.');
      }
      expect([colors.hidden, temperature.hidden]).toEqual([true, true]);

      toggle(map, layers.coloredCountries);
      expect(colors.hidden).toBe(false);
      toggle(map, layers.coloredCountries);
      expect(colors.hidden).toBe(true);
      toggle(map, layers.coloredCountries);
      expect(colors.hidden).toBe(false);
      toggle(map, layers.temperature);
      await vi.waitFor(() => expect(temperature.hidden).toBe(false));
      const loadsAfterPurchase = temperatureLoad.mock.calls.length;
      toggle(map, layers.temperature);
      expect(temperature.hidden).toBe(true);
      toggle(map, layers.temperature);
      expect(temperature.hidden).toBe(false);
      expect(temperatureLoad).toHaveBeenCalledTimes(loadsAfterPurchase);

      map.fire('click', { latlng: L.latLng(51.501941, -0.118668) });
      await vi.waitFor(() => expect(container.querySelector('.challenge-guess-survey .challenge-temperature-clue')?.textContent).toBe('18°C'));
      expect([...container.querySelectorAll('.challenge-guess-survey .challenge-survey-features .challenge-clue')].map((element) => element.textContent)).toEqual(['3', '2', '4', '5']);
      const submit = container.querySelector('.challenge-submit-button');
      if (!(submit instanceof HTMLButtonElement)) throw new Error('Missing submit button.');
      submit.click();
      expect(container.querySelector('.challenge-result')?.hasAttribute('hidden')).toBe(true);
      await vi.waitFor(() => expect(container.querySelector('.score-total')?.textContent).toContain('8,000'), { timeout: 10000 });

      const next = container.querySelector('.challenge-new');
      if (!(next instanceof HTMLButtonElement)) throw new Error('Missing new snippet button.');
      const logError = vi.spyOn(console, 'error').mockImplementation(() => {});
      temperatureLoad.mockRejectedValueOnce(new Error('Unavailable'));
      next.click();
      await vi.waitFor(() => expect(container.querySelector('.challenge-dialog-clues')?.hasAttribute('hidden')).toBe(false));
      await vi.waitFor(() => expect(container.querySelector('.challenge-average-temperature')?.textContent).toBe('N/A'));
      expect(container.querySelector('.challenge-average-temperature')?.parentElement?.getAttribute('aria-label')).toBe('Average temperature unavailable');
      logError.mockRestore();
      expect([colors.hidden, temperature.hidden]).toEqual([true, true]);
      expect([layers.coloredCountries, layers.temperature].some((layer) => map.hasLayer(layer))).toBe(false);
      expect(journeyProgress).not.toHaveBeenCalled();
      expect(journeyReveal).not.toHaveBeenCalled();
      expect(journeyFinish).not.toHaveBeenCalled();
      expect(journeyRestore).not.toHaveBeenCalled();
    } finally {
      challenge.remove();
      map.remove();
      container.remove();
      pause.mockRestore();
      if (getContext) Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', getContext);
    }
  }, 15000);

  describe('round timer', () => {
    it('does not time out or display elapsed time in tutorial mode', async () => {
      temperatureLoad.mockResolvedValue(document.createElement('img'));
      const getContext = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'getContext');
      Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
        configurable: true,
        value: () => ({
          fillRect() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
          fill() {}, arc() {}, drawImage() {}, stroke() {}, setLineDash() {},
          getImageData: () => ({ data: new Uint8ClampedArray([0, 0, 0, 255]) }),
        }),
      });
      const container = document.createElement('div');
      Object.defineProperties(container, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
      document.body.append(container);
      const map = L.map(container, { zoomControl: false }).setView([20, 10], 5);
      const layers = {
        coloredCountries: L.layerGroup(), rivers: L.layerGroup(), landmarkMarkers: L.layerGroup(),
        capitalMarkers: L.layerGroup(), temperature: L.layerGroup(),
      };
      vi.useFakeTimers();
      const challenge = addLocationChallenge(map, layers, new Map(), { type: 'FeatureCollection', features: [] }, {
        mountain: { url: '', color: '', size: 1 }, forest: { url: '', color: '', size: 1 },
      }, { land: '#ffffff', ocean: '#000000' }, { timed: false });
      try {
        const prepared = challenge.prepare();
        await vi.advanceTimersByTimeAsync(0);
        await prepared;
        challenge.activate();
        expect(container.querySelector('.challenge-dialog')?.hasAttribute('open')).toBe(true);
        expect(container.querySelector('.challenge-timer')?.hasAttribute('hidden')).toBe(true);
        await vi.advanceTimersByTimeAsync(180_000);
        expect(container.querySelector('.challenge-dialog')?.hasAttribute('open')).toBe(true);
        expect(container.querySelector('.challenge-result')?.hasAttribute('hidden')).toBe(true);
        container.querySelector<HTMLButtonElement>('.challenge-close')?.click();
        const previewFrame = container.querySelector<HTMLElement>('.challenge-preview-frame');
        const preview = container.querySelector<HTMLElement>('.challenge-preview');
        if (!previewFrame || !preview) throw new Error('Missing snippet preview.');
        preview.style.width = '240px';
        preview.style.transform = 'translate(35px, 20px)';
        map.fire('click', { latlng: L.latLng(40, 0) });
        container.querySelector<HTMLButtonElement>('.challenge-submit-button')?.click();
        expect(preview.querySelector('.challenge-scratch-cover')?.hasAttribute('hidden')).toBe(true);
        expect(preview.contains(previewFrame)).toBe(true);
        expect(preview.hidden).toBe(false);
        expect(preview.style.width).toBe('240px');
        expect(preview.style.transform).toBe('translate(35px, 20px)');
        expect(container.querySelector('.challenge-answer-snippet')).toBeNull();
        container.querySelector('.challenge-dialog')?.dispatchEvent(new Event('close'));
        expect(preview.contains(previewFrame)).toBe(true);
        expect(container.querySelector('.challenge-answer-marker')).not.toBeNull();
        expect(container.querySelector('.challenge-route-line')).toBeNull();
        expect(container.querySelector('.score-popup')).toBeNull();
        await vi.advanceTimersByTimeAsync(200);
        expect(container.querySelector('.challenge-answer-marker')).not.toBeNull();
        expect(container.querySelector('.challenge-route-line')).toBeNull();
        expect(container.querySelector('.score-popup')).toBeNull();
        await vi.advanceTimersByTimeAsync(300);
        expect(container.querySelector('.challenge-route-line')).not.toBeNull();
        expect(container.querySelector('.score-popup')).toBeNull();
        await vi.advanceTimersByTimeAsync(1_300);
        expect(container.querySelector('.score-popup')).not.toBeNull();
        expect(preview.contains(previewFrame)).toBe(true);
        expect(preview.style.transform).toBe('translate(35px, 20px)');
        expect(container.querySelector('.score-time')).toBeNull();
        const routes: L.Polyline[] = [];
        map.eachLayer((layer) => { if (layer instanceof L.Polyline && layer.options.className === 'challenge-route-line') routes.push(layer); });
        const points = routes[0]?.getLatLngs().flat(2);
        expect(points?.[0]).toEqual(expect.objectContaining({ lat: 51.501941, lng: -0.118668 }));
        expect(points?.[1]).toEqual(expect.objectContaining({ lat: 40, lng: 0 }));
        container.querySelector<HTMLButtonElement>('.challenge-new')?.click();
        await vi.advanceTimersByTimeAsync(0);
        expect(container.querySelector('.challenge-answer-snippet')).toBeNull();
        expect(container.querySelector('.challenge-preview-button .challenge-scratch-cover')?.hasAttribute('hidden')).toBe(false);
        map.fire('click', { latlng: L.latLng(40, 0) });
        container.querySelector<HTMLButtonElement>('.challenge-submit-button')?.click();
        await vi.advanceTimersByTimeAsync(300);
        container.querySelector<HTMLButtonElement>('.challenge-new')?.click();
        await vi.advanceTimersByTimeAsync(3_000);
        expect(container.querySelector('.challenge-answer-snippet')).toBeNull();
        expect(container.querySelector('.score-popup')).toBeNull();
      } finally {
        challenge.remove();
        map.remove();
        container.remove();
        vi.useRealTimers();
        if (getContext) Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', getContext);
      }
    });

    it.each(['placed marker', 'map center'])('submits the %s on timeout', async (choice) => {
      temperatureLoad.mockResolvedValue(document.createElement('img'));
      const getContext = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'getContext');
      Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
        configurable: true,
        value: () => ({
          fillRect() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
          fill() {}, arc() {}, drawImage() {}, stroke() {}, setLineDash() {},
          getImageData: () => ({ data: new Uint8ClampedArray([0, 0, 0, 255]) }),
        }),
      });
      const container = document.createElement('div');
      Object.defineProperties(container, { clientWidth: { value: 800 }, clientHeight: { value: 600 } });
      document.body.append(container);
      const map = L.map(container, { zoomControl: false }).setView([20, 10], 5);
      const layers = {
        coloredCountries: L.layerGroup(), rivers: L.layerGroup(), landmarkMarkers: L.layerGroup(),
        capitalMarkers: L.layerGroup(), temperature: L.layerGroup(),
      };
      vi.useFakeTimers();
      const challenge = addLocationChallenge(map, layers, new Map(), { type: 'FeatureCollection', features: [] }, {
        mountain: { url: '', color: '', size: 1 }, forest: { url: '', color: '', size: 1 },
      }, { land: '#ffffff', ocean: '#000000' });
      try {
        let releaseSnippet = () => {};
        if (choice === 'placed marker') {
          waitForSnippet.mockImplementationOnce(() => new Promise<void>((resolve) => { releaseSnippet = resolve; }));
        }
        const prepared = challenge.prepare();
        await vi.advanceTimersByTimeAsync(0);
        expect(container.querySelector('.challenge-dialog')?.hasAttribute('open')).toBe(false);
        if (choice === 'placed marker') {
          expect(container.querySelector<HTMLButtonElement>('.challenge-preview-resize')?.disabled).toBe(true);
        }
        expect(container.querySelector('.challenge-timer')?.hasAttribute('hidden')).toBe(true);
        expect(container.querySelector('.challenge-result')?.hasAttribute('hidden')).toBe(true);
        if (choice === 'placed marker') {
          await vi.advanceTimersByTimeAsync(5_000);
          releaseSnippet();
          await vi.advanceTimersByTimeAsync(0);
        }
        await prepared;
        expect(container.querySelector<HTMLButtonElement>('.challenge-preview-resize')?.disabled).toBe(false);
        expect(container.querySelector('.challenge-dialog')?.hasAttribute('open')).toBe(false);
        challenge.activate();
        const dialog = container.querySelector('.challenge-dialog');
        const timer = container.querySelector('.challenge-timer');
        const previewButton = container.querySelector<HTMLButtonElement>('.challenge-preview-button');
        const canvas = container.querySelector<HTMLCanvasElement>('.challenge-scratch-cover');
        const hints = container.querySelector<HTMLElement>('.challenge-dialog-clues');
        if (!canvas || !previewButton || !hints) throw new Error('Missing snippet preview.');
        previewButton.setPointerCapture = vi.fn();
        expect(dialog?.hasAttribute('open')).toBe(true);
        expect(hints.parentElement?.classList.contains('challenge-scratch-controls')).toBe(true);
        expect(timer?.parentElement).toBe(dialog);
        container.querySelector<HTMLButtonElement>('.challenge-close')?.click();
        expect(dialog?.hasAttribute('open')).toBe(false);
        expect(hints.parentElement?.classList.contains('challenge-preview')).toBe(true);
        expect(hints.nextElementSibling).toBe(previewButton);
        expect(hints.textContent).toContain('20%');
        expect(container.querySelectorAll('.challenge-dialog-clues[aria-label="Hints"]')).toHaveLength(1);
        const pointer = (type: string, x: number, y: number) => {
          const event = new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y });
          Object.defineProperty(event, 'pointerId', { value: 1 });
          return event;
        };
        if (choice === 'placed marker') {
          const preview = container.querySelector<HTMLDivElement>('.challenge-preview');
          const resize = container.querySelector<HTMLButtonElement>('.challenge-preview-resize');
          if (!preview || !resize) throw new Error('Missing snippet controls.');
          expect(container.querySelector('.challenge-preview-move')).toBeNull();
          expect(resize.querySelector('svg')).toBeNull();
          vi.spyOn(hints, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 280, 50));
          for (const image of container.querySelectorAll<HTMLImageElement>('.challenge-preview-frame img')) {
            expect(image.draggable).toBe(false);
            const drag = new Event('dragstart', { bubbles: true, cancelable: true });
            image.dispatchEvent(drag);
            expect(drag.defaultPrevented).toBe(true);
          }
          vi.spyOn(container, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600));
          vi.spyOn(preview, 'getBoundingClientRect').mockImplementation(() => {
            const width = Number.parseFloat(preview.style.width) || 280;
            const translation = /translate\(([-.\d]+)px, ([-.\d]+)px\)/.exec(preview.style.transform);
            const x = Number(translation?.[1] ?? 0);
            const y = Number(translation?.[2] ?? 0);
            return new DOMRect(580 - width + x, 396 - width * 0.7 - 50 + y, width, width * 0.7 + 50);
          });
          previewButton.dispatchEvent(pointer('pointerdown', 10, 10));
          previewButton.dispatchEvent(pointer('pointermove', 40, 30));
          previewButton.dispatchEvent(pointer('pointerup', 40, 30));
          expect(preview.style.transform).toBe('translate(30px, 20px)');
          previewButton.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
          expect(dialog?.hasAttribute('open')).toBe(false);
          previewButton.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
          expect(preview.style.transform).toBe('translate(18px, 20px)');
          resize.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
          expect(preview.style.width).toBe('292px');
          const anchored = preview.getBoundingClientRect();
          resize.setPointerCapture = vi.fn();
          resize.dispatchEvent(pointer('pointerdown', 100, 100));
          resize.dispatchEvent(pointer('pointermove', 70, 100));
          resize.dispatchEvent(pointer('pointerup', 70, 100));
          expect(preview.style.width).toBe('322px');
          expect(preview.getBoundingClientRect().right).toBe(anchored.right);
          expect(preview.getBoundingClientRect().bottom).toBe(anchored.bottom);
          resize.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
          expect(dialog?.hasAttribute('open')).toBe(false);
          resize.dispatchEvent(pointer('pointerdown', 100, 100));
          resize.dispatchEvent(pointer('pointermove', 100, 135));
          resize.dispatchEvent(pointer('pointerup', 100, 135));
          expect(preview.style.width).toBe('272px');
          resize.dispatchEvent(pointer('pointerdown', 100, 100));
          resize.dispatchEvent(pointer('pointermove', -1000, 100));
          resize.dispatchEvent(pointer('pointerup', -1000, 100));
          expect(parseFloat(preview.style.width)).toBeCloseTo((416 - 18 - 50) / 0.7);
          expect(preview.style.transform).toBe('translate(18px, 20px)');
          previewButton.dispatchEvent(pointer('pointerdown', 20, 20));
          previewButton.dispatchEvent(pointer('pointermove', -1000, -1000));
          previewButton.dispatchEvent(pointer('pointerup', -1000, -1000));
          expect(preview.getBoundingClientRect().left).toBeCloseTo(18);
          expect(preview.getBoundingClientRect().top).toBeCloseTo(18);
          previewButton.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
          expect(dialog?.hasAttribute('open')).toBe(false);
          resize.dispatchEvent(pointer('pointerdown', 10, 10));
          resize.dispatchEvent(pointer('pointerup', 10, 10));
          resize.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
          expect(dialog?.hasAttribute('open')).toBe(true);
          container.querySelector<HTMLButtonElement>('.challenge-close')?.click();
          previewButton.dispatchEvent(pointer('pointerdown', 10, 10));
          previewButton.dispatchEvent(pointer('pointermove', 12, 11));
          previewButton.dispatchEvent(pointer('pointerup', 12, 11));
          previewButton.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
          expect(dialog?.hasAttribute('open')).toBe(true);
          const dragCanvas = new Event('dragstart', { bubbles: true, cancelable: true });
          canvas.dispatchEvent(dragCanvas);
          expect(dragCanvas.defaultPrevented).toBe(true);
          container.querySelector<HTMLButtonElement>('.challenge-close')?.click();
        }
        canvas.setPointerCapture = vi.fn();
        expect(dialog?.hasAttribute('open')).toBe(false);
        canvas.dispatchEvent(pointer('pointerdown', 5, 5));
        expect(canvas.setPointerCapture).not.toHaveBeenCalled();
        previewButton.click();
        expect(dialog?.hasAttribute('open')).toBe(true);
        expect(hints.parentElement?.classList.contains('challenge-scratch-controls')).toBe(true);
        expect(timer?.parentElement).toBe(dialog);
        canvas.dispatchEvent(pointer('pointerdown', 5, 5));
        expect(canvas.setPointerCapture).toHaveBeenCalledOnce();
        const started = vi.fn();
        const completed = vi.fn();
        const cancelled = vi.fn();
        canvas.addEventListener('challenge:scratch-started', started);
        canvas.addEventListener('challenge:scratch-complete', completed);
        canvas.addEventListener('challenge:scratch-cancelled', cancelled);
        vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 560, 392));
        canvas.dispatchEvent(pointer('pointermove', 20, 5));
        expect(started).toHaveBeenCalledOnce();
        expect(completed).not.toHaveBeenCalled();
        canvas.dispatchEvent(pointer('pointercancel', 20, 5));
        expect(cancelled).toHaveBeenCalledOnce();
        expect(completed).not.toHaveBeenCalled();
        canvas.dispatchEvent(pointer('pointerdown', 5, 5));
        canvas.dispatchEvent(pointer('pointermove', 20, 5));
        canvas.dispatchEvent(pointer('pointerup', 20, 5));
        expect(completed).toHaveBeenCalledOnce();
        expect(timer?.textContent).toBe('2:00');
        if (choice === 'placed marker') {
          const markerPlaced = vi.fn();
          document.addEventListener('challenge:marker-placed', markerPlaced, { once: true });
          map.fire('click', { latlng: L.latLng(51.501941, -0.118668) });
          expect(markerPlaced).toHaveBeenCalledOnce();
          expect(container.querySelector('.challenge-guess-survey')?.getAttribute('aria-label')).toBe('Guess hints');
        }
        await vi.advanceTimersByTimeAsync(60_000);
        expect(timer?.textContent).toBe('1:00');
        expect(container.querySelector('.challenge-submit-button')?.hasAttribute('hidden')).toBe(choice !== 'placed marker');
        await vi.advanceTimersByTimeAsync(59_000);
        expect(timer?.textContent).toBe('0:01');
        const expectedLocation = choice === 'placed marker' ? L.latLng(51.501941, -0.118668) : map.getCenter();
        const distance = Math.round(L.latLng(51.501941, -0.118668).distanceTo(expectedLocation) / 1000);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(timer?.textContent).toBe('0:00');
        expect(dialog?.hasAttribute('open')).toBe(false);
        expect(timer?.parentElement).toBe(container);
        expect(previewButton.contains(canvas)).toBe(true);
        expect(canvas.hidden).toBe(true);
        await vi.advanceTimersByTimeAsync(2_700);
        expect(container.querySelector('.challenge-result')?.hasAttribute('hidden')).toBe(true);
        expect(container.querySelector('.score-distance')?.textContent).toBe(`${distance.toLocaleString()} km away`);
        expect(container.querySelector('.score-time')?.textContent).toBe('Solved in 120 seconds');
        const next = container.querySelector<HTMLButtonElement>('.challenge-new');
        next?.click();
        await vi.advanceTimersByTimeAsync(0);
        expect(timer?.textContent).toBe('2:00');
        expect(dialog?.hasAttribute('open')).toBe(false);
        expect(container.querySelector('.score-popup')).toBeNull();
        await vi.advanceTimersByTimeAsync(72_500);
        map.fire('click', { latlng: L.latLng(51.501941, -0.118668) });
        container.querySelector<HTMLButtonElement>('.challenge-submit-button')?.click();
        expect(timer?.textContent).toBe('0:48');
        await vi.advanceTimersByTimeAsync(2_700);
        expect(timer?.textContent).toBe('0:48');
        expect(container.querySelector('.score-time')?.textContent).toBe('Solved in 73 seconds');
        container.querySelector<HTMLButtonElement>('.score-share-button')?.click();
        expect(container.querySelector<HTMLDialogElement>('.share-score-dialog')?.open).toBe(true);
        container.querySelector<HTMLButtonElement>('.share-score-cancel')?.click();
        await vi.advanceTimersByTimeAsync(5_000);
        const newGame = container.querySelector<HTMLButtonElement>('.score-new-game');
        expect(newGame?.parentElement?.classList.contains('score-show')).toBe(true);
        newGame?.click();
        await vi.advanceTimersByTimeAsync(0);
        expect(container.querySelector('.score-popup')).toBeNull();
        expect(dialog?.hasAttribute('open')).toBe(true);
        expect(timer?.textContent).toBe('2:00');
        expect(container.querySelector('.challenge-submit-button')?.hasAttribute('hidden')).toBe(true);
      } finally {
        challenge.remove();
        map.remove();
        container.remove();
        vi.useRealTimers();
        if (getContext) Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', getContext);
      }
    });
  });
});
