import { describe, expect, it, vi } from 'vitest';
import L from 'leaflet';
import { averageTemperaturePixels, createTemperatureMapLayer, drawTemperatureSnippet } from './temperature-heatmap';
import { snippetHeight, snippetWidth } from './snippet-renderer';

describe('temperature heatmap projection', () => {
  it('aligns the snippet with the corresponding Web Mercator image region', () => {
    const image = new Image();
    Object.defineProperties(image, { naturalWidth: { value: 4096 }, naturalHeight: { value: 4096 } });
    const canvas = document.createElement('canvas');
    canvas.width = 560;
    canvas.height = 392;
    const drawImage = vi.fn();
    Object.defineProperty(canvas, 'getContext', { value: () => ({ drawImage, clearRect: vi.fn() }) });
    drawTemperatureSnippet(image, canvas, L.latLng(0, 0));
    const world = 256 * 2 ** 5;
    expect(drawImage).toHaveBeenCalledOnce();
    expect(drawImage).toHaveBeenCalledWith(
      image,
      (world / 2 - snippetWidth / 2) / world * 4096,
      (world / 2 - snippetHeight / 2) / world * 4096,
      snippetWidth / world * 4096,
      snippetHeight / world * 4096,
      0, 0, 560, 392
    );
  });

  it('wraps a snippet across the date line without stretching', () => {
    const image = new Image();
    Object.defineProperties(image, { naturalWidth: { value: 4096 }, naturalHeight: { value: 4096 } });
    const canvas = document.createElement('canvas');
    canvas.width = 560;
    canvas.height = 392;
    const drawImage = vi.fn();
    Object.defineProperty(canvas, 'getContext', { value: () => ({ drawImage, clearRect: vi.fn() }) });
    drawTemperatureSnippet(image, canvas, L.latLng(0, 180));
    expect(drawImage).toHaveBeenCalledTimes(2);
    expect(drawImage.mock.calls[0]?.[5]).toBe(0);
    expect(drawImage.mock.calls[0]?.[7]).toBe(280);
    expect(drawImage.mock.calls[1]?.[1]).toBe(0);
    expect(drawImage.mock.calls[1]?.[5]).toBe(280);
    expect(drawImage.mock.calls[1]?.[7]).toBe(280);
  });

  it('bounds the map overlay to the Web Mercator world', () => {
    const container = document.createElement('div');
    const map = L.map(container);
    const image = new Image();
    image.src = '/temperature.png';
    try {
      const layer = createTemperatureMapLayer(map, image);
      expect(layer.getBounds().getWest()).toBe(-180);
      expect(layer.getBounds().getEast()).toBe(180);
      expect(layer.getBounds().getNorth()).toBeCloseTo(85.05112878);
      expect(layer.getBounds().getSouth()).toBeCloseTo(-85.05112878);
      expect(layer.options.pane).toBe('map-temperature');
      expect(map.getPane('map-temperature')?.style.zIndex).toBe('426');
    } finally {
      map.remove();
    }
  });

  it('averages temperature palette values and ignores transparent ocean pixels', () => {
    const pixels = new Uint8ClampedArray([
      237, 159, 241, 205, 200, 39, 27, 205, 0, 0, 0, 0,
    ]);
    expect(averageTemperaturePixels(pixels, 3, 1, L.latLng(0, 0))).toBeCloseTo(-4);
    expect(averageTemperaturePixels(new Uint8ClampedArray(4), 1, 1, L.latLng(0, 0))).toBeUndefined();
    expect(() => averageTemperaturePixels(pixels, 1, 1, L.latLng(0, 0))).toThrow('Invalid temperature raster dimensions');
  });
});
