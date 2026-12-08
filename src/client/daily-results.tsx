import { context, exitExpandedMode } from '@devvit/web/client';
import { Circle, MapPin, X } from '@matita/icons';
import L from 'leaflet';
import { useEffect, useRef, useState } from 'react';
import { createDailyRandom, createLocationPicker } from './challenge-location';
import { colorCountries, getCountryCoastline } from './country-colors';
import { matitaSvg } from './icon-svg';
import { defaultMapColors, mapInk, markerColor } from './map-style';
import { clusterResults, type ResultPoint } from './result-clusters';
import { createSnippetRenderer, getSnippetCapitalPositions, snippetHeight, snippetWidth, type SnippetRender } from './snippet-renderer';
import { trpc } from './trpc';
import { worldCountries } from './world-countries';

const assets = {
  mountain: { url: new URL('../../icons/mountains.png', import.meta.url).href, color: mapInk, size: 42 },
  forest: { url: new URL('../../icons/trees.png', import.meta.url).href, color: mapInk, size: 25.2 },
};

const findTarget = async (seed: string, signal: AbortSignal): Promise<{ target: L.LatLng; snippet: SnippetRender }> => {
  const pick = createLocationPicker(worldCountries, createDailyRandom(seed));
  const render = createSnippetRenderer(colorCountries(worldCountries), getCountryCoastline(worldCountries), assets, 2, defaultMapColors);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const target = L.latLng(pick());
    const snippet = await render(target, signal);
    if (snippet) return { target, snippet };
    if (signal.aborted) throw new Error('Results loading cancelled.');
  }
  throw new Error('Unable to find the daily location.');
};

