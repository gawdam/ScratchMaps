import { describe, expect, it, vi } from 'vitest';
import L from 'leaflet';
import { createMapFilters } from './map-filters';

describe('map filters', () => {
  it('uses icon buttons to toggle map layers independently of hints', () => {
    const container = document.createElement('div');
    document.body.append(container);
    const map = L.map(container, { zoomControl: false }).setView([0, 0], 2);
    const layers = {
      colors: L.layerGroup(),
      rivers: L.layerGroup().addTo(map),
      landmarks: L.layerGroup().addTo(map),
      capitals: L.layerGroup().addTo(map),
      names: L.layerGroup().addTo(map),
      population: L.layerGroup().addTo(map),
      temperature: L.layerGroup().addTo(map),
    };
    const control = createMapFilters(map, layers).addTo(map);
    try {
      const options = container.querySelectorAll('.map-filter-button');
      expect(options).toHaveLength(7);
      expect([...options].every((button) => button.textContent === '')).toBe(true);
      const colors = container.querySelector<HTMLButtonElement>('[aria-label="Country colors"]');
      const rivers = container.querySelector<HTMLButtonElement>('[aria-label="Rivers"]');
      const population = container.querySelector<HTMLButtonElement>('[aria-label="Population density"]');
      if (!colors || !rivers || !population) throw new Error('Missing filter controls.');
      const overlayEvent = vi.fn();
      map.on('overlayadd', overlayEvent);
      colors.click();
      expect(map.hasLayer(layers.colors)).toBe(true);
      expect(colors.getAttribute('aria-pressed')).toBe('true');
      expect(overlayEvent).toHaveBeenCalledOnce();
      rivers.click();
      expect(map.hasLayer(layers.rivers)).toBe(false);
      expect(rivers.getAttribute('aria-pressed')).toBe('false');
      expect(population.disabled).toBe(false);
      expect(population.getAttribute('aria-pressed')).toBe('true');
      population.click();
      expect(map.hasLayer(layers.population)).toBe(false);
      expect(population.getAttribute('aria-pressed')).toBe('false');
      population.click();
      expect(map.hasLayer(layers.population)).toBe(true);
      expect(population.getAttribute('aria-pressed')).toBe('true');
    } finally {
      control.remove();
      map.remove();
      container.remove();
    }
  });
});
