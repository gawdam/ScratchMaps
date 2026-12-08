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
      temperature: L.layerGroup().addTo(map),
    };
    const control = createMapFilters(map, layers).addTo(map);
    try {
      const options = container.querySelectorAll('.map-filter-button');
      expect(options).toHaveLength(6);
      expect([...options].every((button) => ['', '$'].includes(button.textContent ?? ''))).toBe(true);
      expect(container.querySelectorAll('.map-filter-cost')).toHaveLength(2);
      const colors = container.querySelector<HTMLButtonElement>('[aria-label^="Country colors"]');
      const rivers = container.querySelector<HTMLButtonElement>('[aria-label="Rivers"]');
      const temperature = container.querySelector<HTMLButtonElement>('[aria-label^="Temperature"]');
      expect(container.querySelector('[aria-label^="Population density"]')).toBeNull();
      if (!colors || !rivers || !temperature) throw new Error('Missing filter controls.');
      const overlayEvent = vi.fn();
      map.on('overlayadd', overlayEvent);
      colors.click();
      expect(map.hasLayer(layers.colors)).toBe(true);
      expect(colors.getAttribute('aria-pressed')).toBe('true');
      expect(overlayEvent).toHaveBeenCalledOnce();
      rivers.click();
      expect(map.hasLayer(layers.rivers)).toBe(false);
      expect(rivers.getAttribute('aria-pressed')).toBe('false');
      expect(temperature.disabled).toBe(false);
      expect(temperature.getAttribute('aria-pressed')).toBe('true');
      temperature.click();
      expect(map.hasLayer(layers.temperature)).toBe(false);
      expect(temperature.getAttribute('aria-pressed')).toBe('false');
      temperature.click();
      expect(map.hasLayer(layers.temperature)).toBe(true);
      expect(temperature.getAttribute('aria-pressed')).toBe('true');
    } finally {
      control.remove();
      map.remove();
      container.remove();
    }
  });

  it.each(['Temperature', 'Country colors'])('asks for 500p before enabling %s', (label) => {
    const container = document.createElement('div');
    document.body.append(container);
    const map = L.map(container, { zoomControl: false }).setView([0, 0], 2);
    const layers = {
      colors: L.layerGroup(), rivers: L.layerGroup(), landmarks: L.layerGroup(), capitals: L.layerGroup(),
      names: L.layerGroup(), temperature: L.layerGroup(),
    };
    const control = createMapFilters(map, layers, () => false).addTo(map);
    try {
      const button = container.querySelector<HTMLButtonElement>(`[aria-label^="${label}"]`);
      const layer = label === 'Temperature' ? layers.temperature : layers.colors;
      expect(button?.getAttribute('aria-label')).toContain('500 points');
      expect(button?.querySelector('.map-filter-cost')?.textContent).toBe('$');
      button?.click();
      expect(map.hasLayer(layer)).toBe(false);
      expect(container.querySelector('.map-filter-confirm-buy')?.textContent).toBe('-500p');
      container.querySelector<HTMLButtonElement>('.map-filter-confirm-buy')?.click();
      expect(map.hasLayer(layer)).toBe(true);
      expect(container.querySelector('.map-filter-confirm')).toBeNull();
    } finally {
      control.remove();
      map.remove();
      container.remove();
    }
  });
});
