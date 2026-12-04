import type { UIContainerElement, UIElement } from "../types.js";

/**
 * Tell `element` and every element below it that faces of `families`
 * finished loading (the renderer's `fonts:loaded` event), so each text that
 * names one of them measures again and its tree lays out again.
 */
export function fontsLoaded(
  element: UIElement,
  families: readonly string[],
): void {
  const stack: UIElement[] = [element];
  for (let next = stack.pop(); next; next = stack.pop()) {
    next._fontsLoaded?.(families);
    const children = (next as Partial<UIContainerElement>).children;
    if (children) stack.push(...children);
  }
}
