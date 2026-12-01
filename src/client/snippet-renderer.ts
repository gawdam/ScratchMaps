import L from 'leaflet';
import type { Feature, FeatureCollection, Geometry, Position } from 'geojson';
import capitals from './capital-data.json';
import { nationPalette } from './country-colors';
import { landmarks, visibleLandmarks, type Landmark, type LandmarkKind } from './landmarks';
import { coastlineContours, landBorderShading, mapCoastShadow, mapInk, mapOceanDeep, type MapColors } from './map-style';
import { getRiverStyle } from './river-style';
import { worldCountries } from './world-countries';
import { worldLakes, worldRivers } from './world-water';

export const snippetWidth = 280;
export const snippetHeight = 196;
const snippetZoom = 5;
const imageScale = 4;
const imageZoom = snippetZoom + 2;
const tileWidth = snippetWidth;
const tileHeight = snippetHeight;
const imageWidth = tileWidth * imageScale;
const imageHeight = tileHeight * imageScale;

export type LandmarkAssets = Record<LandmarkKind, { url: string; size: number; color: string }>;
export type SnippetClues = { oceanPercent: number; countries: number; lakes: number; mountains: number; forests: number; rivers: number };
export type SnippetRender = { background: string; colors: string; foregrounds: string[]; clues: SnippetClues };

export const oceanPercentFromLandPixels = (pixels: Uint8ClampedArray): number => {
  let land = 0;
  for (let index = 3; index < pixels.length; index += 4) {
    land += (pixels[index] ?? 0) / 255;
  }
  return Math.round((1 - land / (pixels.length / 4)) * 1000) / 10;
};

export const getSnippetBounds = (center: L.LatLng): L.LatLngBounds => {
  const point = L.CRS.EPSG3857.latLngToPoint(center, snippetZoom);
  return L.latLngBounds(
    L.CRS.EPSG3857.pointToLatLng(point.subtract([snippetWidth / 2, -snippetHeight / 2]), snippetZoom),
    L.CRS.EPSG3857.pointToLatLng(point.add([snippetWidth / 2, -snippetHeight / 2]), snippetZoom)
  );
};

export const getSnippetCapitalPositions = (center: L.LatLng): { x: number; y: number }[] => {
  const origin = L.CRS.EPSG3857.latLngToPoint(center, snippetZoom).subtract([snippetWidth / 2, snippetHeight / 2]);
  const project = (capital: { lat: number; lng: number }) =>
    L.CRS.EPSG3857.latLngToPoint(L.latLng(capital.lat, capital.lng), snippetZoom).subtract(origin);
  return visibleLandmarks(capitals, project, { x: snippetWidth, y: snippetHeight }, snippetZoom, snippetZoom)
    .map(project);
};

export const countSnippetLandmarks = (
  items: Landmark[],
  project: (landmark: Landmark) => { x: number; y: number }
): { mountains: number; forests: number } => {
  const counts = { mountains: 0, forests: 0 };
  for (const item of items) {
    const point = project(item);
    if (point.x < 0 || point.x > snippetWidth || point.y < 0 || point.y > snippetHeight) continue;
    if (item.kind === 'mountain') counts.mountains += 1;
    else counts.forests += 1;
  }
  return counts;
};

export const riverIntersectsBounds = (feature: Feature, bounds: L.Bounds): boolean => {
  const geometry = feature.geometry;
  const { min, max } = bounds;
  if (!min || !max) throw new Error('River bounds are invalid.');
  if (!geometry || (geometry.type !== 'LineString' && geometry.type !== 'MultiLineString')) {
    throw new Error('A river feature has invalid line geometry.');
  }
  const lines = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates;
  const project = (position: Position): L.Point => {
    const [lng, lat] = position;
    if (lng === undefined || lat === undefined) throw new Error('A river has invalid coordinates.');
    return L.CRS.EPSG3857.latLngToPoint(L.latLng(lat, lng), imageZoom);
  };
  const intersects = (a: L.Point, b: L.Point): boolean => {
    let start = 0;
    let end = 1;
    const axes: [number, number, number, number][] = [
      [a.x, b.x - a.x, min.x, max.x],
      [a.y, b.y - a.y, min.y, max.y],
    ];
    for (const [value, delta, lower, upper] of axes) {
      if (delta === 0) {
        if (value < lower || value > upper) return false;
        continue;
      }
      const first = (lower - value) / delta;
      const last = (upper - value) / delta;
      start = Math.max(start, Math.min(first, last));
      end = Math.min(end, Math.max(first, last));
      if (start > end) return false;
    }
    return true;
  };
  return lines.some((line) => {
    const first = line[0];
    if (!first) return false;
    let previous = project(first);
    if (bounds.contains(previous)) return true;
    for (let index = 1; index < line.length; index += 1) {
      const position = line[index];
      if (!position) throw new Error('A river has invalid coordinates.');
      const point = project(position);
      if (intersects(previous, point)) return true;
      previous = point;
    }
    return false;
  });
};

