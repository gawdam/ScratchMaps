import { describe, expect, it, vi } from 'vitest';
import L from 'leaflet';
import { addLocationChallenge, createGuessFootprint } from './location-challenge';
import { markerColor } from './map-style';
import { createMapFilters } from './map-filters';
import { getSnippetBounds, snippetHeight, snippetWidth } from './snippet-renderer';

const populationLoad = vi.hoisted(() => vi.fn());
const temperatureLoad = vi.hoisted(() => vi.fn());
const countLoad = vi.hoisted(() => vi.fn());
vi.mock('./challenge-location', () => ({ createLocationPicker: () => () => [51.501941, -0.118668] }));
vi.mock('./population-count', () => ({
  loadPopulationCounts: countLoad,
  estimatePopulation: () => 1_230_000,
  formatPopulation: () => '1.2M',
}));
vi.mock('./population-heatmap', () => ({
  loadPopulationImage: populationLoad,
  drawPopulationSnippet: vi.fn(),
  createPopulationMapLayer: () => L.imageOverlay('data:image/png;base64,dGVzdA==', [[-85, -180], [85, 180]], { className: 'population-map-overlay' }),
}));
vi.mock('./temperature-heatmap', () => ({
  loadTemperatureImage: temperatureLoad,
  drawTemperatureSnippet: vi.fn(),
  createTemperatureMapLayer: () => L.imageOverlay('data:image/png;base64,dGVzdA==', [[-85, -180], [85, 180]], { className: 'temperature-map-overlay' }),
}));
vi.mock('./snippet-renderer', async (importOriginal) => {
  const original = await importOriginal<typeof import('./snippet-renderer')>();
  return {
    ...original,
    createSnippetRenderer: () => async () => ({
      background: 'data:image/png;base64,YmFzZQ==',
      colors: 'data:image/png;base64,Y29sb3Jz',
      foregrounds: Array.from({ length: 4 }, (_, index) => `data:image/png;base64,${btoa(`foreground${index}`)}`),
      clues: { oceanPercent: 20, countries: 2, mountains: 1, forests: 1, rivers: 1 },
    }),
  };
});

describe('guess footprint', () => {
  it('renders a translucent rounded box that stays aligned as the map zooms', () => {
    const container = document.createElement('div');
    Object.defineProperties(container, {
      clientWidth: { value: 800 },
      clientHeight: { value: 600 },
    });

    document.body.append(container);
    const map = L.map(container, { zoomControl: false }).setView([20, 10], 5);
    map.createPane('challenge-guess');
    try {
      const bounds = getSnippetBounds(L.latLng(20, 10));
      const footprint = createGuessFootprint(bounds).addTo(map);
      const svg = footprint.getElement();
      if (!svg) throw new Error('Guess footprint was not added to the map.');
      const rect = svg.querySelector('rect');
      expect(rect?.getAttribute('fill')).toBe('#000');
      expect(rect?.getAttribute('fill-opacity')).toBe('0.1');
      expect(rect?.getAttribute('stroke')).toBe(markerColor);
      expect(rect?.getAttribute('rx')).toBe('18');
      expect(footprint.options.opacity).toBe(1);
      expect(footprint.getBounds().equals(bounds)).toBe(true);
      expect(parseFloat(svg.style.width)).toBeCloseTo(snippetWidth, 0);
      expect(parseFloat(svg.style.height)).toBeCloseTo(snippetHeight, 0);

      map.setZoom(6, { animate: false });
      expect(footprint.getBounds().equals(bounds)).toBe(true);
      expect(parseFloat(svg.style.width)).toBeCloseTo(snippetWidth * 2, 0);
      expect(parseFloat(svg.style.height)).toBeCloseTo(snippetHeight * 2, 0);
      footprint.remove();
      expect(svg.isConnected).toBe(false);
    } finally {
      map.remove();
      container.remove();
    }
  });
});