export const DailyResults = () => {
  const mapElement = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState('Loading results...');
  const [preview, setPreview] = useState<{ target: L.LatLng; snippet: SnippetRender } | null>(null);
  const [distance, setDistance] = useState<number | null>(null);
  useEffect(() => {
    const element = mapElement.current;
    const seed = context.postData?.seed;
    if (!element || typeof seed !== 'string') {
      setStatus('This daily game is unavailable.');
      return;
    }
    const controller = new AbortController();
    const bounds = L.latLngBounds([[-85.05112878, -180], [85.05112878, 180]]);
    const map = L.map(element, { attributionControl: false, maxZoom: 12, minZoom: 1, maxBounds: bounds, maxBoundsViscosity: 0.8 });
    map.setView([0, 0], 2);
    L.geoJSON(worldCountries, {
      style: { color: mapInk, weight: 1, opacity: 0.8, fillColor: defaultMapColors.land, fillOpacity: 1 },
      interactive: false,
    }).addTo(map);
    const markers = L.layerGroup().addTo(map);
    void (async () => {
      const results = await trpc.daily.results.query();
      const { target, snippet } = await findTarget(seed, controller.signal);
      if (controller.signal.aborted) return;
      if (results.ownGuess) {
        const guess = L.latLng(results.ownGuess);
        const difference = target.lng - guess.lng;
        const route = Math.abs(difference) <= 180
          ? [target, guess]
          : [
              [target, L.latLng(guess.lat, guess.lng + (difference > 0 ? 360 : -360))],
              [L.latLng(target.lat, target.lng + (difference > 0 ? -360 : 360)), guess],
            ];
        L.polyline(route, {
          color: markerColor, weight: 4, opacity: 0.95, dashArray: '1 9', lineCap: 'round',
          className: 'daily-results-route', interactive: false,
        }).addTo(map);
        setDistance(Math.round(target.distanceTo(guess) / 1000));
      }
      const usernames = new Map<string, Promise<string>>();
      const addMark = (location: L.LatLngExpression, kind: 'other' | 'own' | 'target', offset = 0, userId?: string) => {
        const color = kind === 'own' ? markerColor : kind === 'other' ? '#000' : mapInk;
        const size = kind === 'target' ? 32 : kind === 'other' ? 18 : 28;
        const html = matitaSvg(kind === 'target' ? MapPin : X, color, size);
        const marker = L.marker(location, {
          icon: L.divIcon({
            className: `daily-result-marker daily-result-marker--${kind}`, html, iconSize: [size, size],
            iconAnchor: [size / 2 - offset, kind === 'target' ? size : size / 2],
          }),
          title: kind === 'target' ? 'Actual location' : '',
          zIndexOffset: kind === 'target' ? 1000 : kind === 'own' ? 900 : 0,
          keyboard: kind !== 'target',
        });
        if (userId) {
          const label = document.createElement('span');
          label.textContent = 'Loading username...';
          marker.bindTooltip(label, { direction: 'top' });
          const loadUsername = () => {
            let request = usernames.get(userId);
            if (!request) {
              request = trpc.daily.resultUsername.query(userId);
              usernames.set(userId, request);
            }
            void request.then((username) => { label.textContent = username; }).catch((error: unknown) => {
              usernames.delete(userId);
              console.error('Unable to load player username:', error);
              label.textContent = 'Could not load username';
            });
          };
          marker.on('mouseover', loadUsername);
          marker.addTo(markers);
          marker.getElement()?.setAttribute('aria-label', kind === 'own' ? 'Your location' : 'Player location');
          marker.getElement()?.addEventListener('focus', loadUsername);
        } else {
          marker.addTo(markers);
        }
      };
      const update = () => {
        markers.clearLayers();
        const width = map.options.crs?.scale(map.getZoom()) ?? 256 * 2 ** map.getZoom();
        const points: ResultPoint[] = results.guesses.map((guess) => Object.assign(map.project(guess.location), { userId: guess.userId }));
        const targetPoint = map.project(target);
        if (results.ownGuess) points.push(Object.assign(map.project(results.ownGuess), { own: true }));
        for (const cluster of clusterResults(points, width)) {
          const location = map.unproject([cluster.x, cluster.y]);
          if (cluster.count === 1) {
            if (!cluster.includesOwn) addMark(location, 'other', 0, cluster.userId);
          }
          else {
            const size = Math.max(34, 18 + String(cluster.count).length * 9);
            L.marker(location, {
              icon: L.divIcon({
                className: 'daily-result-cluster', html: `<span class="daily-result-cluster-count">${cluster.count}</span>`,
                iconSize: [size, size], iconAnchor: [size / 2, size / 2],
              }),
              title: `${cluster.count} player locations`, keyboard: false,
            }).addTo(markers);
          }
        }
        let overlap = false;
        if (results.ownGuess) {
          const ownPoint = map.project(results.ownGuess);
          const dx = Math.abs(ownPoint.x - targetPoint.x) % width;
          overlap = Math.hypot(Math.min(dx, width - dx), ownPoint.y - targetPoint.y) < 28;
          addMark(results.ownGuess, 'own', overlap ? -12 : 0, results.ownUserId);
        }
        addMark(target, 'target', overlap ? 12 : 0);
      };
      update();
      map.on('zoomend', update);
      setPreview({ target, snippet });
      setStatus(results.ownGuess ? '' : 'Your earlier game did not save its marked location.');
    })().catch((error: unknown) => {
      if (controller.signal.aborted) return;
      console.error('Unable to load daily results:', error);
      setStatus('Could not load results. Return to the post and try again.');
    });
    return () => { controller.abort(); map.remove(); };
  }, []);

  return <main className="daily-results">
    <div ref={mapElement} className="world-map daily-results-map" aria-label="Daily game results map" />
    <div className="daily-results-header">
      <strong>Daily results</strong>
      <span><b className="daily-results-red">×</b> Your location &nbsp; <span className="daily-results-legend-icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: matitaSvg(MapPin, mapInk, 16) }} /> Actual location &nbsp; × Player location</span>
      {distance !== null && <span className="daily-results-distance">{distance.toLocaleString()} km away</span>}
      <button type="button" onClick={(event) => exitExpandedMode(event.nativeEvent)}>Return to post</button>
    </div>
    {preview && <div className="daily-results-snippet" aria-label="Fully scratched daily snippet">
      <div className="daily-preview-map daily-preview-map--revealed">
        <img className="daily-preview-image" src={preview.snippet.background} alt="" draggable={false} />
        <img className="daily-preview-image" src={preview.snippet.foregrounds[3]} alt="" draggable={false} />
        {getSnippetCapitalPositions(preview.target).map((point) => (
          <span key={`${point.x}-${point.y}`} className="capital-marker challenge-capital-marker" style={{ left: `${100 * point.x / snippetWidth}%`, top: `${100 * point.y / snippetHeight}%` }}>
            <span aria-hidden="true" dangerouslySetInnerHTML={{ __html: matitaSvg(Circle, mapInk, 18) }} /><span />
          </span>
        ))}
        <span className="daily-preview-x" aria-hidden="true" dangerouslySetInnerHTML={{ __html: matitaSvg(X, markerColor, 28) }} />
      </div>
    </div>}
    {status && <p className="daily-results-status" role="status">{status}</p>}
  </main>;
};
