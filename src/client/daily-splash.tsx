import './index.css';
import '@fontsource/im-fell-english/400.css';
import '@fontsource/im-fell-english/400-italic.css';
import { context, requestExpandedMode, showToast } from '@devvit/web/client';
import { Button, PlopProvider, Skeleton, Tag, WordSticker } from '@plop-ui/react';
import { Circle, Droplet, FileText, Fish, Flag, Lightbulb, Map, MapPin, Mountain, Thermometer, Tree, Trophy, Users, Waves, X, type SketchIconData } from '@matita/icons';
import L from 'leaflet';
import { StrictMode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createDailyRandom, createLocationPicker } from './challenge-location';
import { colorCountries, getCountryCoastline } from './country-colors';
import { matitaSvg } from './icon-svg';
import { defaultMapColors, mapInk, markerColor } from './map-style';
import { createSnippetRenderer, getSnippetBounds, getSnippetCapitalPositions, snippetHeight, snippetWidth, type SnippetRender } from './snippet-renderer';
import { trpc } from './trpc';
import { installButtonClickSounds } from './ui-sound';
import { SoundToggle } from './sound-toggle';
import { rankMarkup, scoreRows } from './score-popup';
import { LeaderboardTable } from './leaderboard';
import { startDailyJourney } from './daily-journey';
import { worldCountries } from './world-countries';
import type { DailyLeaderboard, DailyResult } from '../shared/daily-game';

installButtonClickSounds();

type Preview = { snippet: SnippetRender; population: string; temperature: string; capitals: { x: number; y: number }[] };
type ResultTab = 'score' | 'snippet' | 'leaderboard';
const resultTabs: { id: ResultTab; icon: SketchIconData; label: string }[] = [
  { id: 'score', icon: FileText, label: 'Scorecard' },
  { id: 'snippet', icon: Map, label: 'Revealed snippet' },
  { id: 'leaderboard', icon: Trophy, label: 'Leaderboard' },
];
const assets = {
  mountain: { url: new URL('../../icons/mountains.png', import.meta.url).href, color: mapInk, size: 42 },
  forest: { url: new URL('../../icons/trees.png', import.meta.url).href, color: mapInk, size: 25.2 },
};

const formatDailyDate = (date: string): string => {
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new Error('Invalid daily game date.');
  }
  const day = parsed.getUTCDate();
  const suffix = day % 100 >= 11 && day % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[day % 10] ?? 'th');
  const month = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' }).format(parsed);
  return `${day}${suffix} ${month} ${parsed.getUTCFullYear()}`;
};

const createPreview = async (seed: string, signal: AbortSignal): Promise<Preview> => {
  const pick = createLocationPicker(worldCountries, createDailyRandom(seed));
  const render = createSnippetRenderer(colorCountries(worldCountries), getCountryCoastline(worldCountries), assets, 2, defaultMapColors);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const target = L.latLng(pick());
    const snippet = await render(target, signal);
    if (!snippet) continue;
    const [population, temperature] = await Promise.all([import('./population-count'), import('./temperature-heatmap')]);
    const [counts, image] = await Promise.all([population.loadPopulationCounts(), temperature.loadTemperatureImage()]);
    const bounds = getSnippetBounds(target);
    const density = population.populationBracket(population.estimatePopulation(counts, bounds), bounds, snippet.clues.oceanPercent);
    const labels = { HIGH: 'HI', MEDIUM: 'MED', LOW: 'LO', 'ALMOST NONE': '-' };
    const average = temperature.estimateAverageTemperature(image, target);
    return {
      snippet, population: labels[density],
      temperature: average === undefined ? 'N/A' : `${Math.round(average)}°C`,
      capitals: getSnippetCapitalPositions(target),
    };
  }
  throw new Error('Unable to generate the daily snippet.');
};