describe('challenge hints', () => {
  it('charges each hint once before the multiplier and resets hints for a new round', async () => {
    populationLoad.mockReset();
    populationLoad.mockResolvedValue(document.createElement('img'));
    temperatureLoad.mockReset();
    temperatureLoad.mockResolvedValue(document.createElement('img'));
    countLoad.mockReset();
    countLoad.mockResolvedValue({});
    const canvasContext = {
      fillRect() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
      fill() {}, arc() {}, drawImage() {},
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
      capitalMarkers: L.layerGroup().addTo(map),
    };
    const challenge = addLocationChallenge(map, layers, new Map(), { type: 'FeatureCollection', features: [] }, {
      mountain: { url: '', color: '', size: 1 },
      forest: { url: '', color: '', size: 1 },
    }, { land: '#ffffff', ocean: '#000000' });
    const filters = createMapFilters(map, {
      colors: layers.coloredCountries, rivers: layers.rivers, landmarks: layers.landmarkMarkers,
      capitals: layers.capitalMarkers, names: L.layerGroup(),
    }, challenge).addTo(map);
    try {
      await vi.waitFor(() => expect(container.querySelector('.challenge-dialog-clues')?.hasAttribute('hidden')).toBe(false));
      const capitals = container.querySelector('.challenge-capitals');
      expect(capitals?.querySelectorAll('.challenge-capital-marker').length).toBeGreaterThan(0);
      expect(capitals?.textContent).toBe('');
      expect(capitals?.hasAttribute('hidden')).toBe(false);
      map.removeLayer(layers.capitalMarkers);
      map.fire('overlayremove', { layer: layers.capitalMarkers });
      expect(capitals?.hasAttribute('hidden')).toBe(true);
      map.addLayer(layers.capitalMarkers);
      map.fire('overlayadd', { layer: layers.capitalMarkers });
      expect(capitals?.hasAttribute('hidden')).toBe(false);
      await vi.waitFor(() => expect(container.querySelector('.challenge-population')?.textContent).toBe('1.2M'));
      expect(container.querySelector('.challenge-survey-population')?.textContent).toBe('1.2M');
      expect(container.querySelector('.challenge-population-clue')?.getAttribute('aria-label')).toBe('Estimated 2020 population: 1.2M');
      expect(container.querySelectorAll('.challenge-hint')).toHaveLength(3);
      const preview = container.querySelector('.challenge-preview-image');
      const cover = container.querySelector('.challenge-scratch-cover');
      const populationOverlay = container.querySelector('.challenge-population-overlay');
      const colorsOverlay = container.querySelector('.challenge-preview-colors');
      const foreground = container.querySelector('.challenge-preview-foreground');
      if (!(preview instanceof HTMLImageElement) || !(cover instanceof HTMLCanvasElement)
        || !(populationOverlay instanceof HTMLCanvasElement) || !(colorsOverlay instanceof HTMLImageElement)
        || !(foreground instanceof HTMLImageElement)) {
        throw new Error('Missing snippet layers.');
      }
      const originalImage = preview.src;
      const originalForeground = foreground.src;
      map.addLayer(layers.rivers);
      map.fire('overlayadd', { layer: layers.rivers });
      expect(foreground.src).not.toBe(originalForeground);
      expect(preview.src).toBe(originalImage);
      map.removeLayer(layers.rivers);
      map.fire('overlayremove', { layer: layers.rivers });
      expect(foreground.src).toBe(originalForeground);
      const colorsButton = container.querySelector('.challenge-hint[data-hint="colors"] button');
      const colorsIcon = container.querySelector('.challenge-hint[data-hint="colors"] summary');
      if (!(colorsButton instanceof HTMLButtonElement) || !(colorsIcon instanceof HTMLElement)) throw new Error('Missing colors hint.');
      map.addLayer(layers.coloredCountries);
      map.fire('overlayadd', { layer: layers.coloredCountries });
      expect(colorsOverlay.hidden).toBe(false);
      colorsButton.click();
      expect(colorsOverlay.hidden).toBe(false);
      colorsIcon.click();
      expect(colorsOverlay.hidden).toBe(true);
      map.fire('overlayadd', { layer: layers.coloredCountries });
      expect(colorsOverlay.hidden).toBe(true);
      colorsIcon.click();
      expect(colorsOverlay.hidden).toBe(false);
      map.removeLayer(layers.coloredCountries);
      map.fire('overlayremove', { layer: layers.coloredCountries });
      expect(colorsOverlay.hidden).toBe(false);
      const populationButton = container.querySelector('.challenge-hint[data-hint="population"] button');
      const populationFilter = container.querySelector<HTMLButtonElement>('.map-filter-button[aria-label="Population density"]');
      if (!(populationButton instanceof HTMLButtonElement)) throw new Error('Missing population hint button.');
      if (!populationFilter) throw new Error('Missing population filter.');
      expect(populationFilter.disabled).toBe(true);
      populationButton.click();
      populationButton.click();
      await vi.waitFor(() => expect(container.querySelectorAll('.challenge-hint.is-active')).toHaveLength(2));
      expect(populationLoad).toHaveBeenCalledOnce();
      expect(container.querySelector('.population-legend')).toBeNull();
      expect(container.querySelector('.challenge-population-overlay')?.hasAttribute('hidden')).toBe(false);
      let populationLayer: L.ImageOverlay | undefined;
      map.eachLayer((layer) => { if (layer instanceof L.ImageOverlay) populationLayer = layer; });
      if (!populationLayer) throw new Error('Missing population map layer.');
      expect(populationButton.textContent).toBe('Hide hint');
      expect(populationFilter.disabled).toBe(false);
      expect(populationFilter.getAttribute('aria-pressed')).toBe('true');
      populationFilter.click();
      expect(populationOverlay.hidden).toBe(true);
      expect(map.hasLayer(populationLayer)).toBe(false);
      expect(populationButton.textContent).toBe('Show hint');
      expect(populationButton.getAttribute('aria-pressed')).toBe('false');
      expect(populationFilter.getAttribute('aria-pressed')).toBe('false');
      map.removeLayer(challenge.layer);
      map.addLayer(challenge.layer);
      expect(map.hasLayer(populationLayer)).toBe(false);
      populationButton.click();
      expect(populationOverlay.hidden).toBe(false);
      expect(map.hasLayer(populationLayer)).toBe(true);
      expect(populationFilter.getAttribute('aria-pressed')).toBe('true');
      expect(populationButton.getAttribute('aria-pressed')).toBe('true');
      expect(populationLoad).toHaveBeenCalledOnce();
      const temperatureButton = container.querySelector('.challenge-hint[data-hint="temperature"] button');
      const temperatureOverlay = container.querySelector('.challenge-temperature-overlay');
      if (!(temperatureButton instanceof HTMLButtonElement) || !(temperatureOverlay instanceof HTMLCanvasElement)) {
        throw new Error('Missing temperature hint controls.');
      }
      temperatureButton.click();
      temperatureButton.click();
      await vi.waitFor(() => expect(container.querySelectorAll('.challenge-hint.is-active')).toHaveLength(3));
      expect(temperatureLoad).toHaveBeenCalledOnce();
      expect(temperatureOverlay.hidden).toBe(false);
      let temperatureLayer: L.ImageOverlay | undefined;
      map.eachLayer((layer) => {
        if (layer instanceof L.ImageOverlay && layer.options.className === 'temperature-map-overlay') temperatureLayer = layer;
      });
      if (!temperatureLayer) throw new Error('Missing temperature map layer.');
      expect(temperatureOverlay.compareDocumentPosition(cover) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(populationOverlay.compareDocumentPosition(temperatureOverlay) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(temperatureOverlay.compareDocumentPosition(colorsOverlay) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(colorsOverlay.compareDocumentPosition(foreground) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(foreground.compareDocumentPosition(cover) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      const temperatureIcon = container.querySelector('.challenge-hint[data-hint="temperature"] summary');
      if (!(temperatureIcon instanceof HTMLElement)) throw new Error('Missing temperature icon.');
      temperatureIcon.click();
      expect(temperatureOverlay.hidden).toBe(true);
      expect(map.hasLayer(temperatureLayer)).toBe(false);
      expect(populationOverlay.hidden).toBe(false);
      expect(map.hasLayer(populationLayer)).toBe(true);
      expect(temperatureButton.getAttribute('aria-pressed')).toBe('false');
      expect(preview.compareDocumentPosition(cover) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(populationOverlay.compareDocumentPosition(cover) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(container.querySelector('.challenge-hint-overlay')).toBeNull();
      expect(container.querySelector('[aria-label="Scratch cover remaining"]')?.getAttribute('aria-valuenow')).toBe('100.0');
      map.fire('click', { latlng: L.latLng(51.501941, -0.118668) });
      const submit = container.querySelector('.challenge-submit-button');
      if (!(submit instanceof HTMLButtonElement)) throw new Error('Missing submit button.');
      populationButton.click();
      submit.click();
      expect(container.querySelector('.challenge-result')?.textContent).toContain('(Base: 5,000 - hints: 1,100) × 2.00x · Final score: 7,800');
      expect(populationButton.disabled).toBe(false);
      populationButton.click();
      expect(populationOverlay.hidden).toBe(false);
      expect(map.hasLayer(populationLayer)).toBe(true);
      temperatureButton.click();
      expect(temperatureOverlay.hidden).toBe(false);
      expect(map.hasLayer(temperatureLayer)).toBe(true);
      expect(temperatureLoad).toHaveBeenCalledOnce();
      const reveal = container.querySelector('.challenge-reveal-dialog');
      if (!(reveal instanceof HTMLButtonElement)) throw new Error('Missing reveal button.');
      reveal.click();
      expect(cover.hidden).toBe(true);
      expect(populationOverlay.hidden).toBe(false);
      expect(colorsOverlay.hidden).toBe(false);
      const next = container.querySelector('.challenge-new');
      if (!(next instanceof HTMLButtonElement)) throw new Error('Missing new snippet button.');
      next.click();
      await vi.waitFor(() => expect(container.querySelector('.challenge-dialog-clues')?.hasAttribute('hidden')).toBe(false));
      expect(container.querySelectorAll('.challenge-hint.is-active')).toHaveLength(0);
      expect(container.querySelector('.challenge-population-overlay')?.hasAttribute('hidden')).toBe(true);
      expect(cover.hidden).toBe(false);
      expect(preview.src).toBe(originalImage);
      expect(colorsOverlay.hidden).toBe(true);
      expect(map.hasLayer(populationLayer)).toBe(false);
      expect(map.hasLayer(temperatureLayer)).toBe(false);
      expect(temperatureOverlay.hidden).toBe(true);
      expect(temperatureButton.textContent).toBe('Use hint');
      expect(populationFilter.disabled).toBe(true);
      const logError = vi.spyOn(console, 'error').mockImplementation(() => {});
      temperatureLoad.mockRejectedValueOnce(new Error('Unavailable'));
      temperatureButton.click();
      await vi.waitFor(() => expect(container.querySelector('.challenge-hint-status')?.textContent).toContain('No points were charged'));
      expect(temperatureButton.disabled).toBe(false);
      expect(temperatureOverlay.hidden).toBe(true);
      populationLoad.mockRejectedValueOnce(new Error('Unavailable'));
      populationButton.click();
      await vi.waitFor(() => expect(container.querySelector('.challenge-hint-status')?.textContent).toContain('No points were charged'));
      expect(populationButton.disabled).toBe(false);
      logError.mockRestore();
      let finishLoading: ((image: HTMLImageElement) => void) | undefined;
      populationLoad.mockImplementationOnce(() => new Promise<HTMLImageElement>((resolve) => { finishLoading = resolve; }));
      populationButton.click();
      await vi.waitFor(() => expect(finishLoading).toBeDefined());
      next.click();
      await vi.waitFor(() => expect(container.querySelector('.challenge-dialog-clues')?.hasAttribute('hidden')).toBe(false));
      finishLoading?.(document.createElement('img'));
      await vi.waitFor(() => expect(populationButton.disabled).toBe(false));
      expect(container.querySelectorAll('.challenge-hint.is-active')).toHaveLength(0);
      map.fire('click', { latlng: L.latLng(51.501941, -0.118668) });
      submit.click();
      expect(container.querySelector('.challenge-result')?.textContent).toContain('(Base: 5,000 - hints: 0)');
      const countError = vi.spyOn(console, 'error').mockImplementation(() => {});
      countLoad.mockRejectedValueOnce(new Error('Unavailable'));
      next.click();
      await vi.waitFor(() => expect(container.querySelector('.challenge-population')?.textContent).toBe('N/A'));
      expect(container.querySelector('.challenge-population-clue')?.getAttribute('aria-label')).toBe('Estimated 2020 population unavailable');
      countError.mockRestore();
    } finally {
      filters.remove();
      challenge.remove();
      map.remove();
      container.remove();
      pause.mockRestore();
      if (getContext) Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', getContext);
    }
  });
});
