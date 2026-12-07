/**
 * Test doubles for code that drives a real `AudioManager` in Node, where
 * there is no Web Audio. `FakeAudioContext` records what the manager asks of
 * its nodes: `currentTime` is set by the test, sources report `startTime`,
 * `offset` and `stopTime`, and `end()` finishes one as the browser would.
 * They verify scheduling and wiring, not sound.
 */
/** Native-node test double; browser tests verify actual DSP separately. */
export class FakeParam {
  value = 1;
  readonly events: Array<{ kind: string; value: number; time: number }> = [];
  setValueAtTime(value: number, time: number): this {
    this.events.push({ kind: "set", value, time });
    this.value = value;
    return this;
  }
  linearRampToValueAtTime(value: number, time: number): this {
    this.events.push({ kind: "linear", value, time });
    return this;
  }
  exponentialRampToValueAtTime(value: number, time: number): this {
    this.events.push({ kind: "exponential", value, time });
    return this;
  }
  cancelScheduledValues(time: number): this {
    for (let i = this.events.length - 1; i >= 0; i--)
      if (this.events[i]!.time >= time) this.events.splice(i, 1);
    return this;
  }
}
export class FakeNode {
  readonly connections: FakeNode[] = [];
  disconnected = false;
  gain = new FakeParam();
  pan = new FakeParam();
  connect(node: FakeNode): FakeNode {
    this.connections.push(node);
    return node;
  }
  disconnect(node?: FakeNode): void {
    if (node) {
      const index = this.connections.indexOf(node);
      if (index >= 0) this.connections.splice(index, 1);
      return;
    }
    this.disconnected = true;
    this.connections.length = 0;
  }
}
export class FakeBiquad extends FakeNode {
  type = "lowpass";
  frequency = new FakeParam();
  Q = new FakeParam();
}
export class FakeCompressor extends FakeNode {
  threshold = new FakeParam();
  ratio = new FakeParam();
  knee = new FakeParam();
  attack = new FakeParam();
  release = new FakeParam();
  reduction = 0;
}
export class FakeConvolver extends FakeNode {
  buffer: AudioBuffer | null = null;
}
export class FakeSource extends FakeNode {
  playbackRate = new FakeParam();
  buffer: AudioBuffer | null = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  onended: (() => void) | null = null;
  startTime = 0;
  offset = 0;
  stopTime: number | undefined;
  start(at = 0, offset = 0): void {
    this.startTime = at;
    this.offset = offset;
  }
  stop(at = 0): void {
    this.stopTime = at;
  }
  end(): void {
    this.onended?.();
  }
}
export class FakeAudioContext {
  currentTime = 0;
  sampleRate = 44100;
  state: AudioContextState = "running";
  destination = new FakeNode();
  readonly sources: FakeSource[] = [];
  readonly gains: FakeNode[] = [];
  readonly filters: FakeBiquad[] = [];
  readonly compressors: FakeCompressor[] = [];
  readonly convolvers: FakeConvolver[] = [];
  createConvolver(): FakeConvolver {
    const n = new FakeConvolver();
    this.convolvers.push(n);
    return n;
  }
  createBiquadFilter(): FakeBiquad {
    const n = new FakeBiquad();
    this.filters.push(n);
    return n;
  }
  createDynamicsCompressor(): FakeCompressor {
    const n = new FakeCompressor();
    this.compressors.push(n);
    return n;
  }
  createGain(): FakeNode {
    const n = new FakeNode();
    this.gains.push(n);
    return n;
  }
  createStereoPanner(): FakeNode {
    return new FakeNode();
  }
  createBufferSource(): FakeSource {
    const s = new FakeSource();
    this.sources.push(s);
    return s;
  }
  private readonly stateListeners = new Set<() => void>();
  addEventListener(type: string, listener: () => void): void {
    if (type === "statechange") this.stateListeners.add(listener);
  }
  removeEventListener(type: string, listener: () => void): void {
    if (type === "statechange") this.stateListeners.delete(listener);
  }
  /** Change state and report it as a real context does, synchronously. */
  setState(state: AudioContextState): void {
    this.state = state;
    for (const listener of [...this.stateListeners]) listener();
  }
  private queue: Promise<void> = Promise.resolve();
  /**
   * Apply a requested state once its promise settles, after the requests
   * before it. A browser reports `resume()` the same way, so `state` keeps
   * its old value until then.
   */
  private request(state: AudioContextState): Promise<void> {
    const applied = this.queue.then(() => this.setState(state));
    this.queue = applied.catch(() => {});
    return applied;
  }
  /** Resolves once every requested state change has applied. */
  settled(): Promise<void> {
    return this.queue;
  }
  resume(): Promise<void> {
    return this.request("running");
  }
  suspend(): Promise<void> {
    return this.request("suspended");
  }
  close(): Promise<void> {
    return this.request("closed");
  }
  asContext(): BaseAudioContext {
    return this as unknown as BaseAudioContext;
  }
}
/**
 * Enough of an `AudioBuffer` for tests: channels of samples to fill and read.
 * Stub it as the global `AudioBuffer` (`vi.stubGlobal("AudioBuffer",
 * FakeAudioBuffer)`) for code that constructs buffers itself.
 */
export class FakeAudioBuffer {
  readonly numberOfChannels: number;
  readonly length: number;
  readonly sampleRate: number;
  /** Seconds of audio: `length / sampleRate`. */
  readonly duration: number;
  /**
   * The samples of `channel`. An own property, like the fields above, so a
   * spread copy (`{ ...buffer, numberOfChannels: 3 }`) keeps it.
   */
  readonly getChannelData: (channel: number) => Float32Array;
  constructor(options: {
    numberOfChannels?: number;
    length: number;
    sampleRate: number;
  }) {
    this.numberOfChannels = options.numberOfChannels ?? 1;
    this.length = options.length;
    this.sampleRate = options.sampleRate;
    this.duration = options.length / options.sampleRate;
    const channels = Array.from(
      { length: this.numberOfChannels },
      () => new Float32Array(options.length),
    );
    this.getChannelData = (channel) => {
      const data = channels[channel];
      if (!data)
        throw new Error(
          `FakeAudioBuffer.getChannelData: no channel ${channel} in ${channels.length}.`,
        );
      return data;
    };
  }
  /** This buffer typed as an `AudioBuffer`. */
  asBuffer(): AudioBuffer {
    return this as unknown as AudioBuffer;
  }
}
/** A mono 44.1 kHz buffer of `duration` seconds, every sample 0.2. */
export function fakeBuffer(duration = 2): AudioBuffer {
  const buffer = new FakeAudioBuffer({
    length: Math.round(duration * 44100),
    sampleRate: 44100,
  });
  buffer.getChannelData(0).fill(0.2);
  return buffer.asBuffer();
}
