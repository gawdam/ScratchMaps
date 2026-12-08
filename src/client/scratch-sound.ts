const silentGain = 0.0001;
const idleTimeoutMs = 90;
const minSpeed = 0.05;
const maxSpeed = 4;

export class ScratchAudioEngine {
  private ctx: AudioContext | undefined;
  private gainNode: GainNode | undefined;
  private filterNode: BiquadFilterNode | undefined;
  private output: GainNode | undefined;
  private unsubscribe: (() => void) | undefined;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private failed = false;

  /** Creates the audio graph. Must run after a user gesture so the context may start. */
  init(): boolean {
    if (isSoundMuted()) return false;
    if (this.ctx) return true;
    if (this.failed || typeof AudioContext === 'undefined') return false;
    try {
      const ctx = new AudioContext();
      const bufferSize = ctx.sampleRate * 2;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);

      // Pink noise for warmth plus sparse spikes for foil flakes.
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + white * 0.099046;
        b1 = 0.963 * b1 + white * 0.2965164;
        b2 = 0.57 * b2 + white * 1.0526913;
        const pink = (b0 + b1 + b2 + white * 0.1848) * 0.15;
        const grit = Math.random() > 0.92 ? white * 0.45 : white * 0.12;
        data[i] = pink + grit;
      }

      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1800;
      filter.Q.value = 1.4;
      const gain = ctx.createGain();
      gain.gain.value = silentGain;
      const output = ctx.createGain();
      noise.connect(filter);
      filter.connect(gain);
      gain.connect(output);
      output.connect(ctx.destination);
      noise.start();

      this.ctx = ctx;
      this.filterNode = filter;
      this.gainNode = gain;
      this.output = output;
      this.unsubscribe = subscribeSound(() => {
        output.gain.setValueAtTime(isSoundMuted() ? 0 : 1, ctx.currentTime);
        if (isSoundMuted()) this.stopScratch();
      });
      return true;
    } catch (error) {
      this.failed = true;
      console.error('Unable to start scratch audio:', error);
      return false;
    }
  }

  private resume() {
    if (this.ctx?.state === 'suspended') void this.ctx.resume().catch(() => {});
  }

  /** Brief low-end tap when the pointer lands on the canvas. */
  tap() {
    if (!this.init() || !this.ctx) return;
    this.resume();
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(70, now + 0.06);
    gain.gain.setValueAtTime(silentGain, now);
    gain.gain.linearRampToValueAtTime(0.12, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(silentGain, now + 0.08);
    osc.connect(gain);
    if (!this.output) throw new Error('Scratch sound output is unavailable.');
    gain.connect(this.output);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  /**
   * @param speed pointer speed in px/ms (typically 0.1 to 4)
   * @param isFreshFoil whether the stroke is removing foil that was still intact
   * @param brushSize brush diameter in canvas pixels
   */
  updateScratch(speed: number, isFreshFoil: boolean, brushSize = 36) {
    if (isSoundMuted()) {
      this.stopScratch();
      if (speed >= minSpeed && isFreshFoil && typeof navigator.vibrate === 'function') navigator.vibrate(6);
      return;
    }
    if (!this.init() || !this.ctx || !this.gainNode || !this.filterNode) return;
    this.resume();
    const clampedSpeed = Math.min(Math.max(speed, 0), maxSpeed);
    if (clampedSpeed < minSpeed) {
      this.stopScratch();
      return;
    }

    const now = this.ctx.currentTime;
    const materialGain = isFreshFoil ? 0.35 : 0.06;
    const targetGain = Math.max(0.001, (clampedSpeed / maxSpeed) * materialGain);
    // Smaller brushes and faster strokes give a higher, sharper scrape.
    const brushOffset = (48 - Math.min(brushSize, 96)) * 17;
    const baseFreq = isFreshFoil ? 1700 : 750;
    const targetFreq = Math.max(200, baseFreq + clampedSpeed * 450 + brushOffset);

    this.gainNode.gain.setTargetAtTime(targetGain, now, 0.025);
    this.filterNode.frequency.setTargetAtTime(targetFreq, now, 0.03);
    if (isFreshFoil && typeof navigator.vibrate === 'function') navigator.vibrate(6);

    if (this.idleTimer !== undefined) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.stopScratch(), idleTimeoutMs);
  }

  stopScratch() {
    if (this.idleTimer !== undefined) clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
    if (!this.ctx || !this.gainNode) return;
    this.gainNode.gain.setTargetAtTime(silentGain, this.ctx.currentTime, 0.03);
  }

  dispose() {
    this.stopScratch();
    const ctx = this.ctx;
    this.ctx = undefined;
    this.gainNode = undefined;
    this.filterNode = undefined;
    this.output = undefined;
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => {});
  }
}
import { isSoundMuted, subscribeSound } from './sound-settings';

