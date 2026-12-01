import L from 'leaflet';
import { createRasterMapLayer, drawRasterSnippet, loadRasterImage } from './raster-overlay';

const populationUrl = new URL('./population-2020.png', import.meta.url).href;

export const loadPopulationImage = (): Promise<HTMLImageElement> => loadRasterImage(populationUrl);
export const createPopulationMapLayer = (map: L.Map, image: HTMLImageElement): L.ImageOverlay =>
  createRasterMapLayer(map, image, 'map-population', 425, 'population-map-overlay');
export const drawPopulationSnippet = drawRasterSnippet;
