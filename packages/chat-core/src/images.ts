/** The images a prompt can carry: what ACP's image content and the agents behind it take. */
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

/** The long side, in pixels, images are scaled down to before they are sent, unless the host says. */
export const IMAGE_MAX_DIMENSION = 1568;

/** What is known of a file before it is read. */
export interface FileLike {
  name: string;
  type: string;
  size: number;
}

/** An image attached to the next prompt. */
export interface AttachedImage {
  id: string;
  name: string;
  mimeType: string;
  /** Base64 of the bytes that are sent. */
  data: string;
  /** How many bytes are sent. */
  size: number;
}

/** An image to show on its own, as `open-image` carries it: its bytes or where it is. */
export interface OpenImage {
  /** Base64 of the image's bytes. */
  data?: string;
  /** Where the image is, when it is not in the transcript itself. */
  src?: string;
  /** The image's file on disk, when it has one. */
  path?: string;
  mimeType?: string;
  name?: string;
  /** Where it was clicked: attached to the composer, in a message, a tool's output or Markdown. */
  source: "attachment" | "message" | "tool" | "markdown";
}

/** Why `file` cannot be attached as an image; null when it can. */
export function imageRefusal(file: FileLike): string | null {
  if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) {
    return `${file.name} is not an image the agent can take: PNG, JPEG, GIF or WebP`;
  }
  if (file.size === 0) return `${file.name} is empty`;
  return null;
}

/** The size an image of `width` by `height` is sent at: its longer side at most `max`. */
export function fitWithin(
  width: number,
  height: number,
  max: number,
): { width: number; height: number; scaled: boolean } {
  const longer = Math.max(width, height);
  if (longer <= max) return { width, height, scaled: false };
  const ratio = max / longer;
  return { width: Math.round(width * ratio), height: Math.round(height * ratio), scaled: true };
}

/** `bytes` as a file list says it: 900 B, 2 KB, 1.5 MB. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let size = bytes / 1024;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  const shown = size >= 10 ? Math.round(size) : Math.round(size * 10) / 10;
  return `${shown} ${units[unit]}`;
}

/** The images in `blocks`: image content, as itself or inside a tool's content. */
export function imagesOf(blocks: readonly unknown[]): Array<{ mimeType: string; data: string }> {
  return blocks.flatMap((block) => {
    const b = block as { type?: string; content?: unknown; mimeType?: string; data?: string };
    const image = b.type === "content" ? (b.content as typeof b) : b;
    return image?.type === "image" && typeof image.data === "string"
      ? [{ mimeType: image.mimeType ?? "image/png", data: image.data }]
      : [];
  });
}

/** The bytes an image shown on its own carries, in base64: its `data`, or a base64 `data:` URL. */
export function imageBytes(image: OpenImage): { mimeType: string; data: string } | null {
  if (image.data !== undefined)
    return { mimeType: image.mimeType ?? "image/png", data: image.data };
  const inline = image.src?.match(/^data:([^;,]+);base64,(.*)$/s);
  return inline?.[1] && inline[2] !== undefined ? { mimeType: inline[1], data: inline[2] } : null;
}

const EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/svg+xml": "svg",
};

/** A file of the image's bytes, named by the last part of its name, with its type's extension unless it has it. */
export function imageFile(image: OpenImage): File | null {
  const bytes = imageBytes(image);
  if (!bytes) return null;
  const stem =
    image.name
      ?.split(/[/\\]/)
      .filter((part) => part !== "" && part !== "." && part !== "..")
      .at(-1) ?? "image";
  const extension = EXTENSIONS[bytes.mimeType] ?? "png";
  const own = stem.includes(".") ? stem.split(".").at(-1)?.toLowerCase() : undefined;
  const fits = own === extension || (extension === "jpg" && own === "jpeg");
  const name = fits ? stem : `${stem}.${extension}`;
  const data = Uint8Array.from(atob(bytes.data), (c) => c.charCodeAt(0));
  return new File([data], name, { type: bytes.mimeType });
}
