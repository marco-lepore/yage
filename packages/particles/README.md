# @yagejs/particles

Particle emitters and visual effects for the [YAGE](https://yage.dev) 2D game engine.

## Install

```bash
npm install @yagejs/core @yagejs/renderer @yagejs/particles
```

## Usage

Add a `Transform` and an emitter to the same entity. Call `emit()` to start
continuous emission.

```ts
import { Engine, Entity, Scene, Transform } from "@yagejs/core";
import { CameraEntity, RendererPlugin } from "@yagejs/renderer";
import {
  ParticlesPlugin,
  ParticleEmitterComponent,
  ParticlePresets,
} from "@yagejs/particles";

class Torch extends Entity {
  setup() {
    this.add(new Transform());
    const fire = this.add(
      new ParticleEmitterComponent({
        ...ParticlePresets.fire(),
        rate: 60,
        lifetime: [0.3, 0.6],
      }),
    );
    fire.emit();
  }
}

class FireScene extends Scene {
  readonly name = "fire";
  onEnter() {
    const torch = this.spawn(Torch);
    this.spawn(CameraEntity, { follow: torch });
  }
}

const engine = new Engine();
engine.use(
  new RendererPlugin({ width: 800, height: 600, container: document.body }),
);
engine.use(new ParticlesPlugin());
await engine.start();
await engine.scenes.push(new FireScene());
```

## What's in the box

- **ParticlesPlugin** - particle system registration
- **ParticleEmitterComponent** - per-entity emitters with config
- **ParticlePresets** - ready-made effects (fire, smoke, sparks, etc.)
- **Lerped values** - animate particle properties over lifetime
- **Object pooling** - efficient recycling of particle instances

## Docs

Full documentation at [yage.dev](https://yage.dev).

## License

MIT
