import { imageBytes, type OpenImage } from "@adroit-app/chat-core";

/** An image's pixels, as a canvas reads them: rows of RGBA, top first. */
export interface ImagePixels {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

/**
 * What a host does with an image shown on its own, beyond what a page can:
 * each one it leaves out is not offered. An image with no file of its own
 * (one the agent sent, a diagram) is the host's to keep somewhere first.
 */
export interface ImageActions {
  /** Puts the image on the clipboard; without it the page's clipboard is used. */
  copyImage?(pixels: ImagePixels): Promise<void>;
  /** Puts text on the clipboard; without it the page's clipboard is used. */
  copyText?(text: string): Promise<void>;
  /** Opens the image in the system's app for its type. */
  openWithApp?(image: OpenImage): Promise<void>;
  /** Shows the image's file in the system's file manager. */
  reveal?(image: OpenImage): Promise<void>;
  /** Offers the image to the system's share sheet, next to `anchor` (in the window's CSS pixels). */
  share?(image: OpenImage, anchor: DOMRect): Promise<void>;
  /** Moves an image the Chat shows over itself to a window of its own. */
  openInWindow?(image: OpenImage): Promise<void>;
  /**
   * Whether an image's `path` names a file where the user is; unless it is
   * false, it does. When it does not, the path is not offered to copy, and
   * an image needs bytes of its own to be opened, shown or shared.
   */
  local?: boolean;
}

/** An item of the share menu. */
export interface ShareItem {
  id: "open" | "reveal" | "copy-path" | "share";
  label: string;
}

/**
 * The share menu for `image`, as far as `actions` go. Opening, showing and
 * sharing need a file or bytes of the image's own, so an image shown only
 * by its address offers none of them.
 */
export function shareItems(actions: ImageActions | null, image: OpenImage): ShareItem[] {
  const path = image.path && actions?.local !== false ? image.path : null;
  const served = path !== null || imageBytes(image) !== null;
  const items: Array<ShareItem | null> = [
    served && actions?.openWithApp ? { id: "open", label: "Open with the default app" } : null,
    served && actions?.reveal ? { id: "reveal", label: "Show in folder" } : null,
    path ? { id: "copy-path", label: "Copy path" } : null,
    served && actions?.share ? { id: "share", label: "Share…" } : null,
  ];
  return items.filter((item): item is ShareItem => item !== null);
}
