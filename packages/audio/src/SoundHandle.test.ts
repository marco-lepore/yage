import { beforeEach, it, expect } from "vitest";
import { AudioManager } from "./AudioManager.js";
import { registerSound, clearRegisteredSounds } from "./assets.js";
import { FakeAudioContext, fakeBuffer } from "./test-helpers.js";
let context: FakeAudioContext;
let audio: AudioManager;
beforeEach(() => {
  clearRegisteredSounds();
  context = new FakeAudioContext();
  audio = new AudioManager(context.asContext());
  registerSound("tone", fakeBuffer(10));
});
it("replaces fades at the interpolated audio-time value", () => {
  const h = audio.play("tone");
  h.fadeTo(0, { duration: 2 });
  context.currentTime = 1;
  expect(h.volume).toBeCloseTo(0.5);
  h.fadeTo(1, { duration: 1 });
  context.currentTime = 1.5;
  expect(h.volume).toBeCloseTo(0.75);
});
it("integrates rate automation when pausing and preserves remaining start/stop time", () => {
  const h = audio.play("tone", { at: 1, stopAt: 5 });
  h.setSpeed(3, { at: 1, duration: 2 });
  context.currentTime = 2;
  h.paused = true;
  context.currentTime = 4;
  h.paused = false;
  expect(context.sources[1]!.offset).toBeCloseTo(1.5);
  expect(context.sources[1]!.stopTime).toBe(7);
  expect(h.speed).toBeCloseTo(2);
});
it("pauses a future voice without consuming its lead-in", () => {
  const h = audio.play("tone", { at: 3 });
  context.currentTime = 1;
  h.paused = true;
  context.currentTime = 5;
  h.paused = false;
  expect(context.sources[1]!.startTime).toBe(7);
  expect(context.sources[1]!.offset).toBe(0);
});
it("wraps source offsets inside registered sustain regions on resume", () => {
  registerSound("loop", fakeBuffer(3), { loopStart: 1, loopEnd: 2 });
  const h = audio.play("loop", { loop: true });
  context.currentTime = 2.5;
  h.paused = true;
  context.currentTime = 4;
  h.paused = false;
  expect(context.sources[1]!.offset).toBeCloseTo(1.5);
  expect(context.sources[1]!.loopStart).toBe(1);
});
it("freezes gain automation during a voice pause", () => {
  const h = audio.play("tone");
  h.fadeTo(0, { duration: 2 });
  context.currentTime = 1;
  h.paused = true;
  context.currentTime = 9;
  expect(h.volume).toBeCloseTo(0.5);
  h.paused = false;
  context.currentTime = 9.5;
  expect(h.volume).toBeCloseTo(0.25);
});
it("rejects invalid automation before replacing an existing fade", () => {
  const h = audio.play("tone");
  h.fadeTo(0, { duration: 2 });
  expect(() => h.setVolume(NaN)).toThrow();
  expect(() => h.setSpeed(-1)).toThrow();
  expect(() => h.setSpeed(Number.MAX_VALUE)).toThrow("Web Audio precision");
  expect(() => h.setSpeed(Number.MIN_VALUE)).toThrow("Web Audio precision");
  expect(h.speed).toBe(1);
  expect(() => h.setPan(Infinity)).toThrow();
  expect(() => h.setVolume(0, { duration: 1, curve: "exponential" })).toThrow();
  context.currentTime = 1;
  expect(h.volume).toBeCloseTo(0.5);
});
it("uses absolute context times for controls written during pause", () => {
  const h = audio.play("tone", { loop: true });
  context.currentTime = 1;
  h.paused = true;
  context.currentTime = 9;
  h.setSpeed(2, { at: 9, duration: 1 });
  h.setPan(1, { at: 9, duration: 1 });
  h.release({ at: 9, duration: 1 });
  h.paused = false;
  expect(context.sources.at(-1)!.stopTime).toBe(10);
  context.currentTime = 9.5;
  expect(h.volume).toBeCloseTo(0.5);
  expect(h.speed).toBeCloseTo(1.5);
  expect(h.pan).toBeCloseTo(0.5);
});
it("preserves source position while discarding old rate automation", () => {
  const h = audio.play("tone", { loop: true });
  for (let i = 1; i <= 10000; i++) {
    context.currentTime = i / 10000;
    h.setSpeed(1 + i / 10000);
    h.setVolume(0.5);
  }
  h.paused = true;
  context.currentTime = 2;
  h.paused = false;
  expect(context.sources.at(-1)!.offset).toBeCloseTo(1.49995, 5);
});
it("cancels the stop of a fade that a later volume write replaces", () => {
  const h = audio.play("tone", { loop: true });
  h.fadeTo(0, { duration: 2, stopOnComplete: true });
  expect(context.sources.at(-1)!.stopTime).toBe(2);
  context.currentTime = 1;
  h.volume = 1;
  expect(context.sources).toHaveLength(2);
  const source = context.sources.at(-1)!;
  expect(source.stopTime).toBeUndefined();
  expect(source.startTime).toBe(1);
  expect(source.offset).toBeCloseTo(1);
  context.currentTime = 3;
  expect(h.playing).toBe(true);
  expect(h.volume).toBe(1);
});
it("restores the stop a cancelled fade replaced and keeps an explicit stop", () => {
  const h = audio.play("tone", { stopAt: 5 });
  h.fadeTo(0, { duration: 2, stopOnComplete: true });
  context.currentTime = 1;
  h.setVolume(0.5);
  expect(context.sources.at(-1)!.stopTime).toBe(5);

  const other = audio.play("tone");
  other.fadeTo(0, { duration: 2, stopOnComplete: true });
  other.stop(1.5);
  const sources = context.sources.length;
  other.volume = 1;
  expect(context.sources).toHaveLength(sources);
  expect(context.sources.at(-1)!.stopTime).toBe(1.5);
});
it("keeps a fade's stop when the volume write starts after the fade ends", () => {
  const h = audio.play("tone");
  h.fadeTo(0, { duration: 2, stopOnComplete: true });
  h.setVolume(1, { at: 3 });
  expect(context.sources).toHaveLength(1);
  expect(context.sources[0]!.stopTime).toBe(2);
});
it("reports whether a sound has played past its booked start", () => {
  const booked = audio.play("tone", { at: 1 });
  expect(booked.started).toBe(false);
  context.currentTime = 0.5;
  audio.pauseChannel("sfx");
  context.currentTime = 3;
  // Paused time does not count toward the start.
  expect(booked.started).toBe(false);
  audio.resumeChannel("sfx");
  context.currentTime = 3.4;
  expect(booked.started).toBe(false);
  context.currentTime = 3.6;
  expect(booked.started).toBe(true);
  booked.stop();
  context.currentTime = 9;
  expect(booked.started).toBe(true);

  const cancelled = audio.play("tone", { at: 10 });
  cancelled.stop();
  context.currentTime = 20;
  // Stopped before its start: it never started.
  expect(cancelled.started).toBe(false);
});
it("does not count a sound whose booked stop comes before its start", () => {
  const h = audio.play("tone", { at: 1 });
  h.stop(0.5);
  context.currentTime = 1.5;
  // The source has not reported its end yet.
  expect(h.playing).toBe(true);
  expect(h.started).toBe(false);
  // The end arrives late, after the booked start.
  context.sources[0]!.end();
  expect(h.playing).toBe(false);
  expect(h.started).toBe(false);
});
it("does not count a sound released before its start, and counts one released across it", () => {
  const early = audio.play("tone", { at: 1 });
  early.release({ at: 0.5, duration: 0.2 });
  const across = audio.play("tone", { at: 1 });
  across.release({ at: 0.9, duration: 0.2 });
  context.currentTime = 1.5;
  context.sources[0]!.end();
  context.sources[1]!.end();
  expect(early.started).toBe(false);
  expect(across.started).toBe(true);
});
it("keeps a booked stop on the sound's clock across a pause", () => {
  const h = audio.play("tone", { at: 1 });
  h.stop(2);
  context.currentTime = 0.5;
  audio.pauseChannel("sfx");
  context.currentTime = 10;
  audio.resumeChannel("sfx");
  // Start and stop both moved by 9.5 s: it sounds from 10.5 to 11.5.
  context.currentTime = 10.4;
  expect(h.started).toBe(false);
  context.currentTime = 10.6;
  expect(h.started).toBe(true);
});
/** The product of every gain on the path from the latest source to the output. */
function outputLevel(): number {
  let level = 1;
  for (
    let node = context.sources.at(-1)!.connections[0];
    node;
    node = node.connections[0]
  )
    level *= node.gain.value;
  return level;
}
it("plays a sound with gain 4 at four times the level of gain 1", () => {
  const plain = audio.play("tone");
  const base = outputLevel();
  expect(plain.gain).toBe(1);
  const loud = audio.play("tone", { gain: 4 });
  expect(loud.gain).toBe(4);
  expect(loud.volume).toBe(1);
  expect(outputLevel()).toBeCloseTo(base * 4);
  // Volume multiplies with the gain and stays inside 0–1.
  const half = audio.play("tone", { gain: 4, volume: 0.5 });
  expect(half.volume).toBe(0.5);
  expect(outputLevel()).toBeCloseTo(base * 2);
  expect(audio.play("tone", { gain: 16 }).gain).toBe(16);
  audio.play("tone", { gain: 0 });
  expect(outputLevel()).toBe(0);
});
it("keeps the gain through volume writes, fades and a pause", () => {
  const h = audio.play("tone", { gain: 4 });
  const base = outputLevel() / 4;
  h.setVolume(0.5);
  expect(outputLevel()).toBeCloseTo(base * 2);
  expect(() => h.setVolume(2)).toThrow("volume must be a finite number");
  h.paused = true;
  context.currentTime = 1;
  h.paused = false;
  expect(h.gain).toBe(4);
  expect(outputLevel()).toBeCloseTo(base * 2);
  h.fadeTo(0, { duration: 1 });
  context.currentTime = 1.5;
  expect(h.volume).toBeCloseTo(0.25);
  expect(h.gain).toBe(4);
});
it("builds no extra node for a sound at gain 1", () => {
  const before = context.gains.length;
  audio.play("tone");
  const plain = context.gains.length - before;
  audio.play("tone", { gain: 1 });
  expect(context.gains.length - before).toBe(plain * 2);
  audio.play("tone", { gain: 2 });
  expect(context.gains.length - before).toBe(plain * 3 + 1);
});
it("throws for a gain out of range before a sound is created", () => {
  const sources = context.sources.length;
  for (const gain of [17, 16.001, -1, NaN, Infinity])
    expect(() => audio.play("tone", { gain })).toThrow(
      `AudioManager.play.gain: gain must be a finite number from 0 to 16, got ${gain}.`,
    );
  expect(context.sources).toHaveLength(sources);
  expect(audio.getDiagnostics().activeVoices).toBe(0);
});
it("stays scheduled while its channel is paused past the booked start", () => {
  const h = audio.play("tone", { at: 1 });
  expect(h.scheduled).toBe(true);
  context.currentTime = 0.5;
  audio.pauseChannel("sfx");
  context.currentTime = 2;
  // The audio clock passed 1 s, but the sound has not played.
  expect(h.scheduled).toBe(true);
  expect(h.started).toBe(false);
  audio.resumeChannel("sfx");
  // The start moved by the 1.5 s pause, to 2.5 s.
  context.currentTime = 2.4;
  expect(h.scheduled).toBe(true);
  expect(h.started).toBe(false);
  context.currentTime = 2.6;
  expect(h.scheduled).toBe(false);
  expect(h.started).toBe(true);
});
it("stays scheduled while the sound itself is paused past the booked start", () => {
  const h = audio.play("tone", { at: 1 });
  context.currentTime = 0.5;
  h.paused = true;
  context.currentTime = 2;
  expect(h.scheduled).toBe(true);
  expect(h.started).toBe(false);
  h.paused = false;
  context.currentTime = 2.4;
  expect(h.scheduled).toBe(true);
  expect(h.started).toBe(false);
  context.currentTime = 2.6;
  expect(h.scheduled).toBe(false);
  expect(h.started).toBe(true);
});
it("is neither scheduled nor started at the start instant, and started just after", () => {
  const h = audio.play("tone", { at: 1 });
  context.currentTime = 0.999;
  expect(h.scheduled).toBe(true);
  context.currentTime = 1;
  expect(h.scheduled).toBe(false);
  expect(h.started).toBe(false);
  context.currentTime = 1.001;
  expect(h.scheduled).toBe(false);
  expect(h.started).toBe(true);
});
it("is neither scheduled nor started once stopped before its start", () => {
  const cancelled = audio.play("tone", { at: 1 });
  cancelled.stop();
  expect(cancelled.scheduled).toBe(false);
  expect(cancelled.started).toBe(false);
  context.currentTime = 2;
  expect(cancelled.scheduled).toBe(false);
  expect(cancelled.started).toBe(false);

  // Stopped while paused, after the audio clock passed the original start.
  const paused = audio.play("tone", { at: 3 });
  paused.paused = true;
  context.currentTime = 4;
  paused.stop();
  expect(paused.scheduled).toBe(false);
  expect(paused.started).toBe(false);

  // A stop booked before the start: the sound is live but never plays.
  const booked = audio.play("tone", { at: 6 });
  booked.stop(5);
  expect(booked.playing).toBe(true);
  expect(booked.scheduled).toBe(false);
  context.currentTime = 7;
  expect(booked.scheduled).toBe(false);
  expect(booked.started).toBe(false);
});
it("is not scheduled after a sound that played has ended", () => {
  const h = audio.play("tone", { at: 1 });
  context.currentTime = 12;
  context.sources[0]!.end();
  expect(h.playing).toBe(false);
  expect(h.scheduled).toBe(false);
  expect(h.started).toBe(true);
});
it("never reports a live sound as both scheduled and started", () => {
  const h = audio.play("tone", { at: 1 });
  const pauses: Record<number, () => void> = {
    2: () => audio.pauseChannel("sfx"),
    6: () => (h.paused = true),
    10: () => audio.resumeChannel("sfx"),
    14: () => (h.paused = false),
  };
  // Start 1 s, paused from 0.5 s to 3.5 s: the start moves to 4 s.
  let wasStarted = false;
  for (let step = 0; step <= 24; step++) {
    context.currentTime = step * 0.25;
    pauses[step]?.();
    expect(h.playing).toBe(true);
    expect(h.scheduled && h.started).toBe(false);
    expect(h.scheduled).toBe(context.currentTime < 4);
    // Once started, it stays started.
    if (wasStarted) expect(h.started).toBe(true);
    wasStarted = h.started;
    expect(h.started).toBe(context.currentTime > 4);
  }
});
it("never reports a sound played now or with a past start as scheduled", () => {
  context.currentTime = 2;
  const now = audio.play("tone");
  expect(now.scheduled).toBe(false);
  expect(now.started).toBe(false);
  const late = audio.play("tone", { at: 1 });
  expect(late.scheduled).toBe(false);
  expect(audio.getDiagnostics().scheduledVoices).toBe(0);
  expect(audio.getDiagnostics().activeVoices).toBe(2);
  // Pausing at once does not make them wait for a start.
  audio.pauseChannel("sfx");
  context.currentTime = 5;
  expect(now.scheduled).toBe(false);
  expect(late.scheduled).toBe(false);
  audio.resumeChannel("sfx");
  expect(now.scheduled).toBe(false);
  context.currentTime = 5.1;
  expect(now.scheduled).toBe(false);
  expect(now.started).toBe(true);
  expect(late.started).toBe(true);
});