type Shape = {
  feature: Feature;
  path: Path2D;
  bounds: L.Bounds;
};

const makeCanvas = (width = imageWidth, height = imageHeight, willReadFrequently = false) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently });
  if (!context) throw new Error('Canvas rendering is unavailable.');
  return { canvas, context };
};

const makeShape = (feature: Feature): Shape | undefined => {
  const path = new Path2D();
  const bounds = L.bounds([]);
  let hasPoints = false;
  const addLine = (positions: Position[], close: boolean) => {
    let started = false;
    for (const position of positions) {
      const [lng, lat] = position;
      if (lng === undefined || lat === undefined) continue;
      const point = L.CRS.EPSG3857.latLngToPoint(L.latLng(lat, lng), imageZoom);
      bounds.extend(point);
      if (started) path.lineTo(point.x, point.y);
      else path.moveTo(point.x, point.y);
      started = true;
      hasPoints = true;
    }
    if (started && close) path.closePath();
  };
  const addGeometry = (geometry: Geometry | null) => {
    if (!geometry) return;
    switch (geometry.type) {
      case 'LineString': addLine(geometry.coordinates, false); break;
      case 'MultiLineString': geometry.coordinates.forEach((line) => addLine(line, false)); break;
      case 'Polygon': geometry.coordinates.forEach((ring) => addLine(ring, true)); break;
      case 'MultiPolygon': geometry.coordinates.forEach((polygon) => polygon.forEach((ring) => addLine(ring, true))); break;
      case 'GeometryCollection': geometry.geometries.forEach(addGeometry); break;
    }
  };
  addGeometry(feature.geometry);
  return hasPoints ? { feature, path, bounds } : undefined;
};

const makeShapes = (collection: FeatureCollection): Shape[] =>
  collection.features.map(makeShape).filter((shape): shape is Shape => shape !== undefined);

type SurveyShapes = { countries: Shape[]; lakes: Shape[] };
type SurveyResult = { oceanPercent: number; countries: number; lakes: number; antarctica: boolean };

const surveyShapes = (shapes: SurveyShapes, origin: L.Point): SurveyResult => {
  const world = 256 * 2 ** imageZoom;
  const view = L.bounds(origin, origin.add([imageWidth, imageHeight]));
  const land = makeCanvas(imageWidth, imageHeight, true);
  const countryMask = makeCanvas(imageWidth, imageHeight, true);
  const names = new Set<string>();
  const lakeFeatures = new Set<Feature>();
  const offsets = [-world, 0, world];
  for (const shape of shapes.countries) {
    for (const offset of offsets) {
      const { min, max } = shape.bounds;
      if (!min || !max || !L.bounds(min.add([offset, 0]), max.add([offset, 0])).intersects(view)) continue;
      countryMask.context.clearRect(0, 0, imageWidth, imageHeight);
      countryMask.context.setTransform(1, 0, 0, 1, offset - origin.x, -origin.y);
      countryMask.context.fill(shape.path, 'evenodd');
      countryMask.context.resetTransform();
      const pixels = countryMask.context.getImageData(0, 0, imageWidth, imageHeight).data;
      if (!pixels.some((value, index) => index % 4 === 3 && value > 0)) continue;
      const name = shape.feature.properties?.name;
      if (typeof name !== 'string' || name.length === 0) throw new Error('A country in the snippet has no name.');
      names.add(name);
      land.context.setTransform(1, 0, 0, 1, offset - origin.x, -origin.y);
      land.context.fill(shape.path, 'evenodd');
    }
  }
  for (const shape of shapes.lakes) {
    for (const offset of offsets) {
      const { min, max } = shape.bounds;
      if (!min || !max || !L.bounds(min.add([offset, 0]), max.add([offset, 0])).intersects(view)) continue;
      const left = Math.max(0, Math.floor(min.x + offset - origin.x));
      const top = Math.max(0, Math.floor(min.y - origin.y));
      const right = Math.min(imageWidth, Math.ceil(max.x + offset - origin.x));
      const bottom = Math.min(imageHeight, Math.ceil(max.y - origin.y));
      if (right <= left || bottom <= top) continue;
      countryMask.context.clearRect(left, top, right - left, bottom - top);
      countryMask.context.setTransform(1, 0, 0, 1, offset - origin.x, -origin.y);
      countryMask.context.fill(shape.path, 'evenodd');
      countryMask.context.resetTransform();
      if (countryMask.context.getImageData(left, top, right - left, bottom - top).data.some((value, index) => index % 4 === 3 && value > 0)) {
        lakeFeatures.add(shape.feature);
      }
      land.context.setTransform(1, 0, 0, 1, offset - origin.x, -origin.y);
      land.context.fill(shape.path, 'evenodd');
    }
  }
  return {
    oceanPercent: oceanPercentFromLandPixels(land.context.getImageData(0, 0, imageWidth, imageHeight).data),
    countries: names.size,
    lakes: lakeFeatures.size,
    antarctica: names.has('Antarctica'),
  };
};

