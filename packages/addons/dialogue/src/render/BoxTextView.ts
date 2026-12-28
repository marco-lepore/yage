/**
 * A {@link DialogueTextView} that reads its body-text region from the shared
 * {@link BoxLayout} instead of a fixed box. Per line it wraps to the owner's
 * current text region (which the owner narrows for a registered avatar inset, so
 * the text reflows around it) and tracks the region's top-left via the origin
 * provider, so when `meta.position` moves the frame or a choice grows it, the
 * body follows. This mirrors {@link BubbleTextView}, which follows the speaker
 * anchor the same way.
 */

import type { Scene } from "@yagejs/core";
import type { PresentedLine } from "../core/session.js";
import type { BoxLayout } from "./BoxLayout.js";
import {
  DialogueTextView,
  type DialogueTextConfig,
} from "./DialogueTextView.js";

export class BoxTextView extends DialogueTextView {
  private paging = false;
  private readonly paginate: boolean;
  private unsubscribeLayout: (() => void) | undefined;
  constructor(
    cfg: Omit<DialogueTextConfig, "box"> & { readonly paginate?: boolean },
    private readonly layout: BoxLayout,
  ) {
    super({ ...cfg, box: { x: 0, y: 0, width: 0 } });
    this.paginate = cfg.paginate ?? false;
  }

  override mount(scene: Scene): void {
    this.layout.mount(scene);
    super.mount(scene);
    this.unsubscribeLayout?.();
    this.unsubscribeLayout = this.layout.onChange(() => this.fitRegion());
  }

  override dispose(): void {
    this.unsubscribeLayout?.();
    this.unsubscribeLayout = undefined;
    super.dispose();
  }

  override present(line: PresentedLine, context?: "choice"): void {
    this.paging = this.paginate && context !== "choice";
    this.fitRegion();
    super.present(line);
  }

  override replaceVisible(line: PresentedLine): void {
    this.fitRegion();
    super.replaceVisible(line);
  }

  /** Wrap to the owner's current region width (insets already applied — the
   *  avatar registers its column before the session presents the text), and
   *  follow the region's top-left so a moved/grown frame carries the text. */
  private fitRegion(): void {
    const region = this.layout.textRegion();
    this.setBox(0, 0, region.width, this.paging ? region.height : undefined);
    this.setOrigin(() => {
      const r = this.layout.textRegion();
      return { x: r.x, y: r.y };
    });
  }
}
