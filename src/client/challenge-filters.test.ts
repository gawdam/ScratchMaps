import { describe, expect, it, vi } from 'vitest';
import L from 'leaflet';
import { addLocationChallenge, createGuessFootprint } from './location-challenge';
import { markerColor } from './map-style';
import { getSnippetBounds, snippetHeight, snippetWidth } from './snippet-renderer';

const populationLoad = vi.hoisted(() => vi.fn());
const temperatureLoad = vi.hoisted(() => vi.fn());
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
      expect(container.querySelector('.challenge-result')?.textContent).toContain('hints: 800');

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
});