export type GuessSurveyResult = SurveyResult & { rivers: number; mountains: number; forests: number };

export const createLandSurveyor = (minZoom: number) => {
  let shapes: (SurveyShapes & { rivers: Shape[] }) | undefined;
  return (center: L.LatLng): GuessSurveyResult => {
    shapes ??= { countries: makeShapes(worldCountries), lakes: makeShapes(worldLakes), rivers: makeShapes(worldRivers) };
    const wrapped = L.latLng(center.lat, ((center.lng + 180) % 360 + 360) % 360 - 180);
    const origin = L.CRS.EPSG3857.latLngToPoint(wrapped, imageZoom).subtract([imageWidth / 2, imageHeight / 2]);
    const projectLandmark = (point: { lat: number; lng: number }) => {
      const projected = L.CRS.EPSG3857.latLngToPoint(L.latLng(point.lat, point.lng), imageZoom);
      return { x: (projected.x - origin.x) / imageScale, y: (projected.y - origin.y) / imageScale };
    };
    const bounds = L.bounds(origin, origin.add([imageWidth, imageHeight]));
    const shown = visibleLandmarks(landmarks, projectLandmark, { x: snippetWidth, y: snippetHeight }, snippetZoom, minZoom);
    const { mountains, forests } = countSnippetLandmarks(shown, projectLandmark);
    const rivers = shapes.rivers.filter((shape) => shape.bounds.intersects(bounds) && riverIntersectsBounds(shape.feature, bounds)).length;
    return { ...surveyShapes(shapes, origin), rivers, mountains, forests };
  };
};

