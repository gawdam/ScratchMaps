import { isSoundMuted, subscribeSound } from './sound-settings';

let ctx: AudioContext | undefined;
let output: GainNode | undefined;
let installed = false;

const getContext = () => {
  if (isSoundMuted()) return undefined;
  if (!ctx && typeof AudioContext !== 'undefined') {
    try {
      const audio = new AudioContext();
      const gain = audio.createGain();
      gain.connect(audio.destination);
      ctx = audio;
      output = gain;
    } catch (error) {
      console.error('Unable to start UI audio:', error);
      return undefined;
    }
  }
  if (ctx?.state === 'suspended') void ctx.resume().catch(() => {});
  return ctx;
};

subscribeSound(() => {
  if (ctx && output) output.gain.setValueAtTime(isSoundMuted() ? 0 : 1, ctx.currentTime);
});

const tone = (audio: AudioContext, type: OscillatorType, from: number, to: number, start: number, length: number, peak: number) => {
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, start);
  osc.frequency.exponentialRampToValueAtTime(to, start + length);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(peak, start + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(gain);
  if (!output) throw new Error('Sound output is unavailable.');
  gain.connect(output);
  osc.start(start);
  osc.stop(start + length + 0.02);
};

/** Short, light tick for any button press. */
export const playClick = () => {
  const audio = getContext();
  if (!audio) return;
  const now = audio.currentTime;
  tone(audio, 'triangle', 900, 520, now, 0.05, 0.09);
};

const metalSnap = (audio: AudioContext, start: number, freq: number, peak: number) => {
  const length = Math.floor(audio.sampleRate * 0.03);
  const buffer = audio.createBuffer(1, length, audio.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 2;
  const noise = audio.createBufferSource();
  const filter = audio.createBiquadFilter();
  const gain = audio.createGain();
  noise.buffer = buffer;
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  filter.Q.value = 2;
  gain.gain.value = peak;
  noise.connect(filter);
  filter.connect(gain);
  if (!output) throw new Error('Sound output is unavailable.');
  gain.connect(output);
  noise.start(start);
};

/** Quiet stapler "ka-chunk": a sharp metallic snap, then a dull clinch, used when a guess is placed. */
export const playStamp = () => {
  const audio = getContext();
  if (!audio) return;
  const now = audio.currentTime;
  metalSnap(audio, now, 3200, 0.5);
  tone(audio, 'square', 2400, 1500, now, 0.025, 0.04);
  metalSnap(audio, now + 0.07, 1500, 0.3);
  tone(audio, 'triangle', 220, 110, now + 0.07, 0.06, 0.1);
};

/** Rising scribble that accompanies the dotted line being drawn. */
export const playLineDraw = (durationSec: number) => {
  const audio = getContext();
  if (!audio) return;
  const now = audio.currentTime;
  tone(audio, 'triangle', 300, 1100, now, durationSec, 0.05);
  const ticks = Math.floor(durationSec / 0.07);
  for (let i = 0; i < ticks; i++) tone(audio, 'sine', 1400 + i * 40, 1000 + i * 40, now + i * 0.07, 0.02, 0.03);
};

/** Bright two-note chime for the final total. */
export const playChime = () => {
  const audio = getContext();
  if (!audio) return;
  const now = audio.currentTime;
  tone(audio, 'sine', 880, 880, now, 0.35, 0.12);
  tone(audio, 'sine', 1320, 1320, now + 0.1, 0.5, 0.1);
};

/** Plays a click for every button press in the document. */
export const installButtonClickSounds = () => {
  if (installed) return;
  installed = true;
  document.addEventListener(
    'click',
    (event) => {
      if (!(event.target instanceof Element)) return;
      const button = event.target.closest('button, [role="button"], .leaflet-bar a');
      if (button && !button.hasAttribute('disabled') && !button.hasAttribute('data-sound-toggle')) playClick();
    },
    true
  );
};
