import 'leaflet/dist/leaflet.css';
import '@fontsource/im-fell-english/400.css';
import '@fontsource/im-fell-english/400-italic.css';
import './index.css';

import { StrictMode, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { context } from '@devvit/web/client';
import { Circle, Info } from '@matita/icons';
import { PlopProvider, Progress, Tag, WordSticker } from '@plop-ui/react';
import L, { type StyleFunction } from 'leaflet';
import type { Feature, MultiLineString } from 'geojson';
import { colorCountries, getCountryCoastline, nationPalette } from './country-colors';
import capitals from './capital-data.json';
import { matitaSvg } from './icon-svg';
import { landmarks, visibleLandmarks } from './landmarks';
import { addLocationChallenge, type DailyOptions } from './location-challenge';
import { coastlineContours, defaultMapColors, landBorderShading, mapCoastShadow, mapInk, mapOceanDeep } from './map-style';
import { createMapFilters } from './map-filters';
import { installButtonClickSounds } from './ui-sound';
import { SoundToggle } from './sound-toggle';

installButtonClickSounds();
import { Tutorial } from './tutorial';
import { countryLabelInBounds, prepareCountryLabel, showDetailNames, type MapLabel } from './map-labels';
import riverLabels from './river-label-data.json';
import { getRiverStyle } from './river-style';
import type { LandmarkAssets } from './snippet-renderer';
import { worldCountries } from './world-countries';
import { worldLakes, worldRivers } from './world-water';
import { trpc } from './trpc';
import { DailyResults } from './daily-results';
import { dailyJourneyReady } from './daily-journey';

const landmarkAssets: LandmarkAssets = {
  mountain: { url: new URL('../../icons/mountains.png', import.meta.url).href, color: mapInk, size: 42 },
  forest: { url: new URL('../../icons/trees.png', import.meta.url).href, color: mapInk, size: 25.2 },
};

const ScratchMapsLogo = () => <WordSticker tone="mustard" size={30} tilt={-2}>Scratch Maps</WordSticker>;

export const App = ({ daily }: { daily?: DailyOptions }) => {
  const tutorialMode = document.documentElement.dataset.gameMode === 'tutorial';
  const mapElement = useRef<HTMLDivElement>(null);
  const challengeRef = useRef<ReturnType<typeof addLocationChallenge> | null>(null);
  const [challengeLogo, setChallengeLogo] = useState<HTMLDivElement | null>(null);

  const [progress, setProgress] = useState(8);
  const [shownProgress, setShownProgress] = useState(0);
  const [renderedProgress, setRenderedProgress] = useState(0);
  const loadingElement = useRef<HTMLDivElement>(null);
  const [assetsLoaded, setAssetsLoaded] = useState(false);
  const [loadingDone, setLoadingDone] = useState(false);
  const [tutorialDismissed, setTutorialDismissed] = useState(!tutorialMode);

  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const elapsed = Math.min(now - last, 100);
      last = now;
      setShownProgress((current) => {
        const gap = progress - current;
        if (gap < 0.1) return progress;
        return Math.min(progress, current + Math.max(gap * (1 - Math.exp(-elapsed / 350)), elapsed * 0.004));
      });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [progress]);

  useEffect(() => {
    if (loadingDone) return;
    // Read the fill's rendered width so the text matches the transitioning bar.
    let frame = 0;
    const measure = () => {
      const fill = loadingElement.current?.querySelector('.Progress_fill');
      const track = loadingElement.current?.querySelector('.Progress_track');
      if (fill && track) {
        const full = track.getBoundingClientRect().width - 8;
        const rendered = full > 0 ? Math.min(100, Math.max(0, (fill.getBoundingClientRect().width / full) * 100)) : 0;
        setRenderedProgress(rendered);
        if (shownProgress >= 100 && rendered >= 99.5) {
          const ready = challengeRef.current?.activate();
          if (daily && ready) dailyJourneyReady();
          setLoadingDone(true);
          return;
        }
      }
      frame = requestAnimationFrame(measure);
    };
    frame = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(frame);
  }, [shownProgress, loadingDone, daily]);

  useEffect(() => {
    let cancelled = false;
    const steps = [
      { weight: 40, load: () => Promise.all([document.fonts.load('16px "IM Fell English"'), document.fonts.load('italic 16px "IM Fell English"')]) },
      { weight: 42, load: () => import('./population-count').then((module) => module.loadPopulationCounts()) },
    ];
    const run = async () => {
      let total = 8;
      for (const step of steps) {
        await step.load().catch((error: unknown) => console.error('Unable to preload asset:', error));
        if (cancelled) return;
        total += step.weight;
        setProgress(total);
      }
      // Give the bar time to catch up before the synchronous map build blocks painting.
      await new Promise((resolve) => setTimeout(resolve, 900));
      if (!cancelled) setAssetsLoaded(true);
    };
    void run();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const mapContainer = mapElement.current;
    if (!mapContainer || !assetsLoaded) {
      return;
    }
    const mapColors = defaultMapColors;

    const worldBounds = L.latLngBounds([
      [-85.05112878, -180],
      [85.05112878, 180],
    ]);
    const map = L.map(mapContainer, {
      zoomControl: false,
      attributionControl: false,
      maxZoom: 12,
      zoomSnap: 0.1,
      maxBounds: worldBounds,
      maxBoundsViscosity: 0.8,
      renderer: L.canvas(),
    });
    map.fitBounds(worldBounds, { padding: [0, 0] });
    map.setMinZoom(Math.min(2, map.getZoom()));
    map.setView(worldBounds.getCenter(), 2, { animate: false });
    const countryPane = map.createPane('map-country-fills');
    countryPane.style.zIndex = '410';
    const countryRenderer = L.svg({ pane: 'map-country-fills' }).addTo(map);
    const countrySvg = countryPane.querySelector('svg');
    if (countrySvg) {
      const svgNamespace = 'http://www.w3.org/2000/svg';
      const defs = document.createElementNS(svgNamespace, 'defs');
      const pattern = document.createElementNS(svgNamespace, 'pattern');
      pattern.setAttribute('id', 'country-parchment-grain');
      pattern.setAttribute('width', '32');
      pattern.setAttribute('height', '32');
      pattern.setAttribute('patternUnits', 'userSpaceOnUse');

      const base = document.createElementNS(svgNamespace, 'rect');
      base.setAttribute('width', '32');
      base.setAttribute('height', '32');
      base.setAttribute('fill', mapColors.land);
      base.classList.add('map-land-color');
      pattern.append(base);

      for (const [path, opacity] of [
        ['M2 7 C8 5 10 9 16 7 S24 5 30 8', '0.14'],
        ['M-3 23 C4 20 9 24 15 22 S24 20 35 23', '0.11'],
        ['M6 14 l2 -1 M22 13 l2 1 M17 29 l2 -1', '0.2'],
      ] as const) {
        const grain = document.createElementNS(svgNamespace, 'path');
        grain.setAttribute('d', path);
        grain.setAttribute('fill', 'none');
        grain.setAttribute('stroke', mapCoastShadow);
        grain.setAttribute('stroke-width', '0.7');
        grain.setAttribute('opacity', opacity);
        pattern.append(grain);
      }

      defs.append(pattern);
      countrySvg.prepend(defs);
    }

    const coastlineShadowPane = map.createPane('map-coastline-shadow');
    coastlineShadowPane.style.zIndex = '405';
    const contourPane = map.createPane('map-ocean-contours');
    contourPane.style.zIndex = '406';
    const landShadePane = map.createPane('map-land-shading');
    landShadePane.style.zIndex = '420';
    const coastlinePane = map.createPane('map-coastline');
    coastlinePane.style.zIndex = '630';
    const borderPane = map.createPane('map-borders');
    borderPane.style.zIndex = '625';
    const waterPane = map.createPane('map-water');
    waterPane.style.zIndex = '430';
    const borderRenderer = L.canvas({ pane: 'map-borders' }).addTo(map);
    const waterRenderer = L.canvas({ pane: 'map-water' }).addTo(map);
    const coastlineShadowRenderer = L.svg({ pane: 'map-coastline-shadow' }).addTo(map);
    const coastlineRenderer = L.svg({ pane: 'map-coastline' }).addTo(map);
    const coastlineSvg = coastlineShadowPane.querySelector('svg');
    if (coastlineSvg) {
      const svgNamespace = 'http://www.w3.org/2000/svg';
      const defs = document.createElementNS(svgNamespace, 'defs');
      const filter = document.createElementNS(svgNamespace, 'filter');
      filter.setAttribute('id', 'coastline-shading');
      filter.setAttribute('x', '-50%');
      filter.setAttribute('y', '-50%');
      filter.setAttribute('width', '200%');
      filter.setAttribute('height', '200%');

      const outerDilate = document.createElementNS(svgNamespace, 'feMorphology');
      outerDilate.setAttribute('in', 'SourceAlpha');
      outerDilate.setAttribute('operator', 'dilate');
      outerDilate.setAttribute('radius', '14');
      outerDilate.setAttribute('result', 'outer-shape');

      const outerBlur = document.createElementNS(svgNamespace, 'feGaussianBlur');
      outerBlur.setAttribute('in', 'outer-shape');
      outerBlur.setAttribute('stdDeviation', '5');
      outerBlur.setAttribute('result', 'outer-blur');

      const outerColor = document.createElementNS(svgNamespace, 'feFlood');
      outerColor.setAttribute('flood-color', mapCoastShadow);
      outerColor.setAttribute('flood-opacity', '0.08');
      outerColor.setAttribute('result', 'outer-color');

      const outerShade = document.createElementNS(svgNamespace, 'feComposite');
      outerShade.setAttribute('in', 'outer-color');
      outerShade.setAttribute('in2', 'outer-blur');
      outerShade.setAttribute('operator', 'in');
      outerShade.setAttribute('result', 'outer-shade');

      const midDilate = document.createElementNS(svgNamespace, 'feMorphology');
      midDilate.setAttribute('in', 'SourceAlpha');
      midDilate.setAttribute('operator', 'dilate');
      midDilate.setAttribute('radius', '7');
      midDilate.setAttribute('result', 'mid-shape');

      const midBlur = document.createElementNS(svgNamespace, 'feGaussianBlur');
      midBlur.setAttribute('in', 'mid-shape');
      midBlur.setAttribute('stdDeviation', '3');
      midBlur.setAttribute('result', 'mid-blur');

      const midColor = document.createElementNS(svgNamespace, 'feFlood');
      midColor.setAttribute('flood-color', mapCoastShadow);
      midColor.setAttribute('flood-opacity', '0.16');
      midColor.setAttribute('result', 'mid-color');

      const midShade = document.createElementNS(svgNamespace, 'feComposite');
      midShade.setAttribute('in', 'mid-color');
      midShade.setAttribute('in2', 'mid-blur');
      midShade.setAttribute('operator', 'in');
      midShade.setAttribute('result', 'mid-shade');

      const merge = document.createElementNS(svgNamespace, 'feMerge');
      for (const result of ['outer-shade', 'mid-shade', 'SourceGraphic']) {
        const node = document.createElementNS(svgNamespace, 'feMergeNode');
        node.setAttribute('in', result);
        merge.append(node);
      }

      filter.append(
        outerDilate,
        outerBlur,
        outerColor,
        outerShade,
        midDilate,
        midBlur,
        midColor,
        midShade,
        merge
      );
      defs.append(filter);
      coastlineSvg.prepend(defs);
    }
    const countryCoastline = getCountryCoastline(worldCountries);
    const countryColors = colorCountries(worldCountries);
    const contourRenderer = L.svg({ pane: 'map-ocean-contours', padding: 0.3 }).addTo(map);
    const landShadeRenderer = L.canvas({ pane: 'map-land-shading' }).addTo(map);
    const contourGeometry: Feature<MultiLineString> = {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'MultiLineString',
        coordinates: countryCoastline.features.map((feature) => feature.geometry.coordinates),
      },
    };
    const contourLayer = L.geoJSON(contourGeometry, {
      style: { renderer: contourRenderer, stroke: false, fill: false },
      interactive: false,
    }).addTo(map);
    const contourPath = contourLayer.getLayers()[0];
    if (!(contourPath instanceof L.Path)) throw new Error('Unable to render ocean contours.');
    const contourElement = contourPath.getElement();
    const contourGroup = contourElement?.parentElement;
    if (!contourElement || !contourGroup) throw new Error('Unable to render ocean contour paths.');
    const contourId = `ocean-contour-${L.stamp(map)}`;
    contourElement.id = contourId;
    contourElement.removeAttribute('stroke');
    // Leaflet updates this one path on movement; each visible stroke reuses its geometry.
    const contourDefs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    contourGroup.append(contourDefs);
    contourDefs.append(contourElement);
    for (const width of coastlineContours) {
      for (const [color, weight, opacity] of [
        [mapOceanDeep, width + 1.5, 0.75],
        [mapColors.ocean, width, 1],
      ] satisfies [string, number, number][]) {
        const stroke = document.createElementNS('http://www.w3.org/2000/svg', 'use');
        stroke.setAttribute('href', `#${contourId}`);
        stroke.setAttribute('fill', 'none');
        stroke.setAttribute('stroke', color);
        stroke.setAttribute('stroke-width', String(weight));
        stroke.setAttribute('stroke-opacity', String(opacity));
        stroke.setAttribute('stroke-linecap', 'round');
        stroke.setAttribute('stroke-linejoin', 'round');
        stroke.setAttribute('pointer-events', 'none');
        contourGroup.append(stroke);
      }
    }

    type WaterProperties = { min_zoom: number };

    L.geoJSON(worldCountries, {
      style: {
        renderer: countryRenderer,
        stroke: false,
        fillColor: mapColors.land,
        fillOpacity: 1,
      },
      interactive: false,
    }).addTo(map);
    L.geoJSON(worldCountries, {
      style: () => {
        return {
          renderer: countryRenderer,
          stroke: false,
          fillColor: 'url(#country-parchment-grain)',
          fillOpacity: 1,
        };
      },
    }).addTo(map);
    const coloredCountries = L.geoJSON(worldCountries, {
      style: (feature) => {
        const colorIndex = feature ? (countryColors.get(feature) ?? 0) : 0;
        const color = nationPalette[colorIndex] ?? nationPalette[0];

        return {
          renderer: countryRenderer,
          color,
          fillColor: color,
          fillOpacity: 0.68,
          weight: 0,
        };
      },
      interactive: false,
    });
    const lakeStyle: StyleFunction<WaterProperties> = (feature) => {
      const visible = map.getZoom() >= (feature?.properties.min_zoom ?? 0);

      return {
        renderer: waterRenderer,
        color: mapCoastShadow,
        fillColor: mapColors.ocean,
        fillOpacity: visible ? 0.84 : 0,
        opacity: visible ? 1 : 0,
        weight: 0.45,
      };
    };
    const riverStyle: StyleFunction<WaterProperties> = (feature) => {
      return {
        renderer: waterRenderer,
        ...getRiverStyle(map.getZoom(), feature?.properties.min_zoom ?? 0),
      };
    };
    const lakes = L.geoJSON(worldLakes, { style: lakeStyle }).addTo(map);
    const rivers = L.geoJSON(worldRivers, { style: riverStyle }).addTo(map);
    const landmarkMarkers = L.layerGroup().addTo(map);
    const capitalMarkers = L.layerGroup().addTo(map);
    const names = L.layerGroup().addTo(map);
    const namesPane = map.createPane('map-names');
    namesPane.style.zIndex = '645';
    namesPane.style.pointerEvents = 'none';
    const countryLabels = worldCountries.features
      .map(prepareCountryLabel)
      .filter((label) => label !== undefined)
      .sort((a, b) => b.label.area - a.label.area);
    const labelMeasureContext = document.createElement('canvas').getContext('2d');
    if (!labelMeasureContext) throw new Error('Unable to measure map labels.');

    const updateNames = () => {
      names.clearLayers();
      if (!map.hasLayer(names)) return;
      const font = getComputedStyle(mapContainer).getPropertyValue('--map-label-font');
      const size = map.getSize();
      const viewBounds = map.getBounds();
      const bounds = {
        west: viewBounds.getWest(),
        east: viewBounds.getEast(),
        south: viewBounds.getSouth(),
        north: viewBounds.getNorth(),
      };
      const occupied: { left: number; right: number; top: number; bottom: number }[] = [];
      const lastRiverPositions = new Map<string, L.Point[]>();
      const addLabel = (label: MapLabel, kind: 'country' | 'river') => {
        const point = map.latLngToContainerPoint([label.lat, label.lng]);
        labelMeasureContext.font = `${kind === 'river' ? 'italic 11px' : '12px'} ${font}`;
        const width = Math.max(30, labelMeasureContext.measureText(label.name).width + 6);
        const box = { left: point.x - width / 2, right: point.x + width / 2, top: point.y - 9, bottom: point.y + 9 };
        if (box.right < 0 || box.left > size.x || box.bottom < 0 || box.top > size.y) return;
        if (occupied.some((other) => box.left < other.right && box.right > other.left &&
          box.top < other.bottom && box.bottom > other.top)) return;
        if (kind === 'river') {
          const previous = lastRiverPositions.get(label.name) ?? [];
          if (previous.some((position) => point.distanceTo(position) < 180)) return;
          previous.push(point);
          lastRiverPositions.set(label.name, previous);
        }
        occupied.push(box);
        const text = document.createElement('span');
        text.textContent = label.name;
        L.marker([label.lat, label.lng], {
          pane: 'map-names',
          interactive: false,
          keyboard: false,
          icon: L.divIcon({ className: `map-name map-name--${kind}`, html: text, iconSize: [0, 0] }),
        }).addTo(names);
      };
      for (const country of countryLabels) {
        const label = countryLabelInBounds(country, bounds);
        if (label) addLabel(label, 'country');
      }
      if (showDetailNames(map.getZoom()) && map.hasLayer(rivers)) {
        for (const label of riverLabels) addLabel(label, 'river');
      }
    };

    const landmarkIcons = {
      mountain: L.divIcon({
        className: 'landmark-marker landmark-marker--mountain',
        html: `<span class="landmark-marker__image" style="--landmark-image:url('${landmarkAssets.mountain.url}');--landmark-color:${landmarkAssets.mountain.color}"></span>`,
        iconSize: [landmarkAssets.mountain.size, landmarkAssets.mountain.size],
        iconAnchor: [landmarkAssets.mountain.size / 2, landmarkAssets.mountain.size / 2],
      }),
      forest: L.divIcon({
        className: 'landmark-marker landmark-marker--forest',
        html: `<span class="landmark-marker__image" style="--landmark-image:url('${landmarkAssets.forest.url}');--landmark-color:${landmarkAssets.forest.color}"></span>`,
        iconSize: [landmarkAssets.forest.size, landmarkAssets.forest.size],
        iconAnchor: [landmarkAssets.forest.size / 2, landmarkAssets.forest.size / 2],
      }),
    };

    const capitalIcon = L.divIcon({
      className: 'capital-marker',
      html: `${matitaSvg(Circle, mapInk, 18)}<span></span>`,
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    });
    const updateCapitals = () => {
      capitalMarkers.clearLayers();
      const visible = visibleLandmarks(
        capitals,
        (capital) => map.latLngToContainerPoint([capital.lat, capital.lng]),
        map.getSize(),
        map.getZoom(),
        map.getMinZoom()
      );
      for (const capital of visible) {
        L.marker([capital.lat, capital.lng], { icon: capitalIcon, title: capital.name, riseOnHover: true })
          .bindTooltip(capital.name, {
            direction: 'top',
            offset: [0, -10],
            permanent: map.hasLayer(names) && showDetailNames(map.getZoom()),
            className: map.hasLayer(names) && showDetailNames(map.getZoom()) ? 'map-name-tooltip' : '',
          })
          .addTo(capitalMarkers);
      }
    };
    const updateLandmarks = () => {
      landmarkMarkers.clearLayers();
      const visible = visibleLandmarks(
        landmarks,
        (landmark) => map.latLngToContainerPoint([landmark.lat, landmark.lng]),
        map.getSize(),
        map.getZoom(),
        map.getMinZoom()
      );
      for (const landmark of visible) {
        const marker = L.marker([landmark.lat, landmark.lng], {
          icon: landmarkIcons[landmark.kind],
          title: landmark.kind === 'forest' ? 'Forest' : landmark.name,
          riseOnHover: true,
          zIndexOffset: 1000,
        });
        if (landmark.kind === 'mountain') {
          marker.bindTooltip(landmark.name, {
            direction: 'top',
            offset: [0, -20],
            permanent: map.hasLayer(names) && showDetailNames(map.getZoom()),
            className: map.hasLayer(names) && showDetailNames(map.getZoom()) ? 'map-name-tooltip' : '',
          });
        }
        marker.addTo(landmarkMarkers);
      }
    };
    updateLandmarks();
    map.on('moveend', updateLandmarks);
    updateCapitals();
    map.on('moveend', updateCapitals);
    updateNames();
    map.on('moveend', updateNames);
    document.fonts.addEventListener('loadingdone', updateNames);
    const onNameOverlayChange = (event: L.LayersControlEvent) => {
      if (event.layer === names || event.layer === rivers) updateNames();
      if (event.layer === names) {
        updateLandmarks();
        updateCapitals();
      }
    };
    map.on('overlayadd', onNameOverlayChange);
    map.on('overlayremove', onNameOverlayChange);

    for (const [weight, opacity] of landBorderShading) {
      L.geoJSON(worldCountries, {
        style: { renderer: landShadeRenderer, fill: false, color: mapCoastShadow, weight, opacity },
        interactive: false,
      }).addTo(map);
    }
    L.geoJSON(countryCoastline, {
      style: {
        renderer: coastlineShadowRenderer,
        fill: false,
        color: mapInk,
        opacity: 0.9,
        weight: 3.2,
      },
      interactive: false,
    }).addTo(map);
    L.geoJSON(countryCoastline, {
      style: {
        renderer: coastlineRenderer,
        fill: false,
        color: mapInk,
        opacity: 0.9,
        weight: 3.2,
      },
      interactive: false,
    }).addTo(map);
    L.geoJSON(worldCountries, {
      style: {
        renderer: borderRenderer,
        fill: false,
        color: mapInk,
        opacity: 0.82,
        weight: 2.4,
        dashArray: '8 6',
      },
      interactive: false,
    }).addTo(map);
    let disposed = false;
    const overlayStatus = L.DomUtil.create('output', 'map-overlay-status', mapContainer);
    overlayStatus.setAttribute('role', 'status');
    const createOverlay = (
      label: string,
      load: () => Promise<{ image: HTMLImageElement; create: (map: L.Map, image: HTMLImageElement) => L.ImageOverlay }>
    ) => {
      const group = L.layerGroup();
      let pending = false;
      group.on('add', () => {
        if (pending || group.getLayers().length) return;
        pending = true;
        void load().then(({ image, create }) => {
          if (!disposed) group.addLayer(create(map, image));
        }).catch((error: unknown) => {
          if (disposed) return;
          map.removeLayer(group);
          overlayStatus.textContent = `Could not load ${label}. Toggle the filter to retry.`;
          console.error(`Unable to load ${label}:`, error);
        }).finally(() => { pending = false; });
      });
      return group;
    };
    const temperature = createOverlay('temperature', async () => {
      const renderer = await import('./temperature-heatmap');
      return { image: await renderer.loadTemperatureImage(), create: renderer.createTemperatureMapLayer };
    });
    const challenge = addLocationChallenge(map, {
      coloredCountries,
      rivers,
      landmarkMarkers,
      capitalMarkers,
      names,
      temperature,
    }, countryColors, countryCoastline, landmarkAssets, mapColors, { timed: !tutorialMode, ...(daily ? { daily } : {}) });
    challengeRef.current = challenge;
    setChallengeLogo(challenge.logoElement);
    const filterControl = createMapFilters(map, {
      colors: coloredCountries, rivers, landmarks: landmarkMarkers, capitals: capitalMarkers, names, temperature,
    }, challenge.isFilterPurchased).addTo(map);
    const creditsControl = new L.Control({ position: 'bottomleft' });
    creditsControl.onAdd = () => {
      const credits = L.DomUtil.create('details', 'map-credits');
      credits.innerHTML = `<summary aria-label="Map data credits">${matitaSvg(Info, 'currentColor')}</summary><div>Data: <a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener noreferrer">Natural Earth</a> (public domain); modified representative points from <a href="https://ecoregions.appspot.com/" target="_blank" rel="noopener noreferrer">RESOLVE Ecoregions 2017, Dinerstein et al.</a>; modified 2020 <a href="https://data.jrc.ec.europa.eu/dataset/2ff68a52-5b5b-4a22-8f40-c41da8332cfe" target="_blank" rel="noopener noreferrer">GHS-POP, European Commission JRC</a> and <a href="https://doi.org/10.1080/17538947.2024.2390454" target="_blank" rel="noopener noreferrer">Pesaresi et al. (2024)</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>); modified <a href="https://www.chelsa-climate.org/datasets/chelsa_bioclim" target="_blank" rel="noopener noreferrer">CHELSA BIO01 v2.1, 1981–2010</a> (<a href="https://creativecommons.org/publicdomain/zero/1.0/" target="_blank" rel="noopener noreferrer">CC0 1.0</a>).</div>`;
      L.DomEvent.disableClickPropagation(credits);
      L.DomEvent.disableScrollPropagation(credits);
      return credits;
    };
    creditsControl.addTo(map);

    const updateFeatureStyles = () => {
      lakes.setStyle(lakeStyle);
      rivers.setStyle(riverStyle);
    };
    map.on('zoomend', updateFeatureStyles);
    void challenge.prepare().then(() => {
      if (!disposed) setProgress(100);
    }).catch((error: unknown) => {
      if (disposed) return;
      overlayStatus.textContent = 'Could not create a snippet. Try again.';
      console.error('Unable to prepare location challenge:', error);
      setProgress(100);
    });
    return () => {
      disposed = true;
      overlayStatus.remove();
      map.off('zoomend', updateFeatureStyles);
      map.off('moveend', updateLandmarks);
      map.off('moveend', updateCapitals);
      map.off('moveend', updateNames);
      document.fonts.removeEventListener('loadingdone', updateNames);
      map.off('overlayadd', onNameOverlayChange);
      map.off('overlayremove', onNameOverlayChange);
      setChallengeLogo(null);
      filterControl.remove();
      creditsControl.remove();
      challengeRef.current = null;
      challenge.remove();
      map.remove();
    };
  }, [assetsLoaded, tutorialMode, daily]);

  const scratchDialog = challengeLogo?.closest('dialog');
  return (
    <PlopProvider surface="kraft" theme="light" paint={false} haptics={false} toaster={false}>
      <main className="fixed inset-0 h-screen w-screen">
        <div className="game-brand">
          <ScratchMapsLogo />
          <Tag tone="mint" tilt={1}>Find the X</Tag>
        </div>
        <div
          ref={mapElement}
          className="world-map"
          aria-label="Interactive world map. Click to place a location guess, or zoom and drag to explore."
        />
        {challengeLogo && createPortal(<ScratchMapsLogo />, challengeLogo)}
        {scratchDialog && createPortal(<SoundToggle />, scratchDialog)}
        {loadingDone && !tutorialDismissed && <Tutorial onFinish={() => setTutorialDismissed(true)} />}
        {!loadingDone && (
          <div className="loading-screen" ref={loadingElement}>
            <ScratchMapsLogo />
            <Progress className="loading-progress" label="Generating map" value={shownProgress} valueText={`${Math.round(renderedProgress)}%`} tone="tomato" solid />
          </div>
        )}
      </main>
    </PlopProvider>
  );
};

