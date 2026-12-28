# @yagejs-addons/feel

Compose the small responses that make an action readable and satisfying, then
play them from one named trigger.

The [playable example](../../../examples/feel-addon.html) groups the effects
across four scenes. It covers impacts, trails, afterimages, highlights,
springs, visibility, cue composition, scene and target time effects, animation,
callbacks, shockwaves, camera modifiers, glitch, blur, implosion, dissolve,
practical recipes, and a custom effect. Press `N` or `P` to move between scenes
with a slide transition.

This example draws a square and plays a hit cue when the scene opens. `Feel`
is a component: the engine calls its `update(dt)` while its entity is active.
No separate Feel plugin or manual update loop is needed.

```ts
import { Engine, Scene, Transform, Vec2 } from "@yagejs/core";
import {
  CameraEntity,
  GraphicsComponent,
  RendererPlugin,
} from "@yagejs/renderer";
import { Feel, feelHitStop, feelParallel } from "@yagejs-addons/feel";
import {
  feelCameraShake,
  feelHitFlash,
  feelSquash,
} from "@yagejs-addons/feel/renderer";

class HitScene extends Scene {
  readonly name = "hit";
  onEnter() {
    const camera = this.spawn(CameraEntity, { position: new Vec2(400, 300) });
    const enemy = this.spawn("enemy");
    enemy.add(new Transform({ position: new Vec2(400, 300) }));
    const visual = enemy.add(
      new GraphicsComponent().draw((g) => {
        g.rect(-20, -20, 40, 40).fill({ color: 0x44aaee });
      }),
    );
    const feel = enemy.add(
      new Feel({
        hit: feelParallel(
          feelSquash({ target: visual, amount: 0.2 }),
          feelHitStop({ duration: 0.05 }),
          feelCameraShake({ camera, intensity: 5 }),
          feelHitFlash(visual.fx, { color: 0xffffff }),
        ),
      }),
    );
    feel.play("hit");
  }
}

const engine = new Engine();
engine.use(new RendererPlugin({ width: 800, height: 600 }));
await engine.start();
await engine.scenes.push(new HitScene());
```

## Install

```bash
npm install @yagejs-addons/feel @yagejs/core

# Install only the peers used by the optional entries you import:
npm install @yagejs/renderer @yagejs/effects
npm install @yagejs/audio
npm install @yagejs/particles
```

The root entry imports only `@yagejs/core`. Renderer, audio, particles, and
recipes have separate entry points.

The later examples show cue definitions during entity setup. For sprite cues,
preload the texture in the scene and add the sprite before building its cues:

```ts yage-context="entity"
import { Transform } from "@yagejs/core";
import { SpriteComponent, texture } from "@yagejs/renderer";

const EnemyTexture = texture("assets/enemy.png"); // include in Scene.preload
entity.add(new Transform());
const sprite = entity.add(new SpriteComponent({ texture: EnemyTexture }));
```

A node alone does not play. Put it in the entity’s `new Feel({ cue })` and call
`play("cue")`, as in the opening example. Treat the later snippets as alternative
cue configurations; an entity has one `Feel` component.

## Compose cues

- `feelParallel(...nodes)` starts every node together.
- `feelSequence(...nodes)` starts each node after the previous one finishes.
- `feelDelay(seconds, node?)` delays a node or creates an empty wait.
- `feelRepeat(node, times, gap?)` repeats a finite node a fixed number of times.
- `feelLoop(node, gap?)` repeats a finite node until release.
- `defineFeelEffect(duration, create)` adds a game-specific effect.
- `defineFeelState(timing, create)` adds an attack, hold, and release state.

Each cue also accepts trigger policy:

```ts yage-context="entity"
import { SpriteComponent } from "@yagejs/renderer";
import { Feel } from "@yagejs-addons/feel";
import { feelScalePunch } from "@yagejs-addons/feel/renderer";

const playerSprite = entity.get(SpriteComponent);
const feel = entity.add(
  new Feel({
    hit: {
      effect: feelScalePunch({ target: playerSprite, scale: 1.15 }),
      overlap: "restart", // "restart" (default), "ignore", or "allow"
      chance: 0.9,
      cooldown: 0.05,
      intensity: [0.9, 1.1],
    },
  }),
);

feel.play("hit", { intensity: 1.5, duration: 0.3 });
feel.stop("hit");
```

