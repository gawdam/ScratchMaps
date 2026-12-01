import { Circle, Filter, Mountain, Palette, Text, Thermometer, Tree, Users, Waves } from '@matita/icons';
import L from 'leaflet';
import { matitaSvg } from './icon-svg';

export const filterCosts = { population: 100, temperature: 200, colors: 500 } as const;

export const createMapFilters = (
  map: L.Map,
  layers: { colors: L.Layer; rivers: L.Layer; landmarks: L.Layer; capitals: L.Layer; names: L.Layer; population: L.Layer; temperature: L.Layer },
  isPurchased: (kind: keyof typeof filterCosts) => boolean = () => true
): L.Control => {
  const control = new L.Control({ position: 'topright' });
  let update = () => {};
  control.onAdd = () => {
    const container = L.DomUtil.create('div', 'map-filters');
    const toggle = L.DomUtil.create('button', 'map-filters-toggle', container);
    toggle.type = 'button';
    toggle.setAttribute('aria-label', 'Map filters');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.innerHTML = matitaSvg(Filter, 'currentColor');
    const panel = L.DomUtil.create('div', 'map-filters-panel', container);
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-label', 'Map filter options');
    panel.hidden = true;
    toggle.addEventListener('click', () => {
      panel.hidden = !panel.hidden;
      toggle.setAttribute('aria-expanded', String(!panel.hidden));
    });

    const confirmPurchase = (label: string, cost: number, onConfirm: () => void) => {
      const backdrop = L.DomUtil.create('div', 'map-filter-confirm', map.getContainer());
      const dialog = L.DomUtil.create('div', 'map-filter-confirm-box', backdrop);
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('aria-label', `Show the ${label} on the map?`);
      const question = L.DomUtil.create('p', '', dialog);
      question.textContent = `Show the ${label} on the map?`;
      const actions = L.DomUtil.create('div', 'map-filter-confirm-actions', dialog);
      const cancel = L.DomUtil.create('button', 'map-filter-confirm-cancel', actions);
      cancel.type = 'button';
      cancel.textContent = 'Cancel';
      const confirm = L.DomUtil.create('button', 'map-filter-confirm-buy', actions);
      confirm.type = 'button';
      confirm.textContent = `-$${cost}`;
      L.DomEvent.disableClickPropagation(backdrop);
      const close = () => backdrop.remove();
      cancel.addEventListener('click', close);
      confirm.addEventListener('click', () => {
        close();
        onConfirm();
      });
      confirm.focus();
    };
    const layerOptions: { label: string; color: string; icon: string; layer: L.Layer; cost?: number; kind?: keyof typeof filterCosts; noun?: string }[] = [
      { label: 'Rivers', color: '#2f8bb5', icon: matitaSvg(Waves, 'currentColor'), layer: layers.rivers },
      { label: 'Landmarks', color: '#5b8a2f', icon: `${matitaSvg(Mountain, 'currentColor', 18)}${matitaSvg(Tree, 'currentColor', 18)}`, layer: layers.landmarks },
      { label: 'Capitals', color: '#c93b2b', icon: matitaSvg(Circle, 'currentColor'), layer: layers.capitals },
      { label: 'Names', color: '#7a5a2a', icon: matitaSvg(Text, 'currentColor'), layer: layers.names },
      { label: 'Population density', color: '#c9524f', icon: matitaSvg(Users, 'currentColor'),       layer: layers.population, cost: filterCosts.population, kind: 'population', noun: 'population density' },
            { label: 'Temperature', color: '#e0622b', icon: matitaSvg(Thermometer, 'currentColor'), layer: layers.temperature, cost: filterCosts.temperature, kind: 'temperature', noun: 'temperature' },
            { label: 'Country colors', color: '#d9822b', icon: matitaSvg(Palette, 'currentColor'), layer: layers.colors, cost: filterCosts.colors, kind: 'colors', noun: 'country colors' },
    ];
          const layerButtons = layerOptions.map(({ label, color, icon, layer, cost, kind, noun }) => {
      const button = L.DomUtil.create('button', 'map-filter-button', panel);
      button.type = 'button';
      const description = cost ? `${label} (costs ${cost} points, once per round)` : label;
      button.setAttribute('aria-label', description);
      button.title = description;
      button.style.setProperty('--filter-color', color);
      button.innerHTML = icon;
      if (cost) {
        const badge = L.DomUtil.create('span', 'map-filter-cost', button);
        badge.textContent = '$';
        badge.setAttribute('aria-hidden', 'true');
      }
      const toggleLayer = () => {
        const added = !map.hasLayer(layer);
        if (added) map.addLayer(layer);
        else map.removeLayer(layer);
        map.fire(added ? 'overlayadd' : 'overlayremove', { layer });
      };
      button.addEventListener('click', () => {
        if (cost && kind && noun && !map.hasLayer(layer) && !isPurchased(kind)) confirmPurchase(noun, cost, toggleLayer);
        else toggleLayer();
      });
      return { button, layer };
    });
    update = () => {
      for (const { button, layer } of layerButtons) {
        button.setAttribute('aria-pressed', String(map.hasLayer(layer)));
      }
    };
    map.on('layeradd layerremove', update);
    update();
    L.DomEvent.disableClickPropagation(container);
    L.DomEvent.disableScrollPropagation(container);
    return container;
  };
  control.onRemove = () => {
    map.off('layeradd layerremove', update);
  };
  return control;
};
