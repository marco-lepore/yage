// Side-effect import activates `declare module "@yagejs/core"` augmentation
// that types Scene's `readonly layers` field.
import "./scene-augmentation.js";
import "./internal/duplicateModuleGuard.js";

// Service keys & config
export { RendererKey } from "./types.js";
export type {
  RendererConfig,
  FitMode,
  RendererBackend,
  RendererFitOptions,
  RendererFontFace,
} from "./types.js";
export type { CanvasRect, VirtualRect } from "./Fit.js";
export type {
  Application,
  ApplicationOptions,
  BitmapFontHandle,
  BitmapFontResource,
  BlendMode,
  ColorValue,
  DestroyOptions,
  DisplayAnimatedSprite,
  DisplayBitmapText,
  DisplayContainer,
  DisplayGraphics,
  DisplaySplitBitmapText,
  DisplaySplitText,
  DisplaySprite,
  DisplayText,
  DrawFill,
  DrawMatrix,
  DrawPath,
  DrawRoundedPoint,
  DrawStroke,
  Filter,
  GradientFill,
  NineSliceSprite,
  Particle,
  ParticleContainer,
  PointLike,
  RendererAsset,
  TextStyle,
  TextureHandle,
  TextureInput,
  TextureRef,
  TextureResource,
  TextureSliceOptions,
  WebFontHandle,
  WebFontResource,
} from "./public-types.js";
export type { DrawContext } from "./DrawContext.js";

// Plugin
export { RendererPlugin } from "./RendererPlugin.js";
export type { CreateTextureOptions } from "./RendererPlugin.js";

// Host display — what the application running the game supplies for
// fullscreen and screen orientation.
export { HostDisplayKey } from "./HostDisplay.js";
export type {
  HostDisplay,
  HostFullscreen,
  HostOrientation,
  OrientationLock,
} from "./HostDisplay.js";
export { TestHostDisplay } from "./TestHostDisplay.js";
export type { TestHostDisplayState } from "./TestHostDisplay.js";

// Inspector render facet — the renderer owns this type and publishes it into the
// Inspector snapshot via RenderFacetContributor (which also augments core's
// `InspectorFacets` so `snapshot.entities[].facets?.render` is typed). Exporting
// the contributor activates that `declare module` augmentation for consumers.
export { RenderFacetContributor } from "./RenderFacetContributor.js";
export type {
  RenderFacetSnapshot,
  RenderInspectable,
} from "./internal/renderFacet.js";

// Components
export { VisualComponent } from "./VisualComponent.js";
export type {
  VisualComponentOptions,
  VisualBounds,
  VisualPointerEvent,
  VisualInteractiveOptions,
} from "./VisualComponent.js";
export { NineSliceComponent } from "./NineSliceComponent.js";
export type {
  NineSliceComponentOptions,
  NineSliceInsets,
} from "./NineSliceComponent.js";
export { SpriteComponent } from "./SpriteComponent.js";
export type { SpriteComponentOptions } from "./SpriteComponent.js";
export { GraphicsComponent } from "./GraphicsComponent.js";
export type { GraphicsComponentOptions } from "./GraphicsComponent.js";
export { ContainerComponent } from "./ContainerComponent.js";
export type { ContainerComponentOptions } from "./ContainerComponent.js";
export {
  VisualPart,
  DrawingPart,
  TextPart,
  SpritePart,
  GroupPart,
} from "./ContainerParts.js";
export type {
  PartHost,
  PartOptions,
  DrawingPartOptions,
  TextPartOptions,
  SpritePartOptions,
  GroupPartOptions,
} from "./ContainerParts.js";
export { TextComponent } from "./TextComponent.js";
export type { TextComponentOptions } from "./TextComponent.js";
export { SplitTextComponent } from "./SplitTextComponent.js";
export type {
  SplitTextComponentOptions,
  SegmentAnchor,
  SplitTextRenderFacet,
  SplitTextRenderFacetExtras,
  TextSegment,
  TextSegmentPoint,
} from "./SplitTextComponent.js";
export {
  SortGroupComponent,
  resolveRenderParent,
} from "./SortGroupComponent.js";
export type {
  SortGroupComponentOptions,
  LayerRenderable,
  SortSource,
} from "./SortGroupComponent.js";
/** @internal - sort-source registration for @yagejs/particles' emitter, not for public consumption. */
export { setSortSource } from "./SortGroupComponent.js";
/** @internal - shared Text/BitmapText constructor logic for @yagejs/ui, not for public consumption. */
export {
  buildTextOptions,
  resolveTextStyle,
  getDefaultTextStyle,
  setDefaultTextStyle,
} from "./internal/textConstruction.js";
/** @internal - shared empty-string guards for Pixi's split text, not for public consumption. */
export {
  initialAutoSplit,
  setSplitText,
  splitIfNotEmpty,
} from "./internal/split-text-guard.js";
export { linearGradient, radialGradient } from "./gradient.js";
export type {
  GradientStop,
  GradientSpace,
  LinearGradientOptions,
  RadialGradientOptions,
} from "./gradient.js";
export { AnimatedSpriteComponent } from "./AnimatedSpriteComponent.js";
export type { AnimatedSpriteComponentOptions } from "./AnimatedSpriteComponent.js";
export { AnimationController } from "./AnimationController.js";
export type {
  AnimationDef,
  AnimationOneShotOptions,
  AnimationTimingOptions,
} from "./AnimationController.js";
export { LayeredAnimationController } from "./LayeredAnimationController.js";
export type { LayeredAnimationControllerOptions } from "./LayeredAnimationController.js";

