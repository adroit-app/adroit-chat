/** How an image is shown in a viewer: its scale and where its top-left corner is. */
export interface View {
  scale: number;
  x: number;
  y: number;
}

interface Size {
  width: number;
  height: number;
}

interface Point {
  x: number;
  y: number;
}

/** The scales zooming stays between. */
export const SCALES = { min: 0.1, max: 32 } as const;

/**
 * The scale that shows `image` whole in `box`, `margin` clear of each
 * edge, never larger than its own size.
 */
export function fitScale(image: Size, box: Size, margin = 0): number {
  if (image.width === 0 || image.height === 0) return 1;
  const width = Math.max(box.width - margin * 2, 1);
  const height = Math.max(box.height - margin * 2, 1);
  return Math.max(SCALES.min, Math.min(1, width / image.width, height / image.height));
}

/** Pixels a wheel's line and page count as (`WheelEvent.deltaMode` 1 and 2). */
const WHEEL_UNIT = [1, 10, 20];

/** How much a wheel turned by `deltaY`, counted in `deltaMode`, zooms. */
export function wheelFactor(deltaY: number, deltaMode: number): number {
  return Math.exp(-deltaY * (WHEEL_UNIT[deltaMode] ?? 1) * 0.01);
}

/** `view` zoomed by `factor`, keeping the image point under `at` where it is. */
export function zoomedAt(view: View, factor: number, at: Point): View {
  const scale = Math.min(SCALES.max, Math.max(SCALES.min, view.scale * factor));
  const ratio = scale / view.scale;
  return { scale, x: at.x - (at.x - view.x) * ratio, y: at.y - (at.y - view.y) * ratio };
}

/** `view` moved by `by`, as a drag moves it. */
export function panned(view: View, by: Point): View {
  return { ...view, x: view.x + by.x, y: view.y + by.y };
}

/** Where two fingers are. */
type Fingers = readonly [Point, Point];

/**
 * `view` as two fingers moving `from` one place `to` another leave it: the
 * image point between them stays between them, zoomed by how far they spread.
 */
export function pinched(view: View, from: Fingers, to: Fingers): View {
  const before = midpoint(from);
  const after = midpoint(to);
  const spread = distance(from);
  // Fingers at one point spread by no ratio.
  const factor = spread > 0 && distance(to) > 0 ? distance(to) / spread : 1;
  return zoomedAt(panned(view, { x: after.x - before.x, y: after.y - before.y }), factor, after);
}

function midpoint([a, b]: Fingers): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function distance([a, b]: Fingers): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** `view` with `image` at `scale`, centred in `box`. */
export function centred(image: Size, box: Size, scale: number): View {
  return {
    scale,
    x: (box.width - image.width * scale) / 2,
    y: (box.height - image.height * scale) / 2,
  };
}