let dailyStart: ReturnType<typeof trpc.daily.start.mutate> | undefined;
const DailyApp = () => {
  const seed = context.postData?.seed;
  const [error, setError] = useState(typeof seed === 'string' ? '' : 'This daily game is not available.');
  const [options, setOptions] = useState<DailyOptions | null>(null);
  const [showResults, setShowResults] = useState(false);

  useEffect(() => {
    if (typeof seed !== 'string') return;
    let active = true;
    dailyStart ??= trpc.daily.start.mutate();
    const request = dailyStart;
    void request.then((value) => {
      if (active) setOptions({ ...value, seed, onError: setError, onResults: () => setShowResults(true) });
    }).catch((failure: unknown) => {
      if (active) {
        console.error('Unable to start daily game:', failure);
        setError('Could not start this daily game. Return to the post to try again.');
      }
    }).finally(() => {
      if (dailyStart === request) dailyStart = undefined;
    });
    return () => { active = false; };
  }, [seed]);

  return (
    <>
      {showResults ? <DailyResults /> : options && <App daily={options} />}
      {(!options || error) && <div className="loading-screen" role="status">{error || 'Preparing daily game...'}</div>}
    </>
  );
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SoundToggle />
    {document.documentElement.dataset.gameMode === 'daily-results' ? <DailyResults /> :
      document.documentElement.dataset.gameMode === 'daily' ? <DailyApp /> : <App />}
  </StrictMode>
);
