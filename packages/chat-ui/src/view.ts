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
export const SCALES = { min: 0.1, max: 8 } as const;

/** The scale that shows `image` whole in `box`, never larger than its own size. */
export function fitScale(image: Size, box: Size): number {
  if (image.width === 0 || image.height === 0) return 1;
  return Math.min(1, box.width / image.width, box.height / image.height);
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

/** `view` with `image` at `scale`, centred in `box`. */
export function centred(image: Size, box: Size, scale: number): View {
  return {
    scale,
    x: (box.width - image.width * scale) / 2,
    y: (box.height - image.height * scale) / 2,
  };
}