Chance and intensity ranges use YAGE's scene-scoped random service. Disabling
or destroying `Feel` stops every active cue and restores active effects. A
finite play-time `duration` scales the cue's child timings and local update
clock. Intensity is a non-negative multiplier and may exceed `1`. `release()`
lets held states and loops finish their release behavior; `stop()` cancels
immediately.

`FeelPulseTiming` describes the finite rise-and-fall curve shared by renderer
pulses:

```ts
import type { EasingFunction } from "@yagejs/core";
import type { FeelPulseTiming as BaseFeelPulseTiming } from "@yagejs-addons/feel";

interface FeelPulseTiming extends BaseFeelPulseTiming {
  duration?: number;
  peakAt?: number;
  attackEasing?: EasingFunction;
  releaseEasing?: EasingFunction;
}
```

Builders validate and capture `duration` and `peakAt` when called. Most pulses,
including opacity, recoil, and bounce, peak at `0.25` and use `easeOutQuad` for
both phases. Hit flash keeps its 0.12-second linear midpoint pulse. A play-time
`duration` scales the whole finite cue rather than replacing one builder's
timing.

## Core effects

The root entry supplies:

- `feelHitStop`, `feelSlowMotion`, and `feelTargetFreeze`
- `feelKeyframeAnimation` and `feelCall`

## Save and load

Cue definitions, cooldown clocks, and active playbacks are runtime-only. Normal
entity setup constructs `Feel` when the game builds a scene, with no cue in
progress.

Renderer and camera modifiers, temporary filter attachments, time requests,
particle-emission requests, live particles, and transient visual entities are
also omitted. The saved base transform, camera, and visual properties remain
unchanged by these effects.

`feelCall`, `defineFeelEffect`, `feelKeyframeAnimation`, and
`feelSpriteAnimation` can run user-supplied code. If that code writes to
an explicit game-owned state root, YAGE saves the resulting value normally.
Use renderer modifier handles for custom visual motion that should remain a
runtime effect.

## Renderer effects

Import these from `@yagejs-addons/feel/renderer`:

- `feelSpriteAnimation`
- `feelPositionPunch`, `feelPositionSpring`, `feelRecoil`, and `feelBounce`
- `feelRotationPunch`, `feelRotationSpring`, and `feelRotationShake`
- `feelScalePunch`, `feelScaleSpring`, `feelScaleShake`, `feelSquash`, and
  `feelTransformShake`
- `feelCameraShake`, `feelCameraRotation`, and `feelCameraZoom`
- `feelHitFlash` and `feelShockwave`
- `feelGlitch`, which appears quickly, holds, and refreshes its bands from the
  cue's seeded random source
- `feelDissolve`, which advances one visual from intact to transparent
- `feelOutline`, `feelGlow`, and `feelColorize`
- `feelOpacity` and `feelBlink`
- `feelFloatingText`, `feelDamageNumber`, and `feelImpactRing`
- `feelFlightLines`, `feelMotionTrail`, and `feelAfterimage`
- `feelEffect`, which pulses any `EffectHandle` from zero to its peak and back

Motion effects target a `VisualComponent`, such as `SpriteComponent`. They
add render-only position and rotation offsets and multiply render-only scale.
The entity's `Transform`, rigid body, collider, and depth-sort position remain
unchanged. Overlapping effects own separate modifiers and remove only their
own values.

```ts yage-context="entity"
import { SpriteComponent } from "@yagejs/renderer";
import { feelParallel } from "@yagejs-addons/feel";
import {
  feelPositionSpring,
  feelRotationSpring,
  feelScaleSpring,
} from "@yagejs-addons/feel/renderer";

const enemySprite = entity.get(SpriteComponent);

const springHit = feelParallel(
  feelPositionSpring({ target: enemySprite, offset: { x: -12, y: 0 } }),
  feelRotationSpring({ target: enemySprite, radians: 0.15 }),
  feelScaleSpring({ target: enemySprite, scale: 1.25 }),
);
```

Spring cues begin at the requested visual displacement and oscillate back to
the live base value. `duration` sets the settling time, `oscillations` sets the
number of rebounds, and `decay` controls how quickly the rebounds weaken.

Declare a `world` layer on the scene before obtaining it below.

