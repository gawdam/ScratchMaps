import L from 'leaflet';
import { snippetHeight, snippetWidth } from './snippet-renderer';

const snippetZoom = 5;
const maxLatitude = 85.0511287798066;

export const loadRasterImage = async (url: string): Promise<HTMLImageElement> => {
  const image = new Image();
  image.src = url;
  await image.decode();
  if (!image.naturalWidth || !image.naturalHeight) throw new Error('Raster image is empty.');
  return image;
};

export const createRasterMapLayer = (
  map: L.Map, image: HTMLImageElement, paneName: string, zIndex: number, className: string
): L.ImageOverlay => {
  const pane = map.getPane(paneName) ?? map.createPane(paneName);
  pane.style.zIndex = String(zIndex);
  pane.style.pointerEvents = 'none';
  return L.imageOverlay(image.src, [[-maxLatitude, -180], [maxLatitude, 180]], {
    pane: paneName,
    interactive: false,
    className,
  });
};

export const drawRasterSnippet = (image: HTMLImageElement, canvas: HTMLCanvasElement, center: L.LatLng): void => {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas rendering is unavailable for the raster overlay.');
  const world = 256 * 2 ** snippetZoom;
  const point = L.CRS.EPSG3857.latLngToPoint(center, snippetZoom);
  const originX = point.x - snippetWidth / 2;
  const originY = point.y - snippetHeight / 2;
  const scaleX = canvas.width / snippetWidth;
  const scaleY = canvas.height / snippetHeight;
  const top = Math.max(0, originY);
  const bottom = Math.min(world, originY + snippetHeight);
  context.clearRect(0, 0, canvas.width, canvas.height);
  if (bottom <= top) return;
  for (let wrap = Math.floor(originX / world); wrap <= Math.floor((originX + snippetWidth) / world); wrap += 1) {
    const left = Math.max(originX, wrap * world);
    const right = Math.min(originX + snippetWidth, (wrap + 1) * world);
    if (right <= left) continue;
    context.drawImage(
      image,
      (left - wrap * world) / world * image.naturalWidth,
      top / world * image.naturalHeight,
      (right - left) / world * image.naturalWidth,
      (bottom - top) / world * image.naturalHeight,
      (left - originX) * scaleX,
      (top - originY) * scaleY,
      (right - left) * scaleX,
      (bottom - top) * scaleY
    );
  }
};