// Spritesheet utilities
export {
  sliceSheet,
  sliceGrid,
  resolveFrames,
  isSheetSource,
  isAtlasSource,
} from "./spritesheet.js";
export type {
  FrameSource,
  SheetFrameSource,
  AtlasFrameSource,
} from "./spritesheet.js";

// Camera — entity-based system
export { CameraEntity } from "./CameraEntity.js";
export type { CameraEntityParams, CameraFitToRect } from "./CameraEntity.js";
export { CameraComponent } from "./CameraComponent.js";
export { compareCameras, primaryCamera } from "./cameraOrder.js";
export type {
  CameraBounds,
  CameraFollowOptions,
  CameraShakeOptions,
  CameraBinding,
  CameraComponentOptions,
} from "./CameraComponent.js";
export { CameraFollow } from "./CameraFollow.js";
export type { FollowTarget } from "./FollowTarget.js";
export { CameraShake } from "./CameraShake.js";
export { CameraBoundsComponent } from "./CameraBoundsComponent.js";
export { CameraZoom } from "./CameraZoom.js";
export { CameraModifierHost } from "./CameraModifiers.js";
export type {
  CameraModifierHandle,
  CameraModifierOptions,
} from "./CameraModifiers.js";
export { ScreenFollow } from "./ScreenFollow.js";
export type {
  ScreenFollowOptions,
  ScreenFollowTarget,
} from "./ScreenFollow.js";

// Display
export { DisplaySystem } from "./DisplaySystem.js";
export { VisualModifierHost } from "./VisualModifiers.js";
export type {
  VisualOpacityModifierHandle,
  VisualTransformModifierHandle,
  VisualTransformModifierOptions,
  VisualVisibilityModifierHandle,
} from "./VisualModifiers.js";
export { RenderLayer, RenderLayerManager } from "./RenderLayer.js";
export type { CreateLayerOptions } from "./RenderLayer.js";

// Per-scene render tree
export type {
  LayerDef,
  LayerSortFn,
  LayerSpace,
  OnScreenLayerDef,
  RenderTargetLayerDef,
  RenderLayerSpace,
  LayerGroup,
  SortItem,
} from "./LayerDef.js";
export { ySort } from "./ySort.js";
export type {
  EnsureLayerOptions,
  SceneRenderTree,
  SceneRenderTreeProvider,
  SceneWorldLayers,
} from "./SceneRenderTree.js";
export {
  SceneRenderTreeKey,
  SceneRenderTreeProviderKey,
} from "./SceneRenderTree.js";
export { SceneRenderTreeProviderImpl } from "./SceneRenderTreeProvider.js";

// Transitions
export * from "./transitions/index.js";

// Fonts
export { fitText, validateTextFit } from "./fitText.js";
export type { FittedText, FitTextOptions, TextFit } from "./fitText.js";
export { fontFamilyNames } from "./internal/fontFaces.js";

// Asset factories
export {
  bitmapFont,
  installBitmapFont,
  measureWrappedText,
  registerTexture,
  renderAsset,
  resolveTextureInput,
  sliceTextureFrames,
  spritesheet,
  texture,
  uninstallBitmapFont,
  unregisterTexture,
  webFont,
} from "./assets.js";
export type {
  BitmapFontVariant,
  InstallBitmapFontOptions,
  MeasuredText,
  MeasureTextOptions,
  TextureOptions,
  WebFontBakeOptions,
  WebFontOptions,
} from "./assets.js";

// Effects
export type { EffectHandle } from "./effects/EffectHandle.js";
export type {
  Effect,
  EffectFactory,
  EffectScope,
  EffectTarget,
} from "./effects/Effect.js";
export { EffectStack } from "./effects/EffectStack.js";
export { EffectsHost } from "./effects/EffectsHost.js";
export { defineEffect } from "./effects/defineEffect.js";
export type { EffectDefinition } from "./effects/defineEffect.js";
export { rawFilter } from "./effects/rawFilter.js";
export type { RawFilterOptions } from "./effects/rawFilter.js";

// Offscreen buffers
export type {
  LayerRenderRefresh,
  LayerRenderTarget,
  LayerRenderTargetOptions,
  LayerTargetFactory,
  RenderTargetHandle,
  RenderTargetOptions,
} from "./RenderTarget.js";

// Graphics context
export { GraphicsBudget } from "./GraphicsBudget.js";
export type { GraphicsBudgetOptions } from "./GraphicsBudget.js";
export type {
  GraphicsBackend,
  GraphicsCapabilities,
  GraphicsFormatSupport,
} from "./GraphicsCapabilities.js";
export type {
  GraphicsDiagnostics,
  TextureBudget,
  TextureBudgetEntry,
} from "./GraphicsDiagnostics.js";

// Masks
export type { MaskHandle } from "./masks/MaskHandle.js";
export type { Mask, MaskFactory } from "./masks/MaskFactory.js";
export { attachMask } from "./masks/attachMask.js";
export { defineMask } from "./masks/defineMask.js";
export type { MaskDefinition } from "./masks/defineMask.js";
export { rectMask } from "./masks/rectMask.js";
export type { RectMaskOptions } from "./masks/rectMask.js";
export { textureMask } from "./masks/textureMask.js";
export type { TextureMaskOptions } from "./masks/textureMask.js";
export { graphicsMask } from "./masks/graphicsMask.js";
export { syncCameraTransform } from "./cameraTransform.js";

export { dataTexture } from "./dataTexture.js";
export { litMaterial, unlitMaterial } from "./materials.js";
export type {
  SpriteMaps,
  SpriteMaterial,
  LitMaterial,
  UnlitMaterial,
  LitMaterialOptions,
  UnlitMaterialOptions,
} from "./materials.js";
export type { DataTextureHandle, DataTextureResource } from "./public-types.js";