```ts yage-context="scene"
import { easeOutQuad } from "@yagejs/core";
import { bloom } from "@yagejs/effects";
import { SceneRenderTreeKey } from "@yagejs/renderer";
import { feelEffect } from "@yagejs-addons/feel/renderer";

const worldLayer = scene.use(SceneRenderTreeKey).get("world");

const bloomPulse = feelEffect(worldLayer.fx, bloom({ bloomScale: 1.5 }), {
  duration: 0.25,
  peakAt: 0.2,
  attackEasing: easeOutQuad,
  releaseEasing: easeOutQuad,
});
```

Use `feelEffect` for a renderer effect that only needs a temporary intensity
pulse. `feelGlitch` changes its slice pattern during playback. `feelDissolve`
moves in one direction instead of returning to zero. `@yagejs/effects` also
supplies `zoomBlur`, `axisBlur`, and `implosion`; static pulses use
`feelEffect`.

`feelHitFlash`, `feelOpacity`, `feelRecoil`, and `feelBounce` accept the same
four pulse-timing fields. A custom easing function runs through Feel's callback
error boundary. The function must return a finite number before Feel writes
renderer state.

## Recipes

Recipes are ready-made compositions under `@yagejs-addons/feel/recipes`. Each
recipe returns a normal `FeelNode` for the existing `Feel` component. The
separate import distinguishes recipes from basic `feelX` nodes.

During entity setup, mount these cues beside the sprite. `CombatState` is
your game’s component with `lastDamage` and `lastHitWasCritical` fields. Update
those fields before calling `feel.play("hurt")`; call `play("dash")` or
`play("die")` for the other cues.

```ts yage-context="entity" yage-fixture="feel"
import { SpriteComponent } from "@yagejs/renderer";
import { Feel } from "@yagejs-addons/feel";
import {
  damageImpact,
  dashBurst,
  enemyDeath,
} from "@yagejs-addons/feel/recipes";

import { CombatState } from "./CombatState.js";

const damage = entity.get(CombatState);

const sprite = entity.get(SpriteComponent);

const feel = entity.add(
  new Feel({
    hurt: damageImpact({ target: sprite, value: () => damage.lastDamage }),
    dash: dashBurst({
      target: sprite,
      direction: { x: 1, y: 0 },
      peakAt: 0.45,
    }),
    die: enemyDeath({
      target: sprite,
      onComplete: ({ entity }) => entity.destroy(),
    }),
  }),
);
```

| Recipe         | Composition                                                         |
| -------------- | ------------------------------------------------------------------- |
| `impact`       | Hit flash, scale punch, visual shake, and an impact ring            |
| `damageImpact` | `impact` plus a floating damage number                              |
| `dashBurst`    | Axis stretch, axis blur, and directional flight lines               |
| `spawnPop`     | Scale and position springs plus a short glow                        |
| `enemyDeath`   | Impact flash, ring, shake, glow, and edged dissolve                 |
| `voidCollapse` | Inward blur, center-expanding implosion, peak hold, and color shift |

Recipes do not add sound, camera movement, or time changes. `enemyDeath`
requires `onComplete`, runs it after the temporary visual handles are removed,
and does not destroy the entity itself. Stopping the cue before completion does
not run the callback. Nested option objects expose each recipe's basic parts.
`dashBurst` applies its top-level pulse curve to squash and axis blur. Its
duration also controls the flight lines. The defaults are 0.3 seconds, a peak
at `0.3`, and `easeOutQuad` for both phases.

## Highlights and combat callouts

Outline, glow, and colorize effects pulse a filter on one visual. Floating
text, damage numbers, and impact rings spawn independent world-space visuals,
so retriggers can overlap without sharing state. Feel-owned filter pulses are
omitted from save snapshots.

```ts yage-context="entity" yage-fixture="feel"
import { SpriteComponent } from "@yagejs/renderer";
import { feelParallel } from "@yagejs-addons/feel";
import {
  feelDamageNumber,
  feelGlow,
  feelImpactRing,
  feelOutline,
} from "@yagejs-addons/feel/renderer";

import { CombatState } from "./CombatState.js";

const enemySprite = entity.get(SpriteComponent);

const damage = entity.get(CombatState);

const criticalHit = feelParallel(
  feelOutline({
    target: enemySprite,
    color: 0xffd54a,
    thickness: 3,
    duration: 0.25,
  }),
  feelGlow({ target: enemySprite, color: 0xff8800, duration: 0.3 }),
  feelDamageNumber({
    value: () => damage.lastDamage,
    critical: () => damage.lastHitWasCritical,
    prefix: "-",
    layer: "effects",
  }),
  feelImpactRing({ color: 0xffd54a, layer: "effects" }),
);
```

