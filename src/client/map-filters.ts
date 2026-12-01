import { Circle, Filter, Mountain, Palette, Text, Thermometer, Tree, Users, Waves } from '@matita/icons';
import L from 'leaflet';
import { matitaSvg } from './icon-svg';

export const createMapFilters = (
  map: L.Map,
  layers: { colors: L.Layer; rivers: L.Layer; landmarks: L.Layer; capitals: L.Layer; names: L.Layer; population: L.Layer; temperature: L.Layer }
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

    const layerOptions = [
      { label: 'Country colors', color: '#f2ad54', icon: matitaSvg(Palette, 'currentColor'), layer: layers.colors },
      { label: 'Rivers', color: '#78b6d4', icon: matitaSvg(Waves, 'currentColor'), layer: layers.rivers },
      { label: 'Landmarks', color: '#a7c87a', icon: `${matitaSvg(Mountain, 'currentColor', 18)}${matitaSvg(Tree, 'currentColor', 18)}`, layer: layers.landmarks },
      { label: 'Capitals', color: '#f2ad54', icon: matitaSvg(Circle, 'currentColor'), layer: layers.capitals },
      { label: 'Names', color: '#f5ead1', icon: matitaSvg(Text, 'currentColor'), layer: layers.names },
      { label: 'Population density', color: '#e9a6a6', icon: matitaSvg(Users, 'currentColor'), layer: layers.population },
      { label: 'Temperature', color: '#ef8d5b', icon: matitaSvg(Thermometer, 'currentColor'), layer: layers.temperature },
    ];
    const layerButtons = layerOptions.map(({ label, color, icon, layer }) => {
      const button = L.DomUtil.create('button', 'map-filter-button', panel);
      button.type = 'button';
      button.setAttribute('aria-label', label);
      button.title = label;
      button.style.color = color;
      button.innerHTML = icon;
      button.addEventListener('click', () => {
        const added = !map.hasLayer(layer);
        if (added) map.addLayer(layer);
        else map.removeLayer(layer);
        map.fire(added ? 'overlayadd' : 'overlayremove', { layer });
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
