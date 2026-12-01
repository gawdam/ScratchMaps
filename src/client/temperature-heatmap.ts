import L from 'leaflet';
import { createRasterMapLayer, drawRasterSnippet, loadRasterImage } from './raster-overlay';

const temperatureUrl = new URL('./temperature-1981-2010.png', import.meta.url).href;

export const loadTemperatureImage = (): Promise<HTMLImageElement> => loadRasterImage(temperatureUrl);
export const createTemperatureMapLayer = (map: L.Map, image: HTMLImageElement): L.ImageOverlay =>
  createRasterMapLayer(map, image, 'map-temperature', 426, 'temperature-map-overlay');
export const drawTemperatureSnippet = drawRasterSnippet;