const loadIcon = async (asset: LandmarkAssets[LandmarkKind]): Promise<HTMLCanvasElement> => {
  const image = new Image();
  image.src = asset.url;
  await image.decode();
  const { canvas, context } = makeCanvas(asset.size * imageScale, asset.size * imageScale);
  const scale = Math.min(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight);
  const width = image.naturalWidth * scale;
  const height = image.naturalHeight * scale;
  context.drawImage(image, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
  context.globalCompositeOperation = 'source-in';
  context.fillStyle = asset.color;
  context.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
};

export const createSnippetRenderer = (
  countryColors: Map<Feature, number>,
  coastline: FeatureCollection,
  assets: LandmarkAssets,
  minZoom: number,
  mapColors: MapColors
) => {
  let shapes: { countries: Shape[]; lakes: Shape[]; rivers: Shape[]; coastline: Shape[] } | undefined;
  let iconPromise: Promise<Record<LandmarkKind, HTMLCanvasElement>> | undefined;

  return async (center: L.LatLng, signal: AbortSignal): Promise<SnippetRender | undefined> => {
    if (!iconPromise) {
      iconPromise = Promise.all([loadIcon(assets.mountain), loadIcon(assets.forest)])
        .then(([mountain, forest]) => ({ mountain, forest }))
        .catch((error: unknown) => {
          iconPromise = undefined;
          throw error;
        });
    }
    const icons = await iconPromise;
    if (signal.aborted) throw new DOMException('Snippet rendering was cancelled.', 'AbortError');
    if (!shapes) {
      shapes = {
        countries: makeShapes(worldCountries),
        lakes: makeShapes(worldLakes),
        rivers: makeShapes(worldRivers),
        coastline: makeShapes(coastline),
      };
    }
    const origin = L.CRS.EPSG3857.latLngToPoint(center, imageZoom).subtract([imageWidth / 2, imageHeight / 2]);
    const worldWidth = 256 * 2 ** imageZoom;
    if (origin.x < 0 || origin.x + imageWidth > worldWidth) return undefined;
    const padding = 32 * imageScale;
    const view = L.bounds(origin.subtract([padding, padding]), origin.add([imageWidth + padding, imageHeight + padding]));
    const visible = (items: Shape[]) => items.filter((shape) => shape.bounds.intersects(view));
    const countryShapes = visible(shapes.countries);
    const survey = surveyShapes(shapes, origin);
    if (survey.antarctica || survey.oceanPercent >= 100 || survey.countries === 0) return undefined;
    const projectLandmark = (point: { lat: number; lng: number }) => {
      const projected = L.CRS.EPSG3857.latLngToPoint(L.latLng(point.lat, point.lng), imageZoom);
      return { x: (projected.x - origin.x) / imageScale, y: (projected.y - origin.y) / imageScale };
    };
    const shownLandmarks = visibleLandmarks(landmarks, projectLandmark, { x: snippetWidth, y: snippetHeight }, snippetZoom, minZoom);
    const riverShapes = visible(shapes.rivers);
    const snippetBounds = L.bounds(origin, origin.add([imageWidth, imageHeight]));
    const clues = {
      oceanPercent: survey.oceanPercent,
      countries: survey.countries,
      lakes: survey.lakes,
      ...countSnippetLandmarks(shownLandmarks, projectLandmark),
      rivers: riverShapes.filter((shape) => riverIntersectsBounds(shape.feature, snippetBounds)).length,
    };

    const base = makeCanvas();
    base.context.fillStyle = mapColors.ocean;
    base.context.fillRect(0, 0, imageWidth, imageHeight);
    base.context.save();
    base.context.translate(imageWidth / 2, imageHeight / 2);
    base.context.scale(imageWidth / 2, imageHeight / 2);
    const vignette = base.context.createRadialGradient(0, 0, 0, 0, 0, Math.SQRT2);
    vignette.addColorStop(0.55, 'transparent');
    vignette.addColorStop(1, 'rgba(71, 38, 14, 0.25)');
    base.context.fillStyle = vignette;
    base.context.fillRect(-1, -1, 2, 2);
    base.context.restore();
    base.context.translate(-origin.x, -origin.y);
    const coast = visible(shapes.coastline);
    base.context.strokeStyle = mapCoastShadow;
    base.context.filter = `blur(${5 * imageScale}px)`;
    base.context.globalAlpha = 0.08;
    base.context.lineWidth = 31.2 * imageScale;
    for (const shape of coast) base.context.stroke(shape.path);
    base.context.filter = `blur(${3 * imageScale}px)`;
    base.context.globalAlpha = 0.16;
    base.context.lineWidth = 17.2 * imageScale;
    for (const shape of coast) base.context.stroke(shape.path);
    base.context.filter = 'none';
    base.context.globalAlpha = 1;
    base.context.lineCap = 'round';
    base.context.lineJoin = 'round';
    for (const width of coastlineContours) {
      base.context.strokeStyle = mapOceanDeep;
      base.context.globalAlpha = 0.75;
      base.context.lineWidth = (width + 1.5) * imageScale;
      for (const shape of coast) base.context.stroke(shape.path);
      base.context.strokeStyle = mapColors.ocean;
      base.context.globalAlpha = 1;
      base.context.lineWidth = width * imageScale;
      for (const shape of coast) base.context.stroke(shape.path);
    }
    const color = makeCanvas();
    color.context.translate(-origin.x, -origin.y);
    const water = makeCanvas();
    water.context.translate(-origin.x, -origin.y);
    const river = makeCanvas();
    river.context.translate(-origin.x, -origin.y);
    const edges = makeCanvas();
    edges.context.translate(-origin.x, -origin.y);
    const shading = makeCanvas();
    shading.context.translate(-origin.x, -origin.y);
    const landmark = makeCanvas();

    const grain = makeCanvas(32 * imageScale, 32 * imageScale);
    grain.context.fillStyle = mapColors.land;
    grain.context.fillRect(0, 0, grain.canvas.width, grain.canvas.height);
    grain.context.scale(imageScale, imageScale);
    grain.context.strokeStyle = mapCoastShadow;
    grain.context.lineWidth = 0.7;
    const grainPaths: [string, number][] = [
      ['M2 7 C8 5 10 9 16 7 S24 5 30 8', 0.14],
      ['M-3 23 C4 20 9 24 15 22 S24 20 35 23', 0.11],
      ['M6 14 l2 -1 M22 13 l2 1 M17 29 l2 -1', 0.2],
    ];
    for (const [path, opacity] of grainPaths) {
      grain.context.globalAlpha = opacity;
      grain.context.stroke(new Path2D(path));
    }
    const pattern = base.context.createPattern(grain.canvas, 'repeat');
    if (!pattern) throw new Error('Unable to create the snippet parchment texture.');
    base.context.fillStyle = pattern;
    for (const shape of countryShapes) {
      base.context.fill(shape.path, 'evenodd');
      const index = countryColors.get(shape.feature) ?? 0;
      color.context.fillStyle = nationPalette[index] ?? nationPalette[0];
      color.context.fill(shape.path, 'evenodd');
    }

    shading.context.strokeStyle = mapCoastShadow;
    shading.context.filter = `blur(${1.5 * imageScale}px)`;
    for (const [width, opacity] of landBorderShading) {
      shading.context.globalAlpha = opacity;
      shading.context.lineWidth = width * imageScale;
      for (const shape of countryShapes) shading.context.stroke(shape.path);
    }

    water.context.fillStyle = mapColors.ocean;
    water.context.strokeStyle = mapCoastShadow;
    water.context.lineWidth = 0.45 * imageScale;
    for (const shape of visible(shapes.lakes)) {
      if ((shape.feature.properties?.min_zoom ?? 0) > snippetZoom) continue;
      water.context.globalAlpha = 0.84;
      water.context.fill(shape.path, 'evenodd');
      water.context.globalAlpha = 1;
      water.context.stroke(shape.path);
    }

    const riverStyle = getRiverStyle(snippetZoom, 0);
    river.context.strokeStyle = riverStyle.color;
    river.context.globalAlpha = riverStyle.opacity;
    river.context.lineWidth = riverStyle.weight * imageScale;
    river.context.lineCap = 'round';
    river.context.lineJoin = 'round';
    for (const shape of riverShapes) river.context.stroke(shape.path);

    edges.context.strokeStyle = mapInk;
    edges.context.globalAlpha = 0.82;
    edges.context.lineCap = 'round';
    edges.context.lineJoin = 'round';
    edges.context.lineWidth = 2.4 * imageScale;
    edges.context.setLineDash([8 * imageScale, 6 * imageScale]);
    for (const shape of visible(shapes.countries)) edges.context.stroke(shape.path);
    edges.context.setLineDash([]);
    edges.context.globalAlpha = 0.9;
    edges.context.lineWidth = 3.2 * imageScale;
    for (const shape of coast) edges.context.stroke(shape.path);

    for (const item of shownLandmarks) {
      const point = projectLandmark(item);
      const icon = icons[item.kind];
      const size = assets[item.kind].size * imageScale;
      landmark.context.drawImage(icon, point.x * imageScale - size / 2, point.y * imageScale - size / 2, size, size);
    }

    const background = base.canvas.toDataURL('image/png');
    const colors = color.canvas.toDataURL('image/png');
    const output = makeCanvas();
    const foregrounds: string[] = [];
    for (let index = 0; index < 4; index += 1) {
      output.context.clearRect(0, 0, imageWidth, imageHeight);
      const layers = [shading.canvas, water.canvas, ...(index & 1 ? [river.canvas] : []),
        ...(index & 2 ? [landmark.canvas] : []), edges.canvas];
      for (const layer of layers) {
        output.context.globalAlpha = 1;
        output.context.drawImage(layer, 0, 0);
      }
      foregrounds.push(output.canvas.toDataURL('image/png'));
    }
    return { background, colors, foregrounds, clues };
  };
};
