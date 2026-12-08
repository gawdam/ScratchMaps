import L from 'leaflet';
import { Check, Circle, Droplet, Eye, Fish, Flag, Info, Lightbulb, MapPin, Mountain, RefreshCw, Thermometer, Tree, Users, Waves, X } from '@matita/icons';
import type { Feature, FeatureCollection, LineString } from 'geojson';
import { createDailyRandom, createLocationPicker } from './challenge-location';
import { filterCosts } from './map-filters';
import { remainingCoverFraction, scoreGuess, scratchMultiplier } from './challenge-score';
import { matitaSvg } from './icon-svg';
import { foilBase, foilStripe, mapInk, markerColor, type MapColors } from './map-style';
import { ScratchAudioEngine } from './scratch-sound';
import { playLineDraw, playStamp } from './ui-sound';
import { showScorePopup } from './score-popup';
import { showShareScore } from './share-score';
import { createLandSurveyor, createSnippetRenderer, getSnippetBounds, getSnippetCapitalPositions, snippetHeight, snippetWidth, type GuessSurveyResult, type LandmarkAssets, type SnippetClues } from './snippet-renderer';
import type { PopulationBracket } from './population-count';
import { worldCountries } from './world-countries';
import { trpc } from './trpc';
import type { DailyProgress } from '../shared/daily-game';
import { exitExpandedMode } from '@devvit/web/client';
import { dailyJourneyProgress, dailyJourneyReveal, finishDailyJourney, restoreDailyJourneyProgress } from './daily-journey';

type ChallengeLayers = {
  coloredCountries: L.Layer;
  rivers: L.Layer;
  landmarkMarkers: L.Layer;
  capitalMarkers: L.Layer;
  names?: L.Layer;
  temperature: L.Layer;
};
type HintKind = 'colors' | 'temperature';
type OverlayHintKind = Exclude<HintKind, 'colors'>;
type OverlayState = { canvas: HTMLCanvasElement; pending: boolean };
type OverlayRenderer = {
  load: () => Promise<HTMLImageElement>;
  draw: (image: HTMLImageElement, canvas: HTMLCanvasElement, center: L.LatLng) => void;
};
export type DailyOptions = { seed: string; session: string; progress: DailyProgress | null; onError: (message: string) => void; onResults: () => void };
const hintKinds: HintKind[] = ['temperature', 'colors'];
const overlayKinds: OverlayHintKind[] = ['temperature'];
const hintCosts: Record<HintKind, number> = filterCosts;
const roundDurationMs = 120_000;
const populationLabels: Record<PopulationBracket, string> = { HIGH: 'HI', MEDIUM: 'MED', LOW: 'LO', 'ALMOST NONE': '-' };
const formatTemperature = (value: number | undefined): string => value === undefined ? 'N/A' : `${Math.round(value)}°C`;
const overlayLoaders: Record<OverlayHintKind, () => Promise<OverlayRenderer>> = {
  temperature: async () => {
    const renderer = await import('./temperature-heatmap');
    return { load: renderer.loadTemperatureImage, draw: renderer.drawTemperatureSnippet };
  },
};

export const createGuessFootprint = (bounds: L.LatLngBounds): L.SVGOverlay => {
  const namespace = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(namespace, 'svg');
  svg.setAttribute('viewBox', `0 0 ${snippetWidth} ${snippetHeight}`);
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.overflow = 'visible';
  const rect = document.createElementNS(namespace, 'rect');
  rect.setAttribute('width', String(snippetWidth));
  rect.setAttribute('height', String(snippetHeight));
  rect.setAttribute('rx', '18');
  rect.setAttribute('fill', '#000');
  rect.setAttribute('fill-opacity', '0.1');
  rect.setAttribute('stroke', markerColor);
  rect.setAttribute('stroke-width', '2');
  rect.setAttribute('stroke-dasharray', '2 4');
  rect.setAttribute('vector-effect', 'non-scaling-stroke');
  svg.append(rect);
  return L.svgOverlay(svg, bounds, { pane: 'challenge-guess', interactive: false });
};

