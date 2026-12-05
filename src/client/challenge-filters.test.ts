import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import L from 'leaflet';
import { addLocationChallenge, createGuessFootprint } from './location-challenge';
import { markerColor } from './map-style';
import { getSnippetBounds, snippetHeight, snippetWidth } from './snippet-renderer';

const populationLoad = vi.hoisted(() => vi.fn());
const temperatureLoad = vi.hoisted(() => vi.fn());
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
vi.mock('./challenge-location', () => ({ createLocationPicker: () => () => [51.501941, -0.118668] }));
vi.mock('./population-count', () => ({
  loadPopulationCounts: async () => ({}),
  estimatePopulation: () => 1_230_000,
  populationBracket: () => 'MEDIUM',
}));
vi.mock('./population-heatmap', () => ({
  loadPopulationImage: populationLoad,
  drawPopulationSnippet: vi.fn(),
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
    createSnippetRenderer: () => async () => ({
      background: 'data:image/png;base64,YmFzZQ==',
      colors: 'data:image/png;base64,Y29sb3Jz',
      foregrounds: Array.from({ length: 4 }, (_, index) => `data:image/png;base64,${btoa(`foreground${index}`)}`),
      clues: { oceanPercent: 20, countries: 2, lakes: 3, mountains: 4, forests: 5, rivers: 2 },
    }),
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

describe('paid map filters', () => {
  it('charges population, temperature and colors once per round and applies them to the snippet', async () => {
    populationLoad.mockReset();
    populationLoad.mockResolvedValue(document.createElement('img'));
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
      capitalMarkers: L.layerGroup(), population: L.layerGroup(), temperature: L.layerGroup(),
    };
    const challenge = addLocationChallenge(map, layers, new Map(), { type: 'FeatureCollection', features: [] }, {
      mountain: { url: '', color: '', size: 1 },
      forest: { url: '', color: '', size: 1 },
    }, { land: '#ffffff', ocean: '#000000' });
    try {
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
      const population = container.querySelector('.challenge-population-overlay');
      const temperature = container.querySelector('.challenge-temperature-overlay');
      if (!(colors instanceof HTMLImageElement) || !(population instanceof HTMLCanvasElement) || !(temperature instanceof HTMLCanvasElement)) {
        throw new Error('Missing snippet filter layers.');
      }
      expect([colors.hidden, population.hidden, temperature.hidden]).toEqual([true, true, true]);

      toggle(map, layers.coloredCountries);
      expect(colors.hidden).toBe(false);
      toggle(map, layers.coloredCountries);
      expect(colors.hidden).toBe(true);
      toggle(map, layers.coloredCountries);
      expect(colors.hidden).toBe(false);
      toggle(map, layers.temperature);
      toggle(map, layers.population);
      await vi.waitFor(() => expect(population.hidden || temperature.hidden).toBe(false));
      await vi.waitFor(() => expect([population.hidden, temperature.hidden]).toEqual([false, false]));
      toggle(map, layers.population);
      expect(population.hidden).toBe(true);
      toggle(map, layers.population);
      expect(population.hidden).toBe(false);
      expect(populationLoad).toHaveBeenCalledOnce();

      map.fire('click', { latlng: L.latLng(51.501941, -0.118668) });
      await vi.waitFor(() => expect(container.querySelector('.challenge-guess-survey .challenge-temperature-clue')?.textContent).toBe('18°C'));
      expect([...container.querySelectorAll('.challenge-guess-survey .challenge-survey-features .challenge-clue')].map((element) => element.textContent)).toEqual(['3', '2', '4', '5']);
      const submit = container.querySelector('.challenge-submit-button');
      if (!(submit instanceof HTMLButtonElement)) throw new Error('Missing submit button.');
      submit.click();
      expect(container.querySelector('.challenge-result')?.textContent).toContain('Final score: 8,400');

      const next = container.querySelector('.challenge-new');
      if (!(next instanceof HTMLButtonElement)) throw new Error('Missing new snippet button.');
      const logError = vi.spyOn(console, 'error').mockImplementation(() => {});
      temperatureLoad.mockRejectedValueOnce(new Error('Unavailable'));
      next.click();
      await vi.waitFor(() => expect(container.querySelector('.challenge-dialog-clues')?.hasAttribute('hidden')).toBe(false));
      await vi.waitFor(() => expect(container.querySelector('.challenge-average-temperature')?.textContent).toBe('N/A'));
      expect(container.querySelector('.challenge-average-temperature')?.parentElement?.getAttribute('aria-label')).toBe('Average temperature unavailable');
      logError.mockRestore();
      expect([colors.hidden, population.hidden, temperature.hidden]).toEqual([true, true, true]);
      expect([layers.coloredCountries, layers.population, layers.temperature].some((layer) => map.hasLayer(layer))).toBe(false);
    } finally {
      challenge.remove();
      map.remove();
      container.remove();
      pause.mockRestore();
      if (getContext) Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', getContext);
    }
  });

  describe('round timer', () => {
    it.each(['placed marker', 'map center'])('submits the %s on timeout', async (choice) => {
      populationLoad.mockResolvedValue(document.createElement('img'));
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
        capitalMarkers: L.layerGroup(), population: L.layerGroup(), temperature: L.layerGroup(),
      };
      vi.useFakeTimers();
      const challenge = addLocationChallenge(map, layers, new Map(), { type: 'FeatureCollection', features: [] }, {
        mountain: { url: '', color: '', size: 1 }, forest: { url: '', color: '', size: 1 },
      }, { land: '#ffffff', ocean: '#000000' });
      try {
        challenge.activate();
        await vi.advanceTimersByTimeAsync(0);
        const dialog = container.querySelector('.challenge-dialog');
        const timer = container.querySelector('.challenge-timer');
        const previewButton = container.querySelector<HTMLButtonElement>('.challenge-preview-button');
        const canvas = container.querySelector<HTMLCanvasElement>('.challenge-scratch-cover');
        if (!canvas || !previewButton) throw new Error('Missing snippet preview.');
        if (choice === 'placed marker') {
          const preview = container.querySelector<HTMLDivElement>('.challenge-preview');
          const move = container.querySelector<HTMLButtonElement>('.challenge-preview-move');
          const resize = container.querySelector<HTMLButtonElement>('.challenge-preview-resize');
          if (!preview || !move || !resize) throw new Error('Missing snippet handles.');
          vi.spyOn(container, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 800, 600));
          vi.spyOn(preview, 'getBoundingClientRect').mockImplementation(() =>
            new DOMRect(300, 200, Number.parseFloat(preview.style.width) || 280, 196)
          );
          move.setPointerCapture = vi.fn();
          const pointer = (type: string, x: number, y: number) => {
            const event = new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y });
            Object.defineProperty(event, 'pointerId', { value: 1 });
            return event;
          };
          move.dispatchEvent(pointer('pointerdown', 10, 10));
          move.dispatchEvent(pointer('pointermove', 40, 30));
          move.dispatchEvent(pointer('pointerup', 40, 30));
          expect(preview.style.transform).toBe('translate(30px, 20px)');
          move.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
          expect(preview.style.transform).toBe('translate(18px, 20px)');
          resize.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
          expect(preview.style.width).toBe('292px');
          resize.setPointerCapture = vi.fn();
          resize.dispatchEvent(pointer('pointerdown', 0, 0));
          resize.dispatchEvent(pointer('pointermove', 30, 0));
          resize.dispatchEvent(pointer('pointerup', 30, 0));
          expect(preview.style.width).toBe('322px');
          resize.dispatchEvent(pointer('pointerdown', 0, 0));
          resize.dispatchEvent(pointer('pointermove', 1000, 0));
          resize.dispatchEvent(pointer('pointerup', 1000, 0));
          expect(preview.style.width).toBe('560px');
          expect(preview.style.transform).toBe('translate(-42px, 20px)');
          expect(dialog?.hasAttribute('open')).toBe(false);
        }
        canvas.setPointerCapture = vi.fn();
        expect(dialog?.hasAttribute('open')).toBe(false);
        canvas.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
        expect(canvas.setPointerCapture).not.toHaveBeenCalled();
        previewButton.click();
        expect(dialog?.hasAttribute('open')).toBe(true);
        expect(timer?.parentElement).toBe(dialog);
        canvas.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }));
        expect(canvas.setPointerCapture).toHaveBeenCalledOnce();
        expect(timer?.textContent).toBe('1:00');
        if (choice === 'placed marker') map.fire('click', { latlng: L.latLng(51.501941, -0.118668) });
        await vi.advanceTimersByTimeAsync(59_000);
        expect(timer?.textContent).toBe('0:01');
        const expectedLocation = choice === 'placed marker' ? L.latLng(51.501941, -0.118668) : map.getCenter();
        const distance = Math.round(L.latLng(51.501941, -0.118668).distanceTo(expectedLocation) / 1000);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(timer?.textContent).toBe('0:00');
        expect(dialog?.hasAttribute('open')).toBe(false);
        expect(timer?.parentElement).toBe(container);
        expect(container.querySelector('.challenge-result')?.textContent).toContain(`${distance.toLocaleString()} km away`);
        await vi.advanceTimersByTimeAsync(1_300);
        expect(container.querySelector('.score-time')?.textContent).toBe('Solved in 60 seconds');
        const next = container.querySelector<HTMLButtonElement>('.challenge-new');
        next?.click();
        await vi.advanceTimersByTimeAsync(0);
        expect(timer?.textContent).toBe('1:00');
        expect(dialog?.hasAttribute('open')).toBe(false);
        expect(container.querySelector('.score-popup')).toBeNull();
        await vi.advanceTimersByTimeAsync(12_500);
        map.fire('click', { latlng: L.latLng(51.501941, -0.118668) });
        container.querySelector<HTMLButtonElement>('.challenge-submit-button')?.click();
        expect(timer?.textContent).toBe('0:48');
        await vi.advanceTimersByTimeAsync(2_000);
        expect(timer?.textContent).toBe('0:48');
        expect(container.querySelector('.score-time')?.textContent).toBe('Solved in 13 seconds');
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
