import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
import starlightTypeDoc, { typeDocSidebarGroup } from "starlight-typedoc";
import wasm from "vite-plugin-wasm";
import { fileURLToPath } from "node:url";

// The route middleware checks public/llms/ before advertising a Markdown
// counterpart. It is bundled at build time, so its own import.meta.url does
// not locate this directory; the config injects the path instead.
const publicDir = fileURLToPath(new URL("./public/", import.meta.url));

export default defineConfig({
  vite: {
    plugins: [wasm()],
    define: { __DOCS_PUBLIC_DIR__: JSON.stringify(publicDir) },
  },
  site: "https://yage.dev",
  integrations: [
    starlight({
      title: "YAGE",
      description:
        "Yet Another Game Engine — A modular 2D game engine for TypeScript",
      logo: {
        src: "./public/logo.svg",
        alt: "YAGE Logo",
      },
      favicon: "/logo.svg",
      customCss: ["./src/styles/custom.css"],
      // Agent discovery: every page links /llms.txt and, when one exists, its
      // Markdown counterpart (mapping in scripts/llm-docs.mjs). The footer
      // repeats the pointer as text so it survives HTML-to-text extraction.
      routeMiddleware: "./src/starlightRouteData.ts",
      components: { Footer: "./src/components/Footer.astro" },
      plugins: [
        starlightTypeDoc({
          entryPoints: [
            "../packages/core",
            "../packages/renderer",
            "../packages/lighting",
            "../packages/input",
            "../packages/physics",
            "../packages/audio",
            "../packages/particles",
            "../packages/tilemap",
            "../packages/pathfinding",
            "../packages/ui",
            "../packages/save",
            "../packages/debug",
            "../packages/effects",
            "../packages/host-electron",
            "../packages/host-capacitor",
            "../packages/tools/lab",
          ],
          tsconfig: "./tsconfig.typedoc.json",
          typeDoc: {
            entryPointStrategy: "packages",
            exclude: ["**/*.test.ts", "**/*.test.tsx"],
            excludeExternals: true,
            packageOptions: {
              entryPoints: ["src/index.ts"],
            },
          },
        }),
      ],
      social: [
        {
          icon: "github",
          label: "GitHub",
          href: "https://github.com/marco-lepore/yage",
        },
      ],
      sidebar: [
        {
          label: "Getting Started",
          items: [
            { label: "Installation", slug: "getting-started/installation" },
            {
              label: "Your First Game",
              slug: "getting-started/your-first-game",
            },
          ],
        },
        {
          label: "Concepts",
          items: [
            { label: "Engine & Plugins", slug: "concepts/engine-and-plugins" },
            {
              label: "Entities & Components",
              slug: "concepts/entities-and-components",
            },
            { label: "Systems", slug: "concepts/systems" },
            { label: "Scenes", slug: "concepts/scenes" },
            { label: "Events", slug: "concepts/events" },
            {
              label: "Dependency Injection",
              slug: "concepts/dependency-injection",
            },
            { label: "Game Loop", slug: "concepts/game-loop" },
          ],
        },
        {
          label: "Guides",
          items: [
            {
              label: "Rendering",
              collapsed: true,
              items: [
                { label: "Overview", slug: "guides/rendering" },
                {
                  label: "Responsive Canvas",
                  slug: "guides/rendering/responsive",
                },
                {
                  label: "Sprites & Animation",
                  slug: "guides/rendering/sprites",
                },
                { label: "Graphics", slug: "guides/rendering/graphics" },
                { label: "Text", slug: "guides/rendering/text" },
                {
                  label: "Camera",
                  slug: "guides/rendering/camera",
                },
                {
                  label: "Layers & Draw Order",
                  slug: "guides/rendering/layers",
                },
                {
                  label: "Effects & Masks",
                  slug: "guides/rendering/effects",
                },
              ],
            },
            { label: "Sprite Materials", slug: "guides/materials" },
            { label: "Lighting", slug: "guides/lighting" },
            { label: "Input", slug: "guides/input" },
            {
              label: "Processes & Tweens",
              slug: "guides/processes-and-tweens",
            },
            { label: "Physics", slug: "guides/physics" },
            { label: "Audio", slug: "guides/audio" },
            { label: "Particles", slug: "guides/particles" },
            { label: "Tilemaps", slug: "guides/tilemaps" },
            { label: "Levels", slug: "guides/levels" },
            { label: "Pathfinding", slug: "guides/pathfinding" },
            { label: "UI", slug: "guides/ui" },
            { label: "UI (React)", slug: "guides/ui-react" },
            { label: "Save & Load", slug: "guides/save-and-load" },
            { label: "Desktop (Electron)", slug: "guides/electron" },
            { label: "Mobile (Capacitor)", slug: "guides/capacitor" },
            { label: "Assets", slug: "guides/assets" },
            { label: "Loading Scene", slug: "guides/loading-scene" },
            { label: "Debug Tools", slug: "guides/debug" },
            {
              label: "Driving a Running Game",
              slug: "guides/play-sessions",
            },
          ],
        },
        {
          label: "Patterns",
          items: [
            { label: "Project Layout", slug: "patterns/project-layout" },
            { label: "Entity Subclasses", slug: "patterns/entity-subclasses" },
            { label: "Entity Pooling", slug: "patterns/entity-pooling" },
            { label: "Testing", slug: "patterns/testing" },
            { label: "Scene Management", slug: "patterns/scene-management" },
            { label: "State Management", slug: "patterns/state-management" },
            {
              label: "Persistent World State",
              slug: "patterns/persistent-world-state",
            },
            {
              label: "Common Game Patterns",
              slug: "patterns/common-game-patterns",
            },
          ],
        },
        {
          label: "Addons",
          items: [
            { label: "Overview", slug: "addons" },
            { label: "Sequences", slug: "addons/sequence" },
            { label: "Dialogue", slug: "addons/dialogue" },
            { label: "Coach", slug: "addons/coach" },
            { label: "Gestures", slug: "addons/gestures" },
            { label: "Network", slug: "addons/network" },
            { label: "Virtual Controls", slug: "addons/virtual-controls" },
            { label: "Inventory", slug: "addons/inventory" },
            { label: "Loot Tables", slug: "addons/loot" },
            { label: "Abilities", slug: "addons/abilities" },
            { label: "Hotbar", slug: "addons/hotbar" },
            {
              label: "Character Controller",
              slug: "addons/character-controller",
            },
            { label: "Stats", slug: "addons/stats" },
            { label: "Behavior Trees", slug: "addons/behavior-tree" },
            { label: "Procedural Maps", slug: "addons/procedural" },
            { label: "Placement", slug: "addons/placement" },
            { label: "Steering", slug: "addons/steering" },
            { label: "Perception", slug: "addons/perception" },
            { label: "Synth", slug: "addons/synth" },
            { label: "Music", slug: "addons/music" },
            { label: "Feel", slug: "addons/feel" },
            { label: "Localization", slug: "addons/i18n" },
          ],
        },
        {
          label: "Tooling",
          items: [
            { label: "Scenario Lab", slug: "tooling/scenario-lab" },
            { label: "Sequence Mode", slug: "tooling/sequence-editor" },
            { label: "Level Editor", slug: "tooling/level-editor" },
            { label: "Runtime Feedback", slug: "tooling/feedback" },
            { label: "Packaging", slug: "tooling/packaging" },
            { label: "Local Engine Checkout", slug: "tooling/local-engine" },
          ],
        },
        {
          label: "Reference",
          items: [
            { label: "Packages", slug: "getting-started/project-structure" },
          ],
        },
        typeDocSidebarGroup,
      ],
    }),
  ],
});