export const addLocationChallenge = (
  map: L.Map,
  layers: ChallengeLayers,
  countryColors: Map<Feature, number>,
  coastline: FeatureCollection<LineString>,
  assets: LandmarkAssets,
  mapColors: MapColors,
  { timed, daily }: { timed: boolean; daily?: DailyOptions } = { timed: true }
) => {
  if (daily) restoreDailyJourneyProgress(Boolean(daily.progress?.guess));
  const pickLocation = createLocationPicker(worldCountries, daily ? createDailyRandom(daily.seed) : Math.random);
  const renderSnippets = createSnippetRenderer(countryColors, coastline, assets, daily ? 2 : map.getMinZoom(), mapColors);
  const surveyLocation = createLandSurveyor(map.getMinZoom());
  const enabled = L.layerGroup();
  const control = new L.Control({ position: 'bottomright' });
  let target: L.LatLng | undefined;
  let guess: L.LatLng | undefined;
  let submitted = false;
  let destroyed = false;
  let generation = 0;
  let renderController: AbortController | undefined;
  let background = '';
  let colorImage = '';
  let foregrounds: string[] = [];
  let snippetClues: SnippetClues | undefined;
  let snippetPopulation: PopulationBracket | undefined;
  let snippetTemperature: number | undefined;
  let guessSurvey: (GuessSurveyResult & { population?: PopulationBracket; temperature?: number | null; element: HTMLElement }) | undefined;
  let guessGeneration = 0;
  const activeHints = new Set<HintKind>();
  const answerLayers = L.layerGroup().addTo(map);

  const container = L.DomUtil.create('section', 'location-challenge');
  container.setAttribute('aria-label', 'Location challenge');
  container.innerHTML = `
    <div class="challenge-preview">
      <button class="challenge-preview-button" type="button" aria-label="Open map snippet to scratch; use arrow keys to move it" title="Drag to move; tap to scratch">
        <span class="challenge-preview-frame"><img class="challenge-preview-image" alt="" draggable="false" /><canvas class="challenge-temperature-overlay" width="560" height="392" aria-hidden="true" hidden></canvas><img class="challenge-preview-colors" alt="" draggable="false" hidden /><img class="challenge-preview-foreground" alt="" draggable="false" /><span class="challenge-capitals" aria-hidden="true"></span><span class="challenge-preview-target" aria-hidden="true">${matitaSvg(X, markerColor, 28)}</span><canvas class="challenge-scratch-cover" width="560" height="392" aria-hidden="true"></canvas><span class="challenge-brush-cursor" aria-hidden="true" hidden></span></span>
      </button>
      <button class="challenge-preview-resize" type="button" aria-label="Resize snippet with arrow keys or drag; tap to scratch" title="Drag to resize; tap to scratch"></button>
    </div>
    <dialog class="challenge-dialog" aria-label="Map snippet">
      <button class="challenge-close" type="button" aria-label="Close" title="Close">${matitaSvg(X, 'currentColor')}</button>
      <div class="challenge-dialog-body">
      <div class="challenge-brand" aria-hidden="true"></div>
      <h2 class="challenge-progress-title">Scratch to reveal!</h2>
      <div class="challenge-progress" role="progressbar" aria-label="Scratch cover remaining" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100" aria-valuetext="100% cover remaining; 2.00x multiplier">
        <span class="challenge-progress-fill"></span><span class="challenge-multiplier">2.00x</span>
      </div>
      <div class="challenge-scratch-layout">
        <div class="challenge-scratch-controls">
      <div class="challenge-dialog-clues" role="group" aria-label="Hints" hidden>
        <span class="challenge-survey-badge" aria-hidden="true">${matitaSvg(Lightbulb, 'currentColor')}</span>
        <div class="challenge-survey-body">
        <div class="challenge-survey-rows">
        <div class="challenge-survey-values">
        <span class="challenge-clue challenge-ocean-clue" role="img" title="Ocean cover: share of the snippet that is water"><span aria-hidden="true">${matitaSvg(Waves, 'currentColor')}</span><span class="challenge-ocean"></span></span>
        <span class="challenge-clue challenge-countries-clue" role="img" title="Number of countries in the snippet"><span aria-hidden="true">${matitaSvg(Flag, 'currentColor')}</span><span class="challenge-countries"></span></span>
        <span class="challenge-clue challenge-population-clue" role="img" title="Population density: HI = high, MED = medium, LO = low, - = almost none" aria-label="Population density: loading"><span aria-hidden="true">${matitaSvg(Users, 'currentColor')}</span><span class="challenge-population">…</span></span>
        <span class="challenge-clue challenge-temperature-clue" role="img" title="Average land temperature in °C" aria-label="Average temperature: loading"><span aria-hidden="true">${matitaSvg(Thermometer, 'currentColor')}</span><span class="challenge-average-temperature">…</span></span>
        </div>
        <div class="challenge-survey-features">
          <span class="challenge-clue challenge-lakes-clue" aria-label="Lakes" title="Number of lakes"><span aria-hidden="true">${matitaSvg(Fish, 'currentColor')}</span><span class="challenge-lakes"></span></span>
          <span class="challenge-clue challenge-rivers-clue" aria-label="Rivers" title="Number of rivers"><span aria-hidden="true">${matitaSvg(Droplet, 'currentColor')}</span><span class="challenge-rivers"></span></span>
          <span class="challenge-clue challenge-mountains-clue" aria-label="Mountains" title="Number of mountains"><span aria-hidden="true">${matitaSvg(Mountain, 'currentColor')}</span><span class="challenge-mountains"></span></span>
          <span class="challenge-clue challenge-forests-clue" aria-label="Forests" title="Number of forests"><span aria-hidden="true">${matitaSvg(Tree, 'currentColor')}</span><span class="challenge-forests"></span></span>
        </div>
        </div>
        <details class="challenge-survey-info" name="challenge-information">
          <summary aria-label="Hints information">${matitaSvg(Info, 'currentColor')}</summary>
          <div class="challenge-survey-explanation">
            <p>The snippet shown below has the following description:</p>
            <p><span class="challenge-survey-water-icon" aria-hidden="true">${matitaSvg(Waves, 'currentColor')}</span> Ocean cover: <span class="challenge-survey-ocean"></span></p>
            <p><span class="challenge-survey-flag-icon" aria-hidden="true">${matitaSvg(Flag, 'currentColor')}</span> # countries: <span class="challenge-survey-countries"></span></p>
            <p><span class="challenge-survey-population-icon" aria-hidden="true">${matitaSvg(Users, 'currentColor')}</span> Population density (2020): <span class="challenge-survey-population">Loading</span></p>
            <p><span class="challenge-survey-temperature-icon" aria-hidden="true">${matitaSvg(Thermometer, 'currentColor')}</span> Mean land temperature (1981–2010): <span class="challenge-survey-temperature">Loading</span></p>
            <p><span class="challenge-survey-lakes-icon" aria-hidden="true">${matitaSvg(Fish, 'currentColor')}</span> # lakes: <span class="challenge-survey-lakes"></span></p>
            <p><span class="challenge-survey-rivers-icon" aria-hidden="true">${matitaSvg(Droplet, 'currentColor')}</span> # rivers: <span class="challenge-survey-rivers"></span></p>
            <p><span class="challenge-survey-mountains-icon" aria-hidden="true">${matitaSvg(Mountain, 'currentColor')}</span> # mountains: <span class="challenge-survey-mountains"></span></p>
            <p><span class="challenge-survey-forests-icon" aria-hidden="true">${matitaSvg(Tree, 'currentColor')}</span> # forests: <span class="challenge-survey-forests"></span></p>
          </div>
        </details>
        </div>
      </div>
          <div class="challenge-large-frame"></div>
          <fieldset class="challenge-eraser" aria-label="Eraser size">
            <label><input type="radio" name="eraser-size" value="18" aria-label="Small" /><span class="challenge-eraser-circle"><span class="challenge-eraser-dot challenge-eraser-small"></span></span></label>
            <label><input type="radio" name="eraser-size" value="36" aria-label="Medium" checked /><span class="challenge-eraser-circle"><span class="challenge-eraser-dot challenge-eraser-medium"></span></span></label>
            <label><input type="radio" name="eraser-size" value="64" aria-label="Large" /><span class="challenge-eraser-circle"><span class="challenge-eraser-dot challenge-eraser-large"></span></span></label>
            <label><input type="radio" name="eraser-size" value="96" aria-label="Extra large" /><span class="challenge-eraser-circle"><span class="challenge-eraser-dot challenge-eraser-extra-large"></span></span></label>
          </fieldset>
        </div>
      </div>
      <output class="challenge-hint-status" role="status" aria-live="polite"></output>
      <div class="challenge-actions">
        <button class="challenge-reveal-dialog" type="button" aria-label="Reveal map" title="Reveal the whole map">${matitaSvg(Eye, 'currentColor')}<span>Reveal</span></button>
        <button class="challenge-new" type="button" aria-label="New snippet" title="Start a new snippet">${matitaSvg(RefreshCw, 'currentColor')}<span>New Snippet</span></button>
      </div>
      </div>
    </dialog>
  `;
  const getElement = <T extends Element>(selector: string, type: { new(): T }): T => {
    const element = container.querySelector(selector);
    if (!(element instanceof type)) throw new Error(`Missing challenge element: ${selector}`);
    return element;
  };
  const previewButton = getElement('.challenge-preview-button', HTMLButtonElement);
  const preview = getElement('.challenge-preview', HTMLDivElement);
  const resizeHandle = getElement('.challenge-preview-resize', HTMLButtonElement);
  const previewFrame = getElement('.challenge-preview-frame', HTMLSpanElement);
  previewFrame.addEventListener('dragstart', (event) => event.preventDefault());
  const progress = getElement('.challenge-progress', HTMLDivElement);
  const progressFill = getElement('.challenge-progress-fill', HTMLSpanElement);
  const multiplierLabel = getElement('.challenge-multiplier', HTMLSpanElement);
  const previewImage = getElement('.challenge-preview-image', HTMLImageElement);
  const colorsImage = getElement('.challenge-preview-colors', HTMLImageElement);
  const foregroundImage = getElement('.challenge-preview-foreground', HTMLImageElement);
  const snippetCapitals = getElement('.challenge-capitals', HTMLSpanElement);
  const dialogClues = getElement('.challenge-dialog-clues', HTMLDivElement);
  const scratchControls = getElement('.challenge-scratch-controls', HTMLDivElement);
  preview.prepend(dialogClues);
  const oceanClueLabel = getElement('.challenge-ocean-clue', HTMLSpanElement);
  const countriesClueLabel = getElement('.challenge-countries-clue', HTMLSpanElement);
  const populationClueLabel = getElement('.challenge-population-clue', HTMLSpanElement);
  const oceanClue = getElement('.challenge-ocean', HTMLSpanElement);
  const countriesClue = getElement('.challenge-countries', HTMLSpanElement);
  const populationClue = getElement('.challenge-population', HTMLSpanElement);
  const surveyOcean = getElement('.challenge-survey-ocean', HTMLSpanElement);
  const surveyCountries = getElement('.challenge-survey-countries', HTMLSpanElement);
  const surveyPopulation = getElement('.challenge-survey-population', HTMLSpanElement);
  const temperatureClueLabel = getElement('.challenge-temperature-clue', HTMLSpanElement);
  const temperatureClue = getElement('.challenge-average-temperature', HTMLSpanElement);
  const surveyTemperature = getElement('.challenge-survey-temperature', HTMLSpanElement);
  const lakesClue = getElement('.challenge-lakes', HTMLSpanElement);
  const riversClue = getElement('.challenge-rivers', HTMLSpanElement);
  const mountainsClue = getElement('.challenge-mountains', HTMLSpanElement);
  const forestsClue = getElement('.challenge-forests', HTMLSpanElement);
  const surveyFeatureValues = [
    { clue: lakesClue, survey: getElement('.challenge-survey-lakes', HTMLSpanElement) },
    { clue: riversClue, survey: getElement('.challenge-survey-rivers', HTMLSpanElement) },
    { clue: mountainsClue, survey: getElement('.challenge-survey-mountains', HTMLSpanElement) },
    { clue: forestsClue, survey: getElement('.challenge-survey-forests', HTMLSpanElement) },
  ];
  const scratchCover = getElement('.challenge-scratch-cover', HTMLCanvasElement);
  const overlays: Record<OverlayHintKind, OverlayState> = {
    temperature: { canvas: getElement('.challenge-temperature-overlay', HTMLCanvasElement), pending: false },
  };
  const hintStatus = getElement('.challenge-hint-status', HTMLOutputElement);
  const brushCursor = getElement('.challenge-brush-cursor', HTMLSpanElement);
  const eraserControl = getElement('.challenge-eraser', HTMLFieldSetElement);
  const scratchContext = scratchCover.getContext('2d', { willReadFrequently: true });
  if (!scratchContext) throw new Error('Canvas rendering is unavailable for the scratch cover.');
  const scratchSound = new ScratchAudioEngine();
  let lastScratchTime = 0;
  // Samples the brush footprint; foil counts as fresh while it is still mostly opaque.
  const isFreshFoil = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const radius = eraserSize / 2;
    const samples = [to, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }];
    let opaque = 0;
    let total = 0;
    for (const { x, y } of samples) {
      for (const [dx, dy] of [[0, 0], [radius / 2, 0], [-radius / 2, 0], [0, radius / 2], [0, -radius / 2]]) {
        const sx = Math.round(x + (dx ?? 0));
        const sy = Math.round(y + (dy ?? 0));
        total += 1;
        if (sx < 0 || sy < 0 || sx >= scratchCover.width || sy >= scratchCover.height) continue;
        if ((scratchContext.getImageData(sx, sy, 1, 1).data[3] ?? 0) > 128) opaque += 1;
      }
    }
    return opaque / total > 0.2;
  };
  const dialog = getElement('.challenge-dialog', HTMLDialogElement);
  const logoElement = getElement('.challenge-brand', HTMLDivElement);
  const largeFrame = getElement('.challenge-large-frame', HTMLDivElement);
  const newButton = getElement('.challenge-new', HTMLButtonElement);
  if (daily) newButton.hidden = true;
  const closeButton = getElement('.challenge-close', HTMLButtonElement);
  const dialogRevealButton = getElement('.challenge-reveal-dialog', HTMLButtonElement);
  const submitContainer = L.DomUtil.create('div', 'challenge-submit-control', map.getContainer());
  submitContainer.innerHTML = `
    <output class="challenge-result" role="status" aria-live="polite" hidden></output>
    <button class="challenge-submit-button" type="button" hidden>
      ${matitaSvg(Check, 'currentColor')}
      Submit guess
    </button>
  `;
  const submitButton = submitContainer.querySelector<HTMLButtonElement>('.challenge-submit-button');
  let cancelReveal: (() => void) | undefined;
  const result = submitContainer.querySelector<HTMLOutputElement>('.challenge-result');
  if (!submitButton || !result) throw new Error('Missing location challenge controls.');
  const timer = document.createElement('div');
  timer.className = 'challenge-timer';
  timer.setAttribute('role', 'timer');
  timer.setAttribute('aria-label', 'Time remaining');
  timer.hidden = true;
  map.getContainer().append(timer);
  let activated = false;
  let playReady = false;
  let openFirstSnippet = daily?.progress?.dialogOpen ?? true;
  let startedAt: number | undefined;
  let timerInterval: ReturnType<typeof setInterval> | undefined;
  let dailyElapsedMs = daily?.progress?.elapsedMs ?? 0;
  let dailySaveTimer: ReturnType<typeof setInterval> | undefined;
  let dailySaveQueue = Promise.resolve();
  let dailyFailed = false;
  const stopTimer = () => {
    if (timerInterval !== undefined) clearInterval(timerInterval);
    timerInterval = undefined;
  };
  const elapsedSeconds = () => startedAt === undefined
    ? Math.ceil(dailyElapsedMs / 1000)
    : Math.min(roundDurationMs / 1000, Math.max(0, Math.ceil((Date.now() - startedAt) / 1000)));
  L.DomEvent.disableClickPropagation(container);
  L.DomEvent.disableScrollPropagation(container);
  L.DomEvent.disableClickPropagation(submitContainer);

  control.onAdd = () => container;
  control.addTo(map);
  let previewX = 0;
  let previewY = 0;
  const resizeHandleInset = 18;
  const positionPreview = (dx: number, dy: number) => {
    const bounds = map.getContainer().getBoundingClientRect();
    const rect = preview.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0 || rect.width <= 0 || rect.height <= 0) return;
    const left = Math.max(bounds.left + resizeHandleInset - rect.left, Math.min(dx, bounds.right - rect.right));
    const top = Math.max(bounds.top + resizeHandleInset - rect.top, Math.min(dy, bounds.bottom - rect.bottom));
    previewX += left;
    previewY += top;
    preview.style.transform = `translate(${previewX}px, ${previewY}px)`;
  };
  const resizePreview = (change: number) => {
    const bounds = map.getContainer().getBoundingClientRect();
    const rect = preview.getBoundingClientRect();
    const hintsHeight = dialogClues.parentElement === preview ? dialogClues.getBoundingClientRect().height : 0;
    const maximum = Math.min(560, bounds.width - resizeHandleInset,
      (bounds.height - resizeHandleInset - hintsHeight) * snippetWidth / snippetHeight,
      rect.right - bounds.left - resizeHandleInset,
      (rect.bottom - bounds.top - resizeHandleInset - hintsHeight) * snippetWidth / snippetHeight);
    const minimum = Math.min(120, maximum);
    if (maximum <= 0) return;
    const width = Math.max(minimum, Math.min(maximum, rect.width + change));
    preview.style.width = `${width}px`;
    positionPreview(0, 0);
  };
  const installPreviewHandle = (handle: HTMLButtonElement, resize: boolean) => {
    let activePointer: number | undefined;
    let lastX = 0;
    let lastY = 0;
    let moved = false;
    let suppressClick = false;
    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || activePointer !== undefined) return;
      event.stopPropagation();
      activePointer = event.pointerId;
      lastX = event.clientX;
      lastY = event.clientY;
      moved = false;
      suppressClick = false;
      handle.setPointerCapture(event.pointerId);
    });
    handle.addEventListener('pointermove', (event) => {
      if (event.pointerId !== activePointer) return;
      event.stopPropagation();
      const dx = event.clientX - lastX;
      const dy = event.clientY - lastY;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      moved = true;
      if (resize) {
        const vertical = dy * snippetWidth / snippetHeight;
        resizePreview(-1 * (Math.abs(dx) >= Math.abs(vertical) ? dx : vertical));
      }
      else positionPreview(dx, dy);
      lastX = event.clientX;
      lastY = event.clientY;
    });
    const release = (event: PointerEvent) => {
      if (event.pointerId !== activePointer) return;
      suppressClick = event.type === 'pointerup' && moved;
      activePointer = undefined;
    };
    handle.addEventListener('pointerup', release);
    handle.addEventListener('pointercancel', release);
    handle.addEventListener('lostpointercapture', release);
    handle.addEventListener('click', (event) => {
      if (suppressClick && event.detail !== 0) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      suppressClick = false;
    });
    handle.addEventListener('keydown', (event) => {
      const delta = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -12
        : event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 12 : 0;
      if (!delta) return;
      event.preventDefault();
      event.stopPropagation();
      if (resize) resizePreview(-delta);
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') positionPreview(delta, 0);
      else positionPreview(0, delta);
    });
  };
  installPreviewHandle(previewButton, false);
  installPreviewHandle(resizeHandle, true);
  const keepPreviewVisible = () => {
    positionPreview(0, 0);
    resizePreview(0);
  };
  map.on('resize', keepPreviewVisible);
  let remaining = 1;
  let initialCoverFraction = 1;
  let progressFrame: number | undefined;
  const setRemaining = (fraction: number) => {
    remaining = fraction;
    const percent = fraction * 100;
    const multiplier = scratchMultiplier(fraction).toFixed(2);
    progressFill.style.width = `${percent}%`;
    multiplierLabel.textContent = `${multiplier}x`;
    progress.setAttribute('aria-valuenow', percent.toFixed(1));
    progress.setAttribute('aria-valuetext', `${percent.toFixed(1)}% cover remaining; ${multiplier}x multiplier`);
  };
  const updateProgress = () => {
    if (progressFrame !== undefined) cancelAnimationFrame(progressFrame);
    progressFrame = undefined;
    if (scratchCover.hidden) {
      setRemaining(0);
    } else {
      const pixels = scratchContext.getImageData(0, 0, scratchCover.width, scratchCover.height).data;
      setRemaining(remainingCoverFraction(pixels, initialCoverFraction));
    }
  };
  const resetCover = () => {
    scratchSound.stopScratch();
    if (progressFrame !== undefined) cancelAnimationFrame(progressFrame);
    progressFrame = undefined;
    scratchCover.hidden = false;
    scratchContext.globalCompositeOperation = 'source-over';
    scratchContext.fillStyle = foilBase;
    scratchContext.fillRect(0, 0, scratchCover.width, scratchCover.height);
    scratchContext.fillStyle = foilStripe;
    const stripeWidth = 30;
    for (let x = 0; x < scratchCover.width + scratchCover.height; x += stripeWidth * 2) {
      scratchContext.beginPath();
      scratchContext.moveTo(x, 0);
      scratchContext.lineTo(x + stripeWidth, 0);
      scratchContext.lineTo(x + stripeWidth - scratchCover.height, scratchCover.height);
      scratchContext.lineTo(x - scratchCover.height, scratchCover.height);
      scratchContext.closePath();
      scratchContext.fill();
    }
    scratchContext.globalCompositeOperation = 'destination-out';
    scratchContext.beginPath();
    scratchContext.arc(scratchCover.width / 2, scratchCover.height / 2, 32, 0, Math.PI * 2);
    scratchContext.fill();
    scratchContext.globalCompositeOperation = 'source-over';
    scratchContext.setLineDash([6, 5]);
    scratchContext.lineWidth = 2;
    scratchContext.strokeStyle = '#f0d9a0';
    scratchContext.beginPath();
    scratchContext.arc(scratchCover.width / 2, scratchCover.height / 2, 33, 0, Math.PI * 2);
    scratchContext.stroke();
    scratchContext.setLineDash([]);
    initialCoverFraction = remainingCoverFraction(
      scratchContext.getImageData(0, 0, scratchCover.width, scratchCover.height).data
    );
    dialogRevealButton.hidden = false;
    eraserControl.hidden = false;
    brushCursor.hidden = true;
    setRemaining(1);
  };
  const revealMap = () => {
    scratchSound.stopScratch();
    scratchCover.hidden = true;
    brushCursor.hidden = true;
    eraserControl.hidden = true;
    dialogRevealButton.hidden = true;
    updateProgress();
    if (daily && playReady) saveDaily();
  };
  dialogRevealButton.addEventListener('click', () => {
    revealMap();
    if (daily && playReady) dailyJourneyReveal();
  });

  let scratchStart: { x: number; y: number; pointerId: number } | undefined;
  let scratched = false;
  let eraserSize = 36;
  eraserControl.addEventListener('change', (event) => {
    if (event.target instanceof HTMLInputElement && event.target.name === 'eraser-size') {
      eraserSize = Number(event.target.value);
      if (daily && playReady) saveDaily();
    }
  });
  const updateBrushCursor = (event: PointerEvent) => {
    if (event.pointerType === 'touch' || !target || scratchCover.hidden) return;
    const bounds = scratchCover.getBoundingClientRect();
    const diameter = eraserSize * bounds.width / scratchCover.width;
    brushCursor.style.width = `${diameter}px`;
    brushCursor.style.height = `${diameter}px`;
    brushCursor.style.left = `${event.clientX - bounds.left}px`;
    brushCursor.style.top = `${event.clientY - bounds.top}px`;
    brushCursor.hidden = false;
  };
  scratchCover.addEventListener('pointerenter', updateBrushCursor);
  scratchCover.addEventListener('pointerleave', () => { brushCursor.hidden = true; scratchSound.stopScratch(); });
  const scratchPoint = (event: PointerEvent) => {
    const bounds = scratchCover.getBoundingClientRect();
    return {
      x: (event.clientX - bounds.left) * scratchCover.width / bounds.width,
      y: (event.clientY - bounds.top) * scratchCover.height / bounds.height,
    };
  };
  scratchCover.addEventListener('pointerdown', (event) => {
    if (!dialog.open || !target || event.button !== 0) return;
    const point = scratchPoint(event);
    scratchStart = { ...point, pointerId: event.pointerId };
    scratched = false;
    lastScratchTime = event.timeStamp;
    scratchSound.tap();
    scratchCover.setPointerCapture(event.pointerId);
  });
  scratchCover.addEventListener('pointermove', (event) => {
    updateBrushCursor(event);
    if (!scratchStart || scratchStart.pointerId !== event.pointerId) return;
    const point = scratchPoint(event);
    if (!scratched && Math.hypot(point.x - scratchStart.x, point.y - scratchStart.y) < 4) return;
    if (!scratched) scratchCover.dispatchEvent(new Event('challenge:scratch-started', { bubbles: true }));
    scratched = true;
    scratchSound.updateScratch(
      Math.hypot(point.x - scratchStart.x, point.y - scratchStart.y) / Math.max(event.timeStamp - lastScratchTime, 1),
      isFreshFoil(scratchStart, point),
      eraserSize
    );
    lastScratchTime = event.timeStamp;
    scratchContext.globalCompositeOperation = 'destination-out';
    scratchContext.lineWidth = eraserSize;
    scratchContext.lineCap = 'round';
    scratchContext.lineJoin = 'round';
    scratchContext.beginPath();
    scratchContext.moveTo(scratchStart.x, scratchStart.y);
    scratchContext.lineTo(point.x, point.y);
    scratchContext.stroke();
    if (progressFrame === undefined) {
      progressFrame = requestAnimationFrame(updateProgress);
    }
    scratchStart = { ...point, pointerId: event.pointerId };
  });
  scratchCover.addEventListener('pointerup', (event) => {
    if (scratchStart?.pointerId === event.pointerId) {
      if (scratched) updateProgress();
      scratchStart = undefined;
      scratchSound.stopScratch();
      if (scratched) scratchCover.dispatchEvent(new Event('challenge:scratch-complete', { bubbles: true }));
      if (scratched && daily && playReady) dailyJourneyProgress(0.25, 'daily_scratch');
      if (scratched && daily) saveDaily();
    }
  });
  scratchCover.addEventListener('pointercancel', (event) => {
    if (scratchStart?.pointerId !== event.pointerId) return;
    if (scratched) updateProgress();
    if (scratched && daily) saveDaily();
    scratchStart = undefined;
    scratched = false;
    brushCursor.hidden = true;
    scratchSound.stopScratch();
    scratchCover.dispatchEvent(new Event('challenge:scratch-cancelled', { bubbles: true }));
  });
  scratchCover.addEventListener('lostpointercapture', (event) => {
    if (scratchStart?.pointerId !== event.pointerId) return;
    if (scratched) updateProgress();
    scratchStart = undefined;
    scratchSound.stopScratch();
    scratchCover.dispatchEvent(new Event('challenge:scratch-cancelled', { bubbles: true }));
    if (scratched && daily) saveDaily();
  });
  scratchCover.addEventListener('click', (event) => {
    if (scratched) {
      event.preventDefault();
      event.stopPropagation();
      scratched = false;
    }
  });
  const updatePreview = () => {
    snippetCapitals.hidden = !map.hasLayer(layers.capitalMarkers);
    const foreground = foregrounds[Number(map.hasLayer(layers.rivers)) + 2 * Number(map.hasLayer(layers.landmarkMarkers))];
    if (background) previewImage.src = background;
    if (colorImage) colorsImage.src = colorImage;
    colorsImage.hidden = !activeHints.has('colors') || !map.hasLayer(layers.coloredCountries);
    for (const kind of overlayKinds) {
      overlays[kind].canvas.hidden = !activeHints.has(kind) || !map.hasLayer(layers[kind]);
    }
    if (foreground) foregroundImage.src = foreground;
  };
  const updateGuessSurvey = () => {
    if (!guessSurvey || !snippetClues) return;
    const values = [
      { selector: '.challenge-ocean-clue', value: `${Math.round(guessSurvey.oceanPercent)}%`, matches: Math.round(guessSurvey.oceanPercent) === Math.round(snippetClues.oceanPercent) },
      { selector: '.challenge-countries-clue', value: String(guessSurvey.countries), matches: guessSurvey.countries === snippetClues.countries },
      { selector: '.challenge-population-clue', value: guessSurvey.population ? populationLabels[guessSurvey.population] : '…', matches: guessSurvey.population !== undefined && guessSurvey.population === snippetPopulation },
      { selector: '.challenge-temperature-clue', value: guessSurvey.temperature === null ? 'N/A' : guessSurvey.temperature === undefined ? '…' : formatTemperature(guessSurvey.temperature), matches: typeof guessSurvey.temperature === 'number' && snippetTemperature !== undefined && Math.round(guessSurvey.temperature) === Math.round(snippetTemperature) },
      { selector: '.challenge-lakes-clue', value: String(guessSurvey.lakes), matches: guessSurvey.lakes === snippetClues.lakes },
      { selector: '.challenge-rivers-clue', value: String(guessSurvey.rivers), matches: guessSurvey.rivers === snippetClues.rivers },
      { selector: '.challenge-mountains-clue', value: String(guessSurvey.mountains), matches: guessSurvey.mountains === snippetClues.mountains },
      { selector: '.challenge-forests-clue', value: String(guessSurvey.forests), matches: guessSurvey.forests === snippetClues.forests },
    ];
    for (const { selector, value, matches } of values) {
      const clue = guessSurvey.element.querySelector(selector);
      const text = clue?.lastElementChild;
      if (!clue || !text) throw new Error('Missing guess survey clue.');
      text.textContent = value;
      clue.classList.toggle('is-match', matches);
    }
  };
  const hintNames: Record<HintKind, string> = {
    colors: 'Country colors',
    temperature: 'Temperature',
  };
  const layerFor = (kind: HintKind): L.Layer => kind === 'colors' ? layers.coloredCountries : layers[kind];
  const chargeFilter = (kind: HintKind) => {
    activeHints.add(kind);
    hintStatus.textContent = `${hintNames[kind]} filter used: -${hintCosts[kind]}p.`;
    updatePreview();
    if (daily && playReady) saveDaily();
  };
  const purchaseOverlay = async (kind: OverlayHintKind) => {
    const overlay = overlays[kind];
    if (!target || overlay.pending) return;
    const round = generation;
    const currentTarget = target;
    overlay.pending = true;
    hintStatus.textContent = `Loading ${hintNames[kind].toLowerCase()}...`;
    try {
      const renderer = await overlayLoaders[kind]();
      const image = await renderer.load();
      if (destroyed || round !== generation || submitted || target !== currentTarget) return;
      renderer.draw(image, overlay.canvas, currentTarget);
      chargeFilter(kind);
    } catch (error) {
      if (destroyed || round !== generation) return;
      hintStatus.textContent = `Could not load ${hintNames[kind].toLowerCase()}. No points were charged; toggle the filter to retry.`;
      console.error(`Unable to load ${hintNames[kind].toLowerCase()}:`, error);
    } finally {
      if (!destroyed && round === generation) overlay.pending = false;
    }
  };
  // The first time a paid filter is turned on during a round it is charged; later toggles are free.
  const syncFilters = () => {
    if (!target || !snippetClues) return;
    if (!submitted) {
      for (const kind of hintKinds) {
        if (!map.hasLayer(layerFor(kind)) || activeHints.has(kind)) continue;
        if (kind === 'colors') chargeFilter(kind);
        else void purchaseOverlay(kind);
      }
    }
    updatePreview();
  };

  const showPreview = () => {
    preview.prepend(dialogClues);
    previewButton.prepend(previewFrame);
    keepPreviewVisible();
  };
  const openSnippet = () => {
    scratchControls.prepend(dialogClues);
    largeFrame.append(previewFrame);
    dialog.append(timer);
    dialog.showModal();
    if (daily && playReady) saveDaily();
  };

  const beginRound = () => {
    if (timed) {
      const seconds = Math.ceil((roundDurationMs - dailyElapsedMs) / 1000);
      timer.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
      timer.hidden = false;
      if (!daily || !document.hidden) {
        startedAt = Date.now() - dailyElapsedMs;
        timerInterval = setInterval(updateTimer, 250);
        if (daily) dailySaveTimer = setInterval(saveDaily, 1000);
      }
    }
    if (openFirstSnippet) {
      openSnippet();
      openFirstSnippet = false;
    }
  };

  const startRound = async (deferStart = false) => {
    const round = ++generation;
    if (dialog.open) {
      dialog.close();
      showPreview();
      map.getContainer().append(timer);
    }
    stopTimer();
    startedAt = undefined;
    timer.hidden = true;
    cancelReveal?.();
    renderController?.abort();
    const controller = new AbortController();
    renderController = controller;
    target = undefined;
    guess = undefined;
    submitted = false;
    background = '';
    colorImage = '';
    foregrounds = [];
    snippetCapitals.replaceChildren();
    snippetClues = undefined;
    snippetPopulation = undefined;
    snippetTemperature = undefined;
    guessGeneration += 1;
    guessSurvey = undefined;
    for (const kind of overlayKinds) {
      const overlay = overlays[kind];
      overlay.pending = false;
      overlay.canvas.hidden = true;
    }
    activeHints.clear();
    for (const kind of hintKinds) map.removeLayer(layerFor(kind));
    populationClue.textContent = '…';
    surveyPopulation.textContent = 'Loading';
    temperatureClue.textContent = '…';
    surveyTemperature.textContent = 'Loading';
    temperatureClueLabel.setAttribute('aria-label', 'Average temperature: loading');
    populationClueLabel.setAttribute('aria-label', 'Population density: loading');
    hintStatus.textContent = '';
    answerLayers.clearLayers();
    scratchStart = undefined;
    scratched = false;
    resetCover();
    previewImage.removeAttribute('src');
    colorsImage.removeAttribute('src');
    colorsImage.hidden = true;
    foregroundImage.removeAttribute('src');
    dialogClues.hidden = true;
    for (const details of container.querySelectorAll('details')) details.open = false;
    submitButton.hidden = true;
    result.hidden = true;
    result.textContent = '';
    previewButton.disabled = true;
    resizeHandle.disabled = true;
    newButton.disabled = true;
    try {
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const nextTarget = L.latLng(pickLocation());
        const snippet = await renderSnippets(nextTarget, controller.signal);
        if (destroyed || round !== generation) return;
        if (!snippet) continue;
        target = nextTarget;
        background = snippet.background;
        colorImage = snippet.colors;
        foregrounds = snippet.foregrounds;
        for (const point of getSnippetCapitalPositions(nextTarget)) {
          const marker = document.createElement('span');
          marker.className = 'capital-marker challenge-capital-marker';
          marker.style.left = `${100 * point.x / snippetWidth}%`;
          marker.style.top = `${100 * point.y / snippetHeight}%`;
          marker.innerHTML = `${matitaSvg(Circle, mapInk, 18)}<span></span>`;
          snippetCapitals.append(marker);
        }
        snippetClues = snippet.clues;
        oceanClue.textContent = `${Math.round(snippet.clues.oceanPercent)}%`;
        countriesClue.textContent = String(snippet.clues.countries);
        surveyOcean.textContent = oceanClue.textContent;
        surveyCountries.textContent = countriesClue.textContent;
        lakesClue.textContent = String(snippet.clues.lakes);
        riversClue.textContent = String(snippet.clues.rivers);
        mountainsClue.textContent = String(snippet.clues.mountains);
        forestsClue.textContent = String(snippet.clues.forests);
        for (const { clue, survey } of surveyFeatureValues) survey.textContent = clue.textContent;
        for (const { label, element } of [
          { label: 'Lakes', element: lakesClue }, { label: 'Rivers', element: riversClue },
          { label: 'Mountains', element: mountainsClue }, { label: 'Forests', element: forestsClue },
        ]) {
          element.parentElement?.setAttribute('aria-label', `${label}: ${element.textContent}`);
        }
        oceanClueLabel.setAttribute('aria-label', `Ocean: ${oceanClue.textContent}`);
        countriesClueLabel.setAttribute('aria-label', `Countries: ${countriesClue.textContent}`);
        dialogClues.hidden = false;
        result.hidden = true;
        syncFilters();
        keepPreviewVisible();
        if (daily?.progress) await restoreDailyProgress(daily.progress);
        if (destroyed || round !== generation) return;
        if (!deferStart) beginRound();
        void (async () => {
          try {
            const population = await import('./population-count');
            const counts = await population.loadPopulationCounts();
            if (destroyed || round !== generation) return;
            const bounds = getSnippetBounds(nextTarget);
            const value = population.populationBracket(population.estimatePopulation(counts, bounds), bounds, snippet.clues.oceanPercent);
            snippetPopulation = value;
            updateGuessSurvey();
            populationClue.textContent = populationLabels[value];
            surveyPopulation.textContent = populationLabels[value];
            populationClueLabel.setAttribute('aria-label', `Population density: ${value}`);
          } catch (error) {
            if (destroyed || round !== generation) return;
            populationClue.textContent = 'N/A';
            surveyPopulation.textContent = 'Unavailable';
            populationClueLabel.setAttribute('aria-label', 'Population density unavailable');
            console.error('Unable to load snippet population:', error);
          }
        })();
        void (async () => {
          try {
            const temperature = await import('./temperature-heatmap');
            const image = await temperature.loadTemperatureImage();
            if (destroyed || round !== generation) return;
            snippetTemperature = temperature.estimateAverageTemperature(image, nextTarget);
            temperatureClue.textContent = formatTemperature(snippetTemperature);
            surveyTemperature.textContent = temperatureClue.textContent;
            temperatureClueLabel.setAttribute('aria-label', `Average land temperature: ${temperatureClue.textContent}`);
            updateGuessSurvey();
          } catch (error) {
            if (destroyed || round !== generation) return;
            temperatureClue.textContent = 'N/A';
            surveyTemperature.textContent = 'Unavailable';
            temperatureClueLabel.setAttribute('aria-label', 'Average temperature unavailable');
            console.error('Unable to calculate snippet temperature:', error);
          }
        })();
        return;
      }
      throw new Error('Unable to find a snippet outside Antarctica with visible land.');
    } catch (error) {
      if (destroyed || round !== generation) return;
      target = undefined;
      result.hidden = false;
      result.textContent = 'Could not create a snippet. Try again.';
      if (daily) reportDailyError(error);
      console.error('Unable to create location challenge:', error);
    } finally {
      if (!destroyed && round === generation) {
        previewButton.disabled = false;
        resizeHandle.disabled = false;
        newButton.disabled = false;
      }
    }
  };

  const placeGuess = (location: L.LatLng, committed = false) => {
    if (!map.hasLayer(enabled) || !target || submitted || updateTimer()) return;
    const currentGuess = L.latLng(location.lat, ((location.lng + 180) % 360 + 360) % 360 - 180);
    guess = currentGuess;
    const request = ++guessGeneration;
    answerLayers.clearLayers();
    guessSurvey = undefined;
    const guessPane = map.getPane('challenge-guess') ?? map.createPane('challenge-guess');
    guessPane.style.zIndex = '1000';
    const bounds = getSnippetBounds(currentGuess);
    createGuessFootprint(bounds).addTo(answerLayers);
    try {
      const survey = surveyLocation(currentGuess);
      const element = document.createElement('div');
      element.className = 'challenge-dialog-clues challenge-guess-survey';
      element.setAttribute('role', 'group');
      element.setAttribute('aria-label', 'Guess hints');
      element.innerHTML = `
        <span class="challenge-survey-badge" aria-hidden="true">${matitaSvg(Lightbulb, 'currentColor')}</span>
        <div class="challenge-survey-rows">
        <div class="challenge-survey-values">
        <span class="challenge-clue challenge-ocean-clue" aria-label="Ocean"><span aria-hidden="true">${matitaSvg(Waves, 'currentColor')}</span><span></span></span>
        <span class="challenge-clue challenge-countries-clue" aria-label="Countries"><span aria-hidden="true">${matitaSvg(Flag, 'currentColor')}</span><span></span></span>
        <span class="challenge-clue challenge-population-clue" aria-label="Population density"><span aria-hidden="true">${matitaSvg(Users, 'currentColor')}</span><span></span></span>
        <span class="challenge-clue challenge-temperature-clue" aria-label="Average land temperature"><span aria-hidden="true">${matitaSvg(Thermometer, 'currentColor')}</span><span></span></span>
        </div>
        <div class="challenge-survey-features">
        <span class="challenge-clue challenge-lakes-clue" aria-label="Lakes"><span aria-hidden="true">${matitaSvg(Fish, 'currentColor')}</span><span></span></span>
        <span class="challenge-clue challenge-rivers-clue" aria-label="Rivers"><span aria-hidden="true">${matitaSvg(Droplet, 'currentColor')}</span><span></span></span>
        <span class="challenge-clue challenge-mountains-clue" aria-label="Mountains"><span aria-hidden="true">${matitaSvg(Mountain, 'currentColor')}</span><span></span></span>
        <span class="challenge-clue challenge-forests-clue" aria-label="Forests"><span aria-hidden="true">${matitaSvg(Tree, 'currentColor')}</span><span></span></span>
        </div>
        </div>`;
      guessSurvey = { ...survey, element };
      updateGuessSurvey();
      L.marker([bounds.getNorth(), currentGuess.lng], {
        pane: 'challenge-guess',
        interactive: false,
        keyboard: false,
        icon: L.divIcon({ className: 'challenge-guess-survey-anchor', html: element, iconSize: [0, 0] }),
      }).addTo(answerLayers);
      void (async () => {
        try {
          const population = await import('./population-count');
          const counts = await population.loadPopulationCounts();
          if (destroyed || request !== guessGeneration || !guessSurvey) return;
          guessSurvey.population = population.populationBracket(population.estimatePopulation(counts, bounds), bounds, survey.oceanPercent);
          updateGuessSurvey();
        } catch (error) {
          if (destroyed || request !== guessGeneration || !guessSurvey) return;
          const label = guessSurvey.element.querySelector('.challenge-population-clue');
          if (label?.lastElementChild) label.lastElementChild.textContent = 'N/A';
          console.error('Unable to load guess population density:', error);
        }
      })();
      void (async () => {
        try {
          const temperature = await import('./temperature-heatmap');
          const image = await temperature.loadTemperatureImage();
          if (destroyed || request !== guessGeneration || !guessSurvey) return;
          guessSurvey.temperature = temperature.estimateAverageTemperature(image, currentGuess) ?? null;
          updateGuessSurvey();
        } catch (error) {
          if (destroyed || request !== guessGeneration || !guessSurvey) return;
          guessSurvey.temperature = null;
          updateGuessSurvey();
          console.error('Unable to calculate guess temperature:', error);
        }
      })();
    } catch (error) {
      result.hidden = false;
      result.textContent = 'Could not calculate the guess survey.';
      console.error('Unable to calculate guess survey:', error);
    }
    const guessIcon = L.divIcon({
      className: 'challenge-guess-marker',
      html: matitaSvg(X, markerColor, 28),
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    });
    L.marker(currentGuess, { icon: guessIcon, pane: 'challenge-guess', interactive: false })
      .addTo(answerLayers);
    submitButton.hidden = false;
    if (guessSurvey) result.hidden = true;
    document.dispatchEvent(new Event('challenge:marker-placed'));
    if (committed && daily && playReady) dailyJourneyProgress(0.5, 'daily_guess');
    if (daily && playReady) saveDaily();
  };
  const captureDailyProgress = (): DailyProgress => {
    if (startedAt !== undefined) dailyElapsedMs = Math.min(roundDurationMs, Math.max(0, Date.now() - startedAt));
    const savedLayers: [DailyProgress['visibleLayers'][number], L.Layer][] = [
      ['colors', layers.coloredCountries],
      ['temperature', layers.temperature], ['rivers', layers.rivers],
      ['landmarks', layers.landmarkMarkers], ['capitals', layers.capitalMarkers],
    ];
    if (layers.names) savedLayers.push(['names', layers.names]);
    return {
      elapsedMs: dailyElapsedMs,
      cover: scratchCover.hidden ? null : scratchCover.toDataURL('image/png'),
      revealed: scratchCover.hidden === true,
      guess: guess ? [guess.lat, guess.lng] : null,
      filters: [...activeHints],
      visibleLayers: savedLayers.filter(([, layer]) => map.hasLayer(layer)).map(([name]) => name),
      mapCenter: [map.getCenter().lat, map.getCenter().lng],
      mapZoom: map.getZoom(),
      dialogOpen: dialog.open,
      eraserSize,
    };
  };
  const reportDailyError = (error: unknown) => {
    if (dailyFailed || !daily) return;
    dailyFailed = true;
    stopTimer();
    if (dailySaveTimer !== undefined) clearInterval(dailySaveTimer);
    scratchSound.stopScratch();
    daily.onError('Unable to save this daily game, or it was opened in another window. Return to the post to resume.');
    console.error('Unable to save daily game:', error);
  };
  const saveDaily = () => {
    if (!daily || dailyFailed || submitted || !target) return;
    let progress: DailyProgress;
    try {
      progress = captureDailyProgress();
    } catch (error) {
      reportDailyError(error);
      return;
    }
    dailySaveQueue = dailySaveQueue.then(async () => {
      if (dailyFailed) return;
      await trpc.daily.save.mutate({ session: daily.session, progress });
    }).catch(reportDailyError);
  };
  const restoreDailyProgress = async (progress: DailyProgress) => {
    if (progress.revealed) revealMap();
    else if (progress.cover) {
      const image = new Image();
      image.src = progress.cover;
      await image.decode();
      scratchContext.clearRect(0, 0, scratchCover.width, scratchCover.height);
      scratchContext.drawImage(image, 0, 0);
      updateProgress();
    }
    for (const kind of progress.filters) {
      activeHints.add(kind);
      if (kind !== 'colors' && target) {
        const renderer = await overlayLoaders[kind]();
        const image = await renderer.load();
        renderer.draw(image, overlays[kind].canvas, target);
      }
    }
    const savedLayers = {
      colors: layers.coloredCountries, temperature: layers.temperature,
      rivers: layers.rivers, landmarks: layers.landmarkMarkers, capitals: layers.capitalMarkers,
    };
    for (const [name, layer] of Object.entries(savedLayers)) {
      if (progress.visibleLayers.some((visible) => visible === name)) map.addLayer(layer);
      else map.removeLayer(layer);
    }
    if (layers.names) {
      if (progress.visibleLayers.includes('names')) map.addLayer(layers.names);
      else map.removeLayer(layers.names);
    }
    eraserSize = progress.eraserSize;
    const eraser = eraserControl.querySelector<HTMLInputElement>(`[name="eraser-size"][value="${eraserSize}"]`);
    if (!eraser) throw new Error('Saved eraser size is unavailable.');
    eraser.checked = true;
    map.setView(progress.mapCenter, progress.mapZoom, { animate: false });
    if (progress.guess) placeGuess(L.latLng(progress.guess));
    updatePreview();
  };
  const onMapClick = (event: L.LeafletMouseEvent) => {
    placeGuess(event.latlng, true);
    playStamp();
  };
  const onOverlayChange = () => {
    if (target) syncFilters();
  };
  map.on('click', onMapClick);
  map.on('overlayadd overlayremove', onOverlayChange);

  const submitGuess = async (timedOut = false) => {
    if (!target || !guess || submitted) return;
    const timeTaken = timed ? elapsedSeconds() : undefined;
    stopTimer();
    if (dailySaveTimer !== undefined) clearInterval(dailySaveTimer);
    submitted = true;
    if (dialog.open) {
      dialog.close();
      showPreview();
    }
    if (overlayKinds.some((kind) => overlays[kind].pending)) {
      hintStatus.textContent = 'Loading filters were not used before submitting; no points were charged for them.';
    }
    submitButton.hidden = true;
    result.hidden = true;
    result.textContent = '';
    const distance = target.distanceTo(guess) / 1000;
    updateProgress();
    const cost = [...activeHints].reduce((total, hint) => total + hintCosts[hint], 0);
    const score = scoreGuess(distance, remaining, cost);
    if (daily) {
      try {
        await dailySaveQueue;
        if (dailyFailed) return;
        await trpc.daily.finish.mutate({
          session: daily.session,
          guess: [guess.lat, guess.lng],
          result: { distanceKm: distance, timeTaken: timeTaken ?? 0, base: score.base, hintCost: cost, multiplier: score.multiplier, final: score.final },
        });
      } catch (error) {
        reportDailyError(error);
        return;
      }
      finishDailyJourney(timedOut);
      if (destroyed) return;
    }
    const from = target;
    const to = guess;
    revealMap();
    map.fitBounds(L.latLngBounds([from, to]).pad(0.25), { maxZoom: 7, animate: false });
    const answerIcon = L.divIcon({
      className: 'challenge-answer-marker',
      html: matitaSvg(MapPin, markerColor, 32),
      iconSize: [32, 32],
      iconAnchor: [16, 30],
    });
    L.marker(from, { icon: answerIcon, pane: 'challenge-guess', zIndexOffset: 100001 })
      .bindTooltip('Actual location', { permanent: true, direction: 'top' }).addTo(answerLayers);
    playStamp();
    const dropMs = 450;
    const drawMs = 1200;
    const startAt = performance.now();
    let frame = 0;
    let finished = false;
    let line: L.Polyline | undefined;
    let disposePopup: (() => void) | undefined;
    const showPopup = () => {
      if (destroyed || finished) return;
      finished = true;
      const scorecard = {
        distanceKm: distance,
        ...(timeTaken === undefined ? {} : { timeTaken }),
        base: score.base,
        hintCost: cost,
        multiplier: score.multiplier,
        final: score.final,
      };
      disposePopup = showScorePopup(map.getContainer(), scorecard, daily ? undefined : () => {
        openFirstSnippet = true;
        void startRound();
      }, daily ? (event) => exitExpandedMode(event) : undefined, daily?.onResults,
      daily ? () => trpc.daily.leaderboard.query() : undefined,
      timed ? () => showShareScore(map.getContainer(), scorecard, Boolean(daily)) : undefined);
    };
    const step = (now: number) => {
      const elapsed = now - startAt;
      if (elapsed >= dropMs) {
        if (!line) {
          line = L.polyline([from, from], {
            color: markerColor, weight: 4, opacity: 0.95, dashArray: '1 9', lineCap: 'round',
            className: 'challenge-route-line', pane: 'challenge-guess', interactive: false,
          }).addTo(answerLayers);
          playLineDraw(drawMs / 1000);
        }
        const t = Math.min(1, (elapsed - dropMs) / drawMs);
        const eased = 1 - (1 - t) ** 2;
        line.setLatLngs([from, L.latLng(from.lat + (to.lat - from.lat) * eased, from.lng + (to.lng - from.lng) * eased)]);
        if (t >= 1) {
          showPopup();
          return;
        }
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    cancelReveal = () => {
      cancelAnimationFrame(frame);
      finished = true;
      disposePopup?.();
      cancelReveal = undefined;
    };
  };
  const updateTimer = () => {
    if (startedAt === undefined || submitted) return false;
    const milliseconds = Math.max(0, roundDurationMs - (Date.now() - startedAt));
    const seconds = Math.ceil(milliseconds / 1000);
    timer.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    if (milliseconds > 0) return false;
    stopTimer();
    if (!guess) placeGuessAtTimeout();
    document.dispatchEvent(new Event('challenge:timeout'));
    void submitGuess(true);
    return true;
  };
  const placeGuessAtTimeout = () => {
    // Temporarily stop the clock so placing the fallback cannot trigger expiration again.
    const start = startedAt;
    startedAt = undefined;
    placeGuess(map.getCenter());
    startedAt = start;
  };
  const pauseDaily = () => {
    if (!daily || startedAt === undefined || submitted || dailyFailed) return;
    saveDaily();
    startedAt = undefined;
    stopTimer();
    if (dailySaveTimer !== undefined) clearInterval(dailySaveTimer);
    dailySaveTimer = undefined;
  };
  const onVisibilityChange = () => {
    if (!daily) return;
    if (document.hidden) pauseDaily();
    else if (playReady && target && !submitted && !dailyFailed && startedAt === undefined) {
      startedAt = Date.now() - dailyElapsedMs;
      timerInterval = setInterval(updateTimer, 250);
      dailySaveTimer = setInterval(saveDaily, 1000);
    }
  };
  const onDailyMapChange = () => {
    if (daily && playReady) saveDaily();
  };
  if (daily) {
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', pauseDaily);
    map.on('moveend zoomend overlayadd overlayremove', onDailyMapChange);
  }
  submitButton.addEventListener('click', () => {
    if (!updateTimer()) void submitGuess();
  });
  previewButton.addEventListener('click', openSnippet);
  resizeHandle.addEventListener('click', openSnippet);
  closeButton.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    scratchSound.stopScratch();
    if (destroyed || dialog.open) return;
    map.getContainer().append(timer);
    brushCursor.hidden = true;
    if (!submitted) showPreview();
    if (daily && playReady) saveDaily();
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  newButton.addEventListener('click', () => { void startRound(); });
  enabled.on('add', () => {
    container.hidden = false;
    if (activated && !target) void startRound(!playReady);
  });
  enabled.on('remove', () => {
    stopTimer();
    startedAt = undefined;
    timer.hidden = true;
    cancelReveal?.();
    target = undefined;
    generation += 1;
    renderController?.abort();
    scratchSound.stopScratch();
    container.hidden = true;
    if (dialog.open) dialog.close();
    map.removeLayer(answerLayers);
  });
  enabled.on('add', () => {
    if (!map.hasLayer(answerLayers)) answerLayers.addTo(map);
  });
  enabled.addTo(map);

  return {
    layer: enabled,
    logoElement,
    prepare: async () => {
      if (activated || destroyed) return;
      activated = true;
      if (map.hasLayer(enabled)) await startRound(true);
    },
    activate: () => {
      if (playReady || destroyed) return false;
      playReady = true;
      if (!target) return false;
      beginRound();
      return true;
    },
    isFilterPurchased: (kind: HintKind) => activeHints.has(kind),
    remove: () => {
      if (daily) {
        pauseDaily();
        document.removeEventListener('visibilitychange', onVisibilityChange);
        window.removeEventListener('pagehide', pauseDaily);
        map.off('moveend zoomend overlayadd overlayremove', onDailyMapChange);
      }
      destroyed = true;
      stopTimer();
      guessGeneration += 1;
      cancelReveal?.();
      scratchSound.dispose();
      if (progressFrame !== undefined) cancelAnimationFrame(progressFrame);
      renderController?.abort();
      map.off('click', onMapClick);
      map.off('resize', keepPreviewVisible);
      map.off('overlayadd overlayremove', onOverlayChange);
      if (dialog.open) dialog.close();
      control.remove();
      submitContainer.remove();
      timer.remove();
    },
  };
};