## Flight lines, motion trails, and afterimages

`feelFlightLines` creates a short directional streak field. `feelMotionTrail`
samples a live world position and draws a fading line through recent samples.
`feelAfterimage` leaves tinted copies of a sprite's current frame behind its
rendered pose. All three effects own temporary entities and leave gameplay
transforms unchanged.

The direction callback reads `Movement.velocity` each time the cue starts.
`Movement` is your game’s movement component on the same entity.

```ts yage-context="entity" yage-fixture="feel"
import { Transform } from "@yagejs/core";
import { SpriteComponent } from "@yagejs/renderer";
import { feelParallel } from "@yagejs-addons/feel";
import {
  feelAfterimage,
  feelFlightLines,
  feelMotionTrail,
} from "@yagejs-addons/feel/renderer";

import { Movement } from "./Movement.js";

const player = entity;
const movement = player.get(Movement);

const playerSprite = player.get(SpriteComponent);

const dash = feelParallel(
  feelFlightLines({ direction: () => movement.velocity, duration: 0.25 }),
  feelMotionTrail({
    position: () => player.get(Transform).worldPosition,
    duration: "held",
    lifetime: 0.18,
  }),
  feelAfterimage({
    target: playerSprite,
    count: 5,
    interval: 0.05,
    tint: 0x1e3a8a,
  }),
);
```

A fixed flight-line direction must be finite with a magnitude greater than
`1e-6`; invalid fixed values throw when `feelFlightLines` is called. A direction
function is evaluated once when each burst starts. A finite zero or near-zero
result creates no streak entity, but the empty burst still lasts for its
configured duration.

Afterimages accept `SpriteComponent` and `AnimatedSpriteComponent`. Each copy
captures the current animation frame, anchor, effective rendered transform,
and opacity. Copies fade independently and are removed on completion or
cancellation.

A held motion trail samples until release, then stays alive for one `lifetime`
while its last points fade.

`feelFloatingText` and `feelDamageNumber` use the cue entity's world
`Transform` by default. Pass `position` to spawn elsewhere. By default each play
creates a temporary entity and destroys it on completion or cancellation.
For frequent labels, import `FeelTextPool` from `@yagejs-addons/feel/renderer`.
Create one with `new FeelTextPool(scene, { capacity: 64 })` in `onEnter` and
pass it as `pool` to both cues. When all labels are busy, the pool skips the
visual and preserves cue timing. Active callouts are omitted from saves.

## Audio and particles

Install `AudioPlugin`
and `ParticlesPlugin`, add `sound("assets/impact.wav")` from `@yagejs/audio` to the scene’s `preload`, and mount each emitter on
its own entity with a `Transform`.

```ts yage-context="scene"
import { ParticleEmitterComponent, ParticlePresets } from "@yagejs/particles";
import { feelParallel } from "@yagejs-addons/feel";
import { feelSound } from "@yagejs-addons/feel/audio";
import {
  feelParticleBurst,
  feelParticleEmit,
} from "@yagejs-addons/feel/particles";

import { Transform } from "@yagejs/core";

const sparkEntity = scene.spawn("sparks");
sparkEntity.add(new Transform());
const sparks = sparkEntity.add(
  new ParticleEmitterComponent(ParticlePresets.sparks()),
);
const smokeEntity = scene.spawn("smoke");
smokeEntity.add(new Transform());
const smoke = smokeEntity.add(
  new ParticleEmitterComponent(ParticlePresets.smoke()),
);

const impact = feelParallel(
  feelSound({ alias: "assets/impact.wav", speed: [0.95, 1.05] }),
  feelParticleBurst({ emitter: sparks, count: [8, 12] }),
  feelParticleEmit({ emitter: smoke, duration: 0.2 }),
);
```

Sounds keep the overall playback active until natural completion, release, or
cancellation. A sound remains a zero-time sequence step. With `once: true`,
each cue owns one `AudioManager.requestOnce` request, so releasing the cue does
not stop another request or a `playOnce` owner. Set particle emission to
`duration: "held"` to emit until graceful release; existing particles keep
their own lifetimes.

## Playback events

The host entity emits `FeelStartedEvent`, `FeelCompletedEvent`, and
`FeelStoppedEvent`. Each payload carries the cue name and its
`FeelPlaybackHandle`. `play()` returns `null` while the component is dormant
or when chance, cooldown, or `overlap: "ignore"` rejects the trigger.