export const DailySplash = () => {
  const seed = context.postData?.seed;
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<DailyResult | null>(null);
  const [leaderboard, setLeaderboard] = useState<DailyLeaderboard | null>(null);
  const [leaderboardError, setLeaderboardError] = useState('');
  const [tab, setTab] = useState<ResultTab>('score');
  const [stats, setStats] = useState<{ played: number; highscore: number | null } | null>(null);
  const [date, setDate] = useState('');
  const [loadedImages, setLoadedImages] = useState({ background: false, foreground: false });
  const [ready, setReady] = useState(false);
  const [opening, setOpening] = useState(false);
  const openingRef = useRef(false);
  const [error, setError] = useState(typeof seed === 'string' ? '' : 'This daily game is unavailable.');
  const [previewError, setPreviewError] = useState('');
  const [fitScale, setFitScale] = useState(1);
  const splashElement = useRef<HTMLElement>(null);
  const contentElement = useRef<HTMLDivElement>(null);
  const completed = result !== null;
  useEffect(() => {
    if (typeof seed !== 'string') return;
    const controller = new AbortController();
    let stateRequest = 0;
    void createPreview(seed, controller.signal).then((value) => {
      if (!controller.signal.aborted) setPreview(value);
    }).catch((failure: unknown) => {
      if (controller.signal.aborted) return;
      console.error('Unable to load daily preview:', failure);
      setPreviewError('Could not load the daily map.');
    });
    const loadState = () => {
      const request = ++stateRequest;
      void trpc.daily.get.query().then((state) => {
        if (controller.signal.aborted || request !== stateRequest) return;
        const formattedDate = formatDailyDate(state.date);
        setResult(state.result);
        setStats(state.stats);
        setDate(formattedDate);
        setError('');
        setReady(true);
        if (state.result) {
          setLeaderboard(null);
          setLeaderboardError('');
          void trpc.daily.leaderboard.query().then((value) => {
            if (!controller.signal.aborted && request === stateRequest) setLeaderboard(value);
          }).catch((failure: unknown) => {
            if (controller.signal.aborted || request !== stateRequest) return;
            console.error('Unable to load daily leaderboard:', failure);
            setLeaderboardError('Could not load the leaderboard. Return to this post to retry.');
          });
        }
      }).catch((failure: unknown) => {
        if (controller.signal.aborted || request !== stateRequest) return;
        console.error('Unable to load daily result:', failure);
        setError('Could not load daily game details. Sign in and try again.');
      });
    };
    loadState();
    window.addEventListener('focus', loadState);
    return () => { controller.abort(); window.removeEventListener('focus', loadState); };
  }, [seed]);

  useLayoutEffect(() => {
    if (!completed) return;
    const splash = splashElement.current;
    const content = contentElement.current;
    if (!splash || !content) return;
    const fit = () => {
      if (!splash.clientWidth || !splash.clientHeight || !content.offsetHeight || !content.scrollWidth) return;
      setFitScale(Math.min(1, Math.max(0, splash.clientHeight - 8) / content.offsetHeight,
        (content.scrollWidth > splash.clientWidth ? Math.max(0, splash.clientWidth - 8) : splash.clientWidth) / content.scrollWidth));
    };
    fit();
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(fit);
    observer?.observe(splash);
    observer?.observe(content);
    window.addEventListener('resize', fit);
    return () => { observer?.disconnect(); window.removeEventListener('resize', fit); };
  }, [completed, tab, preview, leaderboard, leaderboardError, error, previewError]);

  const clues = preview?.snippet.clues;
  const totalPlayers = leaderboard ? leaderboard.total + leaderboard.unranked : null;
  const imageReady = loadedImages.background && loadedImages.foreground;
  const canPlay = ready && imageReady && result === null && !error && !previewError && !opening;
  const openGame = async (event: MouseEvent) => {
    if (openingRef.current) return;
    openingRef.current = true;
    setOpening(true);
    let timer = 0;
    try {
      await Promise.race([
        startDailyJourney(),
        new Promise<void>((resolve) => { timer = window.setTimeout(resolve, 1000); }),
      ]);
      requestExpandedMode(event, 'daily');
    } catch (failure) {
      console.error('Unable to open daily game:', failure);
      showToast('Could not open the daily game. Please try again.');
    } finally {
      window.clearTimeout(timer);
      openingRef.current = false;
      setOpening(false);
    }
  };
  const hints = preview && clues ? [
    { icon: Waves, value: `${Math.round(clues.oceanPercent)}%`, name: 'Ocean cover', className: 'challenge-ocean-clue' },
    { icon: Flag, value: String(clues.countries), name: 'Countries', className: 'challenge-countries-clue' },
    { icon: Users, value: preview.population, name: 'Population density', className: 'challenge-population-clue' },
    { icon: Thermometer, value: preview.temperature, name: 'Average temperature', className: 'challenge-temperature-clue' },
    { icon: Fish, value: String(clues.lakes), name: 'Lakes', className: 'challenge-lakes-clue' },
    { icon: Droplet, value: String(clues.rivers), name: 'Rivers', className: 'challenge-rivers-clue' },
    { icon: Mountain, value: String(clues.mountains), name: 'Mountains', className: 'challenge-mountains-clue' },
    { icon: Tree, value: String(clues.forests), name: 'Forests', className: 'challenge-forests-clue' },
  ] : [];
  return (
    <PlopProvider surface="kraft" theme="light" haptics={false} toaster={false} className={`splash-paper${completed ? ' daily-splash-paper--completed' : ''}`}>
      <main ref={splashElement} className={`daily-splash${completed ? ' daily-splash--completed' : ''}`}>
        <SoundToggle />
        <div ref={contentElement} className="daily-splash-content" style={completed ? { transform: `scale(${fitScale})` } : undefined}>
        <Tag tone="mint" tilt={-2}>A little geography game</Tag>
        <h1 className="splash-title"><WordSticker tone="mustard" size={40} tilt={-2}>Scratch Maps</WordSticker></h1>
        {date && <p className="daily-date">{date}</p>}
        {result && <div className="daily-tabs" role="tablist" aria-label="Daily game results">
          {resultTabs.map(({ id, icon, label }) => <button key={id} type="button" role="tab"
            aria-selected={tab === id} aria-label={label} aria-controls={`daily-panel-${id}`} id={`daily-tab-${id}`}
            tabIndex={tab === id ? 0 : -1}
            onKeyDown={(event) => {
              const index = resultTabs.findIndex((item) => item.id === id);
              let next: number;
              if (event.key === 'ArrowRight') next = (index + 1) % resultTabs.length;
              else if (event.key === 'ArrowLeft') next = (index + resultTabs.length - 1) % resultTabs.length;
              else if (event.key === 'Home') next = 0;
              else if (event.key === 'End') next = resultTabs.length - 1;
              else return;
              event.preventDefault();
              const selected = resultTabs[next];
              if (selected) {
                setTab(selected.id);
                document.getElementById(`daily-tab-${selected.id}`)?.focus();
              }
            }}
            onClick={() => setTab(id)} dangerouslySetInnerHTML={{ __html: matitaSvg(icon, 'currentColor', 22) }} />)}
        </div>}
        {result && tab === 'score' && <section id="daily-panel-score" role="tabpanel" aria-labelledby="daily-tab-score" className="daily-tab-panel">
          <div className="daily-scorecard score-paper">
            <div dangerouslySetInnerHTML={{ __html: scoreRows(result).join('') }} />
            <div className="score-row score-ranking" role="status">
              {leaderboard ? <span dangerouslySetInnerHTML={{ __html: rankMarkup(leaderboard) }} /> : leaderboardError || 'Loading rank...'}
            </div>
          </div>
        </section>}
        {result && tab === 'leaderboard' && <section id="daily-panel-leaderboard" role="tabpanel" aria-labelledby="daily-tab-leaderboard" className="daily-tab-panel daily-leaderboard score-paper">
          <div className="daily-leaderboard-heading">
            <h2>Leaderboard</h2>
            {totalPlayers !== null && <p className="daily-leaderboard-count">
              <span className="score-number">{totalPlayers.toLocaleString()}</span> {totalPlayers === 1 ? 'player' : 'players'}
            </p>}
          </div>
          {leaderboard ? <>
            <LeaderboardTable kind="daily" top={leaderboard.top} own={leaderboard.own} />
            {leaderboard.unranked > 0 && <p className="daily-leaderboard-note">Some older results will be ranked when players return.</p>}
          </> : <p role="status">{leaderboardError || 'Loading leaderboard...'}</p>}
        </section>}
        {(!result || tab === 'snippet') && previewError && <p role="alert">{previewError}</p>}
        {(!result || tab === 'snippet') && !preview && !error && !previewError && <div className="daily-skeleton" role="status" aria-label="Loading daily map" aria-busy="true">
          <Skeleton shape="block" width="100%" style={{ height: 'auto', aspectRatio: '10 / 8.5' }} />
        </div>}
        {(!result || tab === 'snippet') && preview && <div className="daily-preview" {...(result ? { id: 'daily-panel-snippet', role: 'tabpanel', 'aria-labelledby': 'daily-tab-snippet' } : {})}>
          <div className="daily-hints" aria-label="Hints">
            <span className="challenge-survey-badge" aria-hidden="true" dangerouslySetInnerHTML={{ __html: matitaSvg(Lightbulb, 'currentColor') }} />
            <div className="daily-hints-grid">{hints.map(({ icon, value, name, className }) => (
              <span className={`daily-hint ${className}`} key={name} aria-label={`${name}: ${value}`}>
                <span aria-hidden="true" dangerouslySetInnerHTML={{ __html: matitaSvg(icon, 'currentColor', 16) }} />{value}
              </span>
            ))}</div>
          </div>
          <button type="button" className={`daily-preview-map${result ? ' daily-preview-map--revealed' : ''}`} aria-label={result ? 'Revealed daily map' : 'Play daily game'} disabled={!canPlay}
            onClick={(event) => { void openGame(event.nativeEvent); }}>
            <img className="daily-preview-image" src={preview.snippet.background} alt="" draggable={false}
              onLoad={() => setLoadedImages((loaded) => ({ ...loaded, background: true }))}
              onError={() => setPreviewError('Could not load the daily map image.')} />
            <img className="daily-preview-image" src={preview.snippet.foregrounds[3]} alt="" draggable={false}
              onLoad={() => setLoadedImages((loaded) => ({ ...loaded, foreground: true }))}
              onError={() => setPreviewError('Could not load the daily map image.')} />
            {preview.capitals.map((point) => (
              <span key={`${point.x}-${point.y}`} className="capital-marker challenge-capital-marker" style={{ left: `${100 * point.x / snippetWidth}%`, top: `${100 * point.y / snippetHeight}%` }}>
                <span aria-hidden="true" dangerouslySetInnerHTML={{ __html: matitaSvg(Circle, mapInk, 18) }} /><span />
              </span>
            ))}
            <span className="daily-preview-x" aria-hidden="true" dangerouslySetInnerHTML={{ __html: matitaSvg(X, markerColor, 28) }} />
            {!imageReady && !error && !previewError && <span className="daily-map-skeleton" role="status" aria-label="Loading daily map" aria-busy="true">
              <Skeleton shape="block" width="100%" height="100%" />
            </span>}
          </button>
        </div>}
        {!result && stats && <div className="daily-stats">
          <p className="daily-stat"><strong>{stats.played.toLocaleString()}</strong><span>locations marked</span></p>
          <p className="daily-stat"><strong>{stats.highscore === null ? '—' : stats.highscore.toLocaleString()}</strong><span>highscore</span></p>
        </div>}
        {error ? <p role="alert">{error}</p> : result !== null
          ? <Button variant="tomato" size="sm" onClick={(event) => requestExpandedMode(event.nativeEvent, 'daily-results')}>
              <span dangerouslySetInnerHTML={{ __html: matitaSvg(Map, 'currentColor', 18) }} /> Show results
            </Button>
          : <Button variant="tomato" size="sm" disabled={!canPlay} onClick={(event) => { void openGame(event.nativeEvent); }}>
              <span dangerouslySetInnerHTML={{ __html: matitaSvg(MapPin, 'currentColor', 18) }} /> Locate on map!
            </Button>}
        </div>
      </main>
    </PlopProvider>
  );
};

createRoot(document.getElementById('root')!).render(<StrictMode><DailySplash /></StrictMode>);
