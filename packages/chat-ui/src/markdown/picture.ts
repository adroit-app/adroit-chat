const SVG_NS = "http://www.w3.org/2000/svg";

/** `var(--name)` or `var(--name, fallback)`, the fallback holding no `var()` of its own. */
const VARIABLE = /var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*))?\)/g;

export interface StandaloneOptions {
  /** A custom property's value where the SVG was drawn; empty when it has none. */
  resolve(name: string): string;
  /** The size it was drawn at, in CSS pixels. */
  width: number;
  height: number;
  /** What to lay it on, as CSS: drawn on the page, it showed the page's background. */
  background?: string;
}

/**
 * `markup`, an SVG drawn on the page, as an image of its own: its CSS
 * variables replaced by their values, its size fixed, and its namespace named.
 * An image is a document apart, where the page's stylesheet does not reach.
 */
export function standaloneSvg(markup: string, options: StandaloneOptions): string {
  const resolved = (text: string) => resolveVariables(text, options.resolve);
  const body = resolved(markup);
  return body.replace(/^<svg\b([^>]*)>/, (_, attributes: string) => {
    let rest = attributes.replace(/\s(?:width|height)\s*=\s*(?:"[^"]*"|'[^']*')/g, "");
    if (options.background) {
      const background = `background:${resolved(options.background)}`;
      rest = /\sstyle\s*=\s*"/.test(rest)
        ? rest.replace(/\sstyle\s*=\s*"/, (m) => `${m}${background};`)
        : `${rest} style="${background}"`;
    }
    const xmlns = /\sxmlns\s*=/.test(rest) ? "" : ` xmlns="${SVG_NS}"`;
    const size = ` width="${Math.ceil(options.width)}" height="${Math.ceil(options.height)}"`;
    return `<svg${xmlns}${size}${rest}>`;
  });
}

function resolveVariables(text: string, resolve: (name: string) => string): string {
  // A fallback may itself be a variable: resolve the innermost first.
  let out = text;
  for (let previous = ""; previous !== out; ) {
    previous = out;
    out = out.replace(VARIABLE, (_, name: string, fallback?: string) => {
      const value = resolve(name).trim();
      return value || (fallback ?? "").trim();
    });
  }
  return out;
}

/** Base64 of `text`'s UTF-8 bytes, as an image's `data` is carried. */
export function base64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** `svg`, drawn on the page, as the image `open-image` carries: SVG of its own, in the colours it shows. */
export function svgElementImage(svg: SVGSVGElement): { data: string; mimeType: "image/svg+xml" } {
  const style = getComputedStyle(svg);
  const { width, height } = svg.getBoundingClientRect();
  const markup = standaloneSvg(new XMLSerializer().serializeToString(svg), {
    resolve: (name) => style.getPropertyValue(name),
    width,
    height,
    background: "var(--pele-bg)",
  });
  return { data: base64Utf8(markup), mimeType: "image/svg+xml" };
}
