import L from 'leaflet';
import { Check, Circle, Eye, Flag, Info, Lightbulb, MapPin, Mountain, Palette, RefreshCw, Thermometer, Tree, Users, Waves, X } from '@matita/icons';
import type { Feature, FeatureCollection, LineString } from 'geojson';
import { createLocationPicker } from './challenge-location';
import { remainingCoverFraction, scoreGuess, scratchMultiplier } from './challenge-score';
import { matitaSvg } from './icon-svg';
import { foilBase, foilStripe, mapInk, markerColor, type MapColors } from './map-style';
import { createScratchSound } from './scratch-sound';
import { createLandSurveyor, createSnippetRenderer, getSnippetBounds, getSnippetCapitalPositions, snippetHeight, snippetWidth, type LandmarkAssets, type SnippetClues } from './snippet-renderer';
import type { PopulationBracket } from './population-count';
import { worldCountries } from './world-countries';

type ChallengeLayers = {
  coloredCountries: L.Layer;
  rivers: L.Layer;
  landmarkMarkers: L.Layer;
  capitalMarkers: L.Layer;
};
type HintKind = 'colors' | 'temperature';
type OverlayHintKind = Exclude<HintKind, 'colors'>;
type OverlayState = { canvas: HTMLCanvasElement; pending: boolean; visible: boolean };
type OverlayRenderer = {
  load: () => Promise<HTMLImageElement>;
  draw: (image: HTMLImageElement, canvas: HTMLCanvasElement, center: L.LatLng) => void;
};
const hintKinds: HintKind[] = ['temperature', 'colors'];
const overlayKinds: OverlayHintKind[] = ['temperature'];
const hintCosts: Record<HintKind, number> = { colors: 500, temperature: 500 };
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
  mapColors: MapColors
) => {
  const pickLocation = createLocationPicker(worldCountries);
  const renderSnippets = createSnippetRenderer(countryColors, coastline, assets, map.getMinZoom(), mapColors);
  const surveyLocation = createLandSurveyor();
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
  let colorsVisible = false;
  let snippetClues: SnippetClues | undefined;
  let snippetPopulation: PopulationBracket | undefined;
  let guessSurvey: { oceanPercent: number; countries: number; population?: PopulationBracket; element: HTMLElement } | undefined;
  let guessGeneration = 0;
  const activeHints = new Set<HintKind>();
  const answerLayers = L.layerGroup().addTo(map);

  const container = L.DomUtil.create('section', 'location-challenge');
  container.setAttribute('aria-label', 'Location challenge');
  container.innerHTML = `
    <div class="challenge-preview">
      <button class="challenge-preview-button" type="button" aria-label="Map snippet. Drag to scratch the cover, or click to enlarge.">
        <span class="challenge-preview-frame"><img class="challenge-preview-image" alt="" /><canvas class="challenge-temperature-overlay" width="560" height="392" aria-hidden="true" hidden></canvas><img class="challenge-preview-colors" alt="" hidden /><img class="challenge-preview-foreground" alt="" /><span class="challenge-capitals" aria-hidden="true"></span><span class="challenge-preview-target" aria-hidden="true">${matitaSvg(X, markerColor, 28)}</span><canvas class="challenge-scratch-cover" width="560" height="392" aria-hidden="true"></canvas><span class="challenge-brush-cursor" aria-hidden="true" hidden></span></span>
      </button>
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
      <div class="challenge-dialog-clues" role="group" aria-label="Land survey area" hidden>
        <span class="challenge-survey-badge" aria-hidden="true">${matitaSvg(MapPin, 'currentColor')}</span>
        <span class="challenge-clue challenge-ocean-clue" role="img"><span aria-hidden="true">${matitaSvg(Waves, 'currentColor')}</span><span class="challenge-ocean"></span></span>
        <span class="challenge-clue challenge-countries-clue" role="img"><span aria-hidden="true">${matitaSvg(Flag, 'currentColor')}</span><span class="challenge-countries"></span></span>
        <span class="challenge-clue challenge-population-clue" role="img" aria-label="Population density: loading"><span aria-hidden="true">${matitaSvg(Users, 'currentColor')}</span><span class="challenge-population">…</span></span>
        <details class="challenge-survey-info" name="challenge-information">
          <summary aria-label="Land survey information">${matitaSvg(Info, 'currentColor')}</summary>
          <div class="challenge-survey-explanation">
            <p>The snippet shown below has the following description:</p>
            <p><span class="challenge-survey-water-icon" aria-hidden="true">${matitaSvg(Waves, 'currentColor')}</span> Ocean cover: <span class="challenge-survey-ocean"></span></p>
            <p><span class="challenge-survey-flag-icon" aria-hidden="true">${matitaSvg(Flag, 'currentColor')}</span> Number of countries: <span class="challenge-survey-countries"></span></p>
            <p><span class="challenge-survey-population-icon" aria-hidden="true">${matitaSvg(Users, 'currentColor')}</span> Population density (2020): <span class="challenge-survey-population">Loading</span></p>
            <p>People per km²: almost none &lt;1, low 1–9, medium 10–99, high 100+.</p>
            <p><span aria-hidden="true">${matitaSvg(Mountain, 'currentColor')}</span> Number of mountains: <span class="challenge-mountains"></span></p>
            <p><span aria-hidden="true">${matitaSvg(Tree, 'currentColor')}</span> Number of forests: <span class="challenge-forests"></span></p>
          </div>
        </details>
      </div>
          <div class="challenge-large-frame"></div>
          <fieldset class="challenge-eraser" aria-label="Eraser size">
            <label><input type="radio" name="eraser-size" value="18" aria-label="Small" /><span class="challenge-eraser-circle"><span class="challenge-eraser-dot challenge-eraser-small"></span></span></label>
            <label><input type="radio" name="eraser-size" value="36" aria-label="Medium" checked /><span class="challenge-eraser-circle"><span class="challenge-eraser-dot challenge-eraser-medium"></span></span></label>
            <label><input type="radio" name="eraser-size" value="64" aria-label="Large" /><span class="challenge-eraser-circle"><span class="challenge-eraser-dot challenge-eraser-large"></span></span></label>
            <label><input type="radio" name="eraser-size" value="96" aria-label="Extra large" /><span class="challenge-eraser-circle"><span class="challenge-eraser-dot challenge-eraser-extra-large"></span></span></label>
          </fieldset>
        </div>
        <aside class="challenge-hints" aria-label="Hints">
          <span class="challenge-hints-bulb" aria-hidden="true">${matitaSvg(Lightbulb, 'currentColor')}</span>
          <details class="challenge-hint" data-hint="temperature" name="challenge-information">
            <summary aria-label="Temperature hint"><span aria-hidden="true">${matitaSvg(Thermometer, 'currentColor')}</span></summary>
            <div class="challenge-hint-description">Show estimated annual average land temperature for 1981–2010 in revealed areas of the snippet. Blue and purple are cold; yellow and red are warm. Cost: 500 base points once per round. Drag the icon onto the snippet or use the button, then press the icon to show or hide it.<button type="button">Use hint</button></div>
          </details>
          <details class="challenge-hint" data-hint="colors" name="challenge-information">
            <summary aria-label="Country colors hint"><span aria-hidden="true">${matitaSvg(Palette, 'currentColor')}</span></summary>
            <div class="challenge-hint-description">Show country colors in revealed areas of the snippet. Cost: 500 base points once per round. Drag the icon onto the snippet or use the button, then press the icon to show or hide it.<button type="button">Use hint</button></div>
          </details>
        </aside>
      </div>
      <output class="challenge-hint-status" role="status" aria-live="polite"></output>
      <div class="challenge-actions">
        <button class="challenge-reveal-dialog" type="button" aria-label="Reveal map" title="Reveal map">${matitaSvg(Eye, 'currentColor')}</button>
        <button class="challenge-new" type="button" aria-label="New snippet" title="New snippet">${matitaSvg(RefreshCw, 'currentColor')}</button>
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
  const previewFrame = getElement('.challenge-preview-frame', HTMLSpanElement);
  const progress = getElement('.challenge-progress', HTMLDivElement);
  const progressFill = getElement('.challenge-progress-fill', HTMLSpanElement);
  const multiplierLabel = getElement('.challenge-multiplier', HTMLSpanElement);
  const previewImage = getElement('.challenge-preview-image', HTMLImageElement);
  const colorsImage = getElement('.challenge-preview-colors', HTMLImageElement);
  const foregroundImage = getElement('.challenge-preview-foreground', HTMLImageElement);
  const snippetCapitals = getElement('.challenge-capitals', HTMLSpanElement);
  const dialogClues = getElement('.challenge-dialog-clues', HTMLDivElement);
  const oceanClueLabel = getElement('.challenge-ocean-clue', HTMLSpanElement);
  const countriesClueLabel = getElement('.challenge-countries-clue', HTMLSpanElement);
  const populationClueLabel = getElement('.challenge-population-clue', HTMLSpanElement);
  const oceanClue = getElement('.challenge-ocean', HTMLSpanElement);
  const countriesClue = getElement('.challenge-countries', HTMLSpanElement);
  const populationClue = getElement('.challenge-population', HTMLSpanElement);
  const surveyOcean = getElement('.challenge-survey-ocean', HTMLSpanElement);
  const surveyCountries = getElement('.challenge-survey-countries', HTMLSpanElement);
  const surveyPopulation = getElement('.challenge-survey-population', HTMLSpanElement);
  const mountainsClue = getElement('.challenge-mountains', HTMLSpanElement);
  const forestsClue = getElement('.challenge-forests', HTMLSpanElement);
  const scratchCover = getElement('.challenge-scratch-cover', HTMLCanvasElement);
  const overlays: Record<OverlayHintKind, OverlayState> = {
    temperature: { canvas: getElement('.challenge-temperature-overlay', HTMLCanvasElement), pending: false, visible: false },
  };
  const hintStatus = getElement('.challenge-hint-status', HTMLOutputElement);
  const brushCursor = getElement('.challenge-brush-cursor', HTMLSpanElement);
  const eraserControl = getElement('.challenge-eraser', HTMLFieldSetElement);
  const scratchContext = scratchCover.getContext('2d', { willReadFrequently: true });
  if (!scratchContext) throw new Error('Canvas rendering is unavailable for the scratch cover.');
  const scratchAudio = new Audio(new URL('../../sounds/paper-scratch-2.mp3', import.meta.url).href);
  scratchAudio.preload = 'auto';
  const scratchSound = createScratchSound(scratchAudio);
  const dialog = getElement('.challenge-dialog', HTMLDialogElement);
  const logoElement = getElement('.challenge-brand', HTMLDivElement);
  const largeFrame = getElement('.challenge-large-frame', HTMLDivElement);
  const newButton = getElement('.challenge-new', HTMLButtonElement);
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
  const result = submitContainer.querySelector<HTMLOutputElement>('.challenge-result');
  if (!submitButton || !result) throw new Error('Missing location challenge controls.');
  L.DomEvent.disableClickPropagation(container);
  L.DomEvent.disableScrollPropagation(container);
  L.DomEvent.disableClickPropagation(submitContainer);

  control.onAdd = () => container;
  control.addTo(map);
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
    scratchSound.stop();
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
    initialCoverFraction = remainingCoverFraction(
      scratchContext.getImageData(0, 0, scratchCover.width, scratchCover.height).data
    );
    dialogRevealButton.hidden = false;
    eraserControl.hidden = false;
    brushCursor.hidden = true;
    setRemaining(1);
  };
  const revealMap = () => {
    scratchSound.stop();
    scratchCover.hidden = true;
    brushCursor.hidden = true;
    eraserControl.hidden = true;
    dialogRevealButton.hidden = true;
    updateProgress();
  };
  dialogRevealButton.addEventListener('click', revealMap);

  let scratchStart: { x: number; y: number; pointerId: number } | undefined;
  let scratched = false;
  let eraserSize = 36;
  eraserControl.addEventListener('change', (event) => {
    if (event.target instanceof HTMLInputElement && event.target.name === 'eraser-size') {
      eraserSize = Number(event.target.value);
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
  scratchCover.addEventListener('pointerleave', () => { brushCursor.hidden = true; });
  const scratchPoint = (event: PointerEvent) => {
    const bounds = scratchCover.getBoundingClientRect();
    return {
      x: (event.clientX - bounds.left) * scratchCover.width / bounds.width,
      y: (event.clientY - bounds.top) * scratchCover.height / bounds.height,
    };
  };
  scratchCover.addEventListener('pointerdown', (event) => {
    if (!target || event.button !== 0) return;
    const point = scratchPoint(event);
    scratchStart = { ...point, pointerId: event.pointerId };
    scratched = false;
    scratchCover.setPointerCapture(event.pointerId);
  });
  scratchCover.addEventListener('pointermove', (event) => {
    updateBrushCursor(event);
    if (!scratchStart || scratchStart.pointerId !== event.pointerId) return;
    const point = scratchPoint(event);
    if (!scratched && Math.hypot(point.x - scratchStart.x, point.y - scratchStart.y) < 4) return;
    scratched = true;
    scratchSound.scratch();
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
      scratchSound.stop();
    }
  });
  scratchCover.addEventListener('pointercancel', (event) => {
    if (scratchStart?.pointerId !== event.pointerId) return;
    if (scratched) updateProgress();
    scratchStart = undefined;
    scratched = false;
    brushCursor.hidden = true;
    scratchSound.stop();
  });
  scratchCover.addEventListener('lostpointercapture', (event) => {
    if (scratchStart?.pointerId !== event.pointerId) return;
    if (scratched) updateProgress();
    scratchStart = undefined;
    scratchSound.stop();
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
    colorsImage.hidden = !activeHints.has('colors') || !colorsVisible;
    if (foreground) foregroundImage.src = foreground;
  };
  const updateGuessSurvey = () => {
    if (!guessSurvey || !snippetClues) return;
    const values = [
      { selector: '.challenge-ocean-clue', value: `${Math.round(guessSurvey.oceanPercent)}%`, matches: Math.round(guessSurvey.oceanPercent) === Math.round(snippetClues.oceanPercent) },
      { selector: '.challenge-countries-clue', value: String(guessSurvey.countries), matches: guessSurvey.countries === snippetClues.countries },
      { selector: '.challenge-population-clue', value: guessSurvey.population ?? '…', matches: guessSurvey.population !== undefined && guessSurvey.population === snippetPopulation },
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
  const updateHintControls = () => {
    for (const kind of hintKinds) {
      const details = getElement(`.challenge-hint[data-hint="${kind}"]`, HTMLDetailsElement);
      const button = details.querySelector('button');
      const summary = details.querySelector('summary');
      if (!(button instanceof HTMLButtonElement) || !(summary instanceof HTMLElement)) throw new Error(`Missing ${kind} hint controls.`);
      const purchased = activeHints.has(kind);
      const overlay = kind === 'colors' ? undefined : overlays[kind];
      const visible = overlay ? overlay.visible : colorsVisible;
      details.classList.toggle('is-active', visible);
      button.disabled = !target || (submitted && !purchased) || Boolean(overlay?.pending);
      button.textContent = overlay?.pending ? 'Loading...'
        : purchased ? (visible ? 'Hide hint' : 'Show hint') : 'Use hint';
      button.setAttribute('aria-pressed', String(visible));
      button.setAttribute('aria-label', `${button.textContent}: ${hintNames[kind]}`);
      summary.setAttribute('aria-label', purchased
        ? `${visible ? 'Hide' : 'Show'} ${hintNames[kind]} hint`
        : `${hintNames[kind]} hint`);
    }
  };
  const applyOverlayHint = async (kind: OverlayHintKind) => {
    const overlay = overlays[kind];
    if (!target || overlay.pending || submitted || activeHints.has(kind)) return;
    const round = generation;
    const currentTarget = target;
    overlay.pending = true;
    hintStatus.textContent = `Loading ${hintNames[kind].toLowerCase()}...`;
    updateHintControls();
    try {
      const renderer = await overlayLoaders[kind]();
      const image = await renderer.load();
      if (destroyed || round !== generation || submitted || target !== currentTarget) return;
      renderer.draw(image, overlay.canvas, currentTarget);
      activeHints.add(kind);
      overlay.visible = true;
      overlay.canvas.hidden = false;
      hintStatus.textContent = `${hintNames[kind]} hint used: -${hintCosts[kind]} base points.`;
    } catch (error) {
      if (destroyed || round !== generation) return;
      hintStatus.textContent = `Could not load ${hintNames[kind].toLowerCase()}. No points were charged; try again.`;
      console.error(`Unable to load ${hintNames[kind].toLowerCase()}:`, error);
    } finally {
      if (!destroyed && round === generation) {
        overlay.pending = false;
        updateHintControls();
      }
    }
  };
  const applyHint = (kind: HintKind) => {
    if (!target || !snippetClues) return;
    if (kind === 'colors' && activeHints.has(kind)) {
      colorsVisible = !colorsVisible;
      updatePreview();
      updateHintControls();
      hintStatus.textContent = `${hintNames[kind]} ${colorsVisible ? 'shown' : 'hidden'}.`;
      return;
    }
    if (kind !== 'colors' && activeHints.has(kind)) {
      const overlay = overlays[kind];
      overlay.visible = !overlay.visible;
      overlay.canvas.hidden = !overlay.visible;
      hintStatus.textContent = `${hintNames[kind]} ${overlay.visible ? 'shown' : 'hidden'}.`;
      updateHintControls();
      return;
    }
    if (submitted || activeHints.has(kind)) return;
    if (kind !== 'colors') {
      void applyOverlayHint(kind);
      return;
    }
    activeHints.add(kind);
    colorsVisible = true;
    updatePreview();
    updateHintControls();
    hintStatus.textContent = `${hintNames[kind]} hint used: -${hintCosts[kind]} base points.`;
  };
  for (const kind of hintKinds) {
    const details = getElement(`.challenge-hint[data-hint="${kind}"]`, HTMLDetailsElement);
    const summary = details.querySelector('summary');
    const button = details.querySelector('button');
    if (!(summary instanceof HTMLElement) || !(button instanceof HTMLButtonElement)) {
      throw new Error(`Missing ${kind} hint controls.`);
    }
    let drag: { pointerId: number; x: number; y: number; moved: boolean } | undefined;
    let suppressClick = false;
    summary.addEventListener('pointerdown', (event) => {
      suppressClick = false;
      if (event.button !== 0 || !target || submitted || activeHints.has(kind)) return;
      drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
      summary.setPointerCapture(event.pointerId);
    });
    summary.addEventListener('pointermove', (event) => {
      if (!drag || drag.pointerId !== event.pointerId) return;
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) >= 6) {
        drag.moved = true;
        details.classList.add('is-dragging');
        summary.style.transform = `translate(${event.clientX - drag.x}px, ${event.clientY - drag.y}px)`;
      }
    });
    summary.addEventListener('pointerup', (event) => {
      if (!drag || drag.pointerId !== event.pointerId) return;
      if (drag.moved) {
        suppressClick = true;
        const bounds = previewFrame.getBoundingClientRect();
        if (event.clientX >= bounds.left && event.clientX <= bounds.right
          && event.clientY >= bounds.top && event.clientY <= bounds.bottom) {
          applyHint(kind);
          details.open = false;
        } else {
          hintStatus.textContent = 'Drop the hint on the map snippet to use it.';
        }
      }
      drag = undefined;
      details.classList.remove('is-dragging');
      summary.style.transform = '';
    });
    summary.addEventListener('pointercancel', () => {
      drag = undefined;
      details.classList.remove('is-dragging');
      summary.style.transform = '';
    });
    summary.addEventListener('click', (event) => {
      if (suppressClick) {
        event.preventDefault();
        suppressClick = false;
      } else if (activeHints.has(kind)) {
        event.preventDefault();
        details.open = false;
        applyHint(kind);
      }
    });
    button.addEventListener('click', () => {
      applyHint(kind);
      details.open = false;
    });
  }

  const startRound = async () => {
    const round = ++generation;
    renderController?.abort();
    const controller = new AbortController();
    renderController = controller;
    target = undefined;
    guess = undefined;
    submitted = false;
    background = '';
    colorImage = '';
    foregrounds = [];
    colorsVisible = false;
    snippetCapitals.replaceChildren();
    snippetClues = undefined;
    snippetPopulation = undefined;
    guessGeneration += 1;
    guessSurvey = undefined;
    for (const kind of overlayKinds) {
      const overlay = overlays[kind];
      overlay.pending = false;
      overlay.visible = false;
      overlay.canvas.hidden = true;
    }
    activeHints.clear();
    populationClue.textContent = '…';
    surveyPopulation.textContent = 'Loading';
    populationClueLabel.setAttribute('aria-label', 'Population density: loading');
    hintStatus.textContent = '';
    updateHintControls();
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
    result.hidden = false;
    result.textContent = 'Generating map snippet...';
    previewButton.disabled = true;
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
        mountainsClue.textContent = String(snippet.clues.mountains);
        forestsClue.textContent = String(snippet.clues.forests);
        oceanClueLabel.setAttribute('aria-label', `Ocean: ${oceanClue.textContent}`);
        countriesClueLabel.setAttribute('aria-label', `Countries: ${countriesClue.textContent}`);
        dialogClues.hidden = false;
        result.hidden = true;
        updateHintControls();
        updatePreview();
        void (async () => {
          try {
            const population = await import('./population-count');
            const counts = await population.loadPopulationCounts();
            if (destroyed || round !== generation) return;
            const bounds = getSnippetBounds(nextTarget);
            const value = population.populationBracket(population.estimatePopulation(counts, bounds), bounds, snippet.clues.oceanPercent);
            snippetPopulation = value;
            updateGuessSurvey();
            populationClue.textContent = value;
            surveyPopulation.textContent = value;
            populationClueLabel.setAttribute('aria-label', `Population density: ${value}`);
          } catch (error) {
            if (destroyed || round !== generation) return;
            populationClue.textContent = 'N/A';
            surveyPopulation.textContent = 'Unavailable';
            populationClueLabel.setAttribute('aria-label', 'Population density unavailable');
            console.error('Unable to load snippet population:', error);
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
      console.error('Unable to create location challenge:', error);
    } finally {
      if (!destroyed && round === generation) {
        previewButton.disabled = false;
        newButton.disabled = false;
      }
    }
  };

  const placeGuess = (location: L.LatLng) => {
    if (!map.hasLayer(enabled) || !target || submitted) return;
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
      element.setAttribute('aria-label', 'Guess land survey');
      element.innerHTML = `
        <span class="challenge-survey-badge" aria-hidden="true">${matitaSvg(MapPin, 'currentColor')}</span>
        <span class="challenge-clue challenge-ocean-clue" aria-label="Ocean"><span aria-hidden="true">${matitaSvg(Waves, 'currentColor')}</span><span></span></span>
        <span class="challenge-clue challenge-countries-clue" aria-label="Countries"><span aria-hidden="true">${matitaSvg(Flag, 'currentColor')}</span><span></span></span>
        <span class="challenge-clue challenge-population-clue" aria-label="Population density"><span aria-hidden="true">${matitaSvg(Users, 'currentColor')}</span><span></span></span>`;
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
  };
  const onMapClick = (event: L.LeafletMouseEvent) => placeGuess(event.latlng);
  const onOverlayChange = () => {
    if (target) updatePreview();
  };
  map.on('click', onMapClick);
  map.on('overlayadd overlayremove', onOverlayChange);

  submitButton.addEventListener('click', () => {
    if (!target || !guess || submitted) return;
    submitted = true;
    if (overlayKinds.some((kind) => overlays[kind].pending)) {
      hintStatus.textContent = 'Loading hints were not used before submitting; no points were charged for them.';
    }
    updateHintControls();
    submitButton.hidden = true;
    const distance = target.distanceTo(guess) / 1000;
    updateProgress();
    const cost = [...activeHints].reduce((total, hint) => total + hintCosts[hint], 0);
    const score = scoreGuess(distance, remaining, cost);
    const answerIcon = L.divIcon({
      className: 'challenge-answer-marker',
      html: matitaSvg(MapPin, markerColor, 32),
      iconSize: [32, 32],
      iconAnchor: [16, 30],
    });
    L.marker(target, { icon: answerIcon, pane: 'challenge-guess', zIndexOffset: 100001 })
      .bindTooltip('Actual location', { permanent: true, direction: 'top' }).addTo(answerLayers);
    result.hidden = false;
    result.textContent = `${Math.round(distance).toLocaleString()} km away · (Base: ${score.base.toLocaleString()} - hints: ${cost.toLocaleString()}) × ${score.multiplier.toFixed(2)}x · Final score: ${score.final.toLocaleString()}. Open the map for a new round.`;
    map.fitBounds(L.latLngBounds([guess, target]).pad(0.25), { maxZoom: 7 });
  });
  previewButton.addEventListener('click', () => {
    largeFrame.append(previewFrame);
    dialog.showModal();
  });
  closeButton.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    scratchSound.stop();
    if (destroyed) return;
    brushCursor.hidden = true;
    previewButton.prepend(previewFrame);
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  newButton.addEventListener('click', () => { void startRound(); });
  enabled.on('add', () => {
    container.hidden = false;
    if (!target) void startRound();
  });
  enabled.on('remove', () => {
    scratchSound.stop();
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
    remove: () => {
      destroyed = true;
      guessGeneration += 1;
      scratchSound.stop();
      if (progressFrame !== undefined) cancelAnimationFrame(progressFrame);
      renderController?.abort();
      map.off('click', onMapClick);
      map.off('overlayadd overlayremove', onOverlayChange);
      if (dialog.open) dialog.close();
      control.remove();
      submitContainer.remove();
    },
  };
};
