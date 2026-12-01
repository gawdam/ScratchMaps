import L from 'leaflet';
import { createRasterMapLayer, drawRasterSnippet, loadRasterImage } from './raster-overlay';
import { snippetHeight, snippetWidth } from './snippet-renderer';

const temperatureUrl = new URL('./temperature-1981-2010.png', import.meta.url).href;

export const loadTemperatureImage = (): Promise<HTMLImageElement> => loadRasterImage(temperatureUrl);
export const createTemperatureMapLayer = (map: L.Map, image: HTMLImageElement): L.ImageOverlay =>
  createRasterMapLayer(map, image, 'map-temperature', 426, 'temperature-map-overlay');
export const drawTemperatureSnippet = drawRasterSnippet;

const stops: [number, [number, number, number]][] = [
  [-40, [237, 159, 241]], [-25, [85, 52, 160]], [-15, [25, 68, 182]],
  [0, [33, 170, 226]], [10, [21, 166, 82]], [17, [236, 218, 37]],
  [25, [242, 125, 19]], [32, [200, 39, 27]],
];
const palette = Array.from({ length: 127 }, (_, index) => {
  const temperature = -40 + index * 72 / 126;
  const upper = stops.findIndex(([value]) => value >= temperature);
  const end = stops[Math.max(upper, 0)];
  const start = stops[Math.max(upper - 1, 0)];
  if (!start || !end) throw new Error('Invalid temperature palette.');
  const fraction = end[0] === start[0] ? 0 : (temperature - start[0]) / (end[0] - start[0]);
  return { temperature, color: start[1].map((channel, i) => Math.round(channel + ((end[1][i] ?? channel) - channel) * fraction)) };
});

export const averageTemperaturePixels = (
  pixels: Uint8ClampedArray, width: number, height: number, center: L.LatLng
): number | undefined => {
  if (pixels.length !== width * height * 4 || width <= 0 || height <= 0) throw new Error('Invalid temperature raster dimensions.');
  const top = L.CRS.EPSG3857.latLngToPoint(center, 5).y - snippetHeight / 2;
  const lookup = new Map<number, number>();
  let total = 0;
  let weight = 0;
  for (let y = 0; y < height; y += 1) {
    const latitude = L.CRS.EPSG3857.pointToLatLng(L.point(0, top + (y + 0.5) * snippetHeight / height), 5).lat;
    const area = Math.cos(latitude * Math.PI / 180) ** 2;
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      if (!pixels[offset + 3]) continue;
      const red = pixels[offset] ?? 0;
      const green = pixels[offset + 1] ?? 0;
      const blue = pixels[offset + 2] ?? 0;
      const key = red * 65536 + green * 256 + blue;
      let temperature = lookup.get(key);
      if (temperature === undefined) {
        let closest = Infinity;
        for (const entry of palette) {
          const distance = (red - (entry.color[0] ?? 0)) ** 2 + (green - (entry.color[1] ?? 0)) ** 2 + (blue - (entry.color[2] ?? 0)) ** 2;
          if (distance < closest) {
            closest = distance;
            temperature = entry.temperature;
          }
        }
        if (temperature === undefined) throw new Error('Temperature palette is empty.');
        lookup.set(key, temperature);
      }
      total += temperature * area;
      weight += area;
    }
  }
  return weight ? total / weight : undefined;
};

export const estimateAverageTemperature = (image: HTMLImageElement, center: L.LatLng): number | undefined => {
  const canvas = document.createElement('canvas');
  canvas.width = snippetWidth;
  canvas.height = snippetHeight;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canvas rendering is unavailable for temperature survey.');
  context.imageSmoothingEnabled = false;
  drawRasterSnippet(image, canvas, center);
  return averageTemperaturePixels(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, center);
};
