import { mapRiver } from './map-style';

export const getRiverStyle = (zoom: number, minZoom: number) => ({
  color: mapRiver,
  opacity: zoom >= Math.min(minZoom, 5) ? 0.88 : 0,
  weight: 2.5,
});
