import ReactReconciler from "react-reconciler";
import type { UIContainerElement, UIElement } from "@yagejs/ui";

// @types/react-reconciler 0.31 still declares React 18's update payload
// and eight-argument createContainer. Keep the 0.31 runtime signatures
// used by this renderer together, including its synchronous entry points.
type Props = Record<string, unknown>;
type Host = ReactReconciler.HostConfig<
  string,
  Props,
  UIContainerElement,
  UIElement,
  null,
  UIElement,
  unknown,
  UIElement,
  object,
  never,
  never,
  number,
  number
>;
type React19Host = Omit<Host, "prepareUpdate" | "commitUpdate"> & {
  commitUpdate(
    instance: UIElement,
    type: string,
    previous: Props,
    next: Props,
  ): void;
};

type ReportError = (error: unknown) => void;

interface Reconciler {
  createContainer(
    container: UIContainerElement,
    tag: ReactReconciler.RootTag,
    hydrationCallbacks: null,
    isStrictMode: boolean,
    concurrentUpdatesByDefaultOverride: null,
    identifierPrefix: string,
    onUncaughtError: ReportError,
    onCaughtError: ReportError,
    onRecoverableError: ReportError,
    transitionCallbacks: null,
  ): unknown;
  updateContainerSync(
    element: React.ReactNode,
    root: unknown,
    parent: null,
    callback: null,
  ): void;
  flushSyncWork(): boolean;
  createPortal(
    children: React.ReactNode,
    container: UIContainerElement,
    implementation: null,
    key: null,
  ): React.ReactPortal;
}

export const createReconciler = ReactReconciler as unknown as (
  config: React19Host,
) => Reconciler;
