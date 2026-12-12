// What the Chat asks of its host — paths, opening what the user clicks,
// images — as requests a host serves wherever it chooses: the `adroit-chat`
// Tauri plugin in-process, or a server over a connection of its own. The
// request names and their arguments are the `adroit-chat` crate's.

import type { CompletionItem, CompletionProvider } from "./completion.ts";
import type { OpenImage } from "./images.ts";
import type { FileFinder } from "./resolve.ts";

/** How a page asks its host: a request by name, answered once. */
export interface HostTransport {
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
}

/** When `@` offers names starting with a dot: once one is typed, or with the rest. */
export type HiddenFiles = "typed" | "always";

/**
 * `@` path completion over the folder `root`, the session's, listed by the
 * host, which leaves out what Git ignores, and names starting with a dot as
 * `hidden` says. A stale query's answer is dropped.
 */
export function pathProvider(
  transport: HostTransport,
  { root, hidden = "typed" }: { root: string; hidden?: HiddenFiles },
): CompletionProvider {
  return {
    trigger: "@",
    async complete(query, { signal }) {
      const items = await transport.invoke<CompletionItem[]>("complete_path", {
        root,
        query,
        hidden,
      });
      return signal.aborted ? [] : items;
    },
  };
}

/**
 * The Chat's file finder through the host: which paths are there, and the
 * files under the folder `root`, the session's, that a path ends with.
 */
export function fileFinder(transport: HostTransport, { root }: { root: string }): FileFinder {
  return {
    existing: (paths) => transport.invoke<string[]>("existing_files", { paths }),
    find: (path) => transport.invoke<string[]>("find_files", { root, path }),
  };
}

/** Opening what the user clicks with the system, through the host: files in their app, links in the browser. */
export function systemOpener(transport: HostTransport): {
  openFile(path: string): Promise<void>;
  openLink(url: string): Promise<void>;
} {
  return {
    openFile: (path) => transport.invoke<void>("open_location", { path }),
    openLink: (url) => transport.invoke<void>("open_link", { url }),
  };
}

/** An image file as the host reads it from the file dialog. */
interface PickedFile {
  name: string;
  mimeType: string;
  data: string;
}

/**
 * A `pickImages` for the Chat: the system's file dialog, through the host,
 * and why each file it could not read was refused, for the Chat to list.
 */
export function imagePicker(
  transport: HostTransport,
): () => Promise<Array<File | { refused: string }>> {
  return async () => {
    const picked = await transport.invoke<{ images: PickedFile[]; refused: string[] }>(
      "pick_images",
    );
    return [
      ...picked.images.map((image) => {
        const bytes = Uint8Array.from(atob(image.data), (c) => c.charCodeAt(0));
        return new File([bytes], image.name, { type: image.mimeType });
      }),
      ...picked.refused.map((why) => ({ refused: why })),
    ];
  };
}

/** Opens an image the user clicked in a window of its own, through the host. */
export function imageWindow(
  transport: HostTransport,
): (image: Record<string, unknown>) => Promise<void> {
  return (image) => transport.invoke<void>("open_image", { image });
}

/**
 * What the system does with an image the Chat shows on its own (a host's
 * `ImageActions` for `<adroit-chat>` and `<adroit-image-viewer>`): opens it
 * in its app, shows it in the file manager, offers it to the share sheet
 * where the system has one, and copies it or its path. The host keeps an
 * image with no file of its own in its cache first.
 */
export async function systemImageActions(transport: HostTransport): Promise<{
  openWithApp(image: OpenImage): Promise<void>;
  reveal(image: OpenImage): Promise<void>;
  share?(image: OpenImage, anchor: DOMRect): Promise<void>;
  copyImage(pixels: { width: number; height: number; rgba: Uint8ClampedArray }): Promise<void>;
  copyText(text: string): Promise<void>;
}> {
  const can = await transport.invoke<{ share?: boolean } | null>("image_actions");
  return {
    openWithApp: (image) => transport.invoke<void>("image_open", { image }),
    reveal: (image) => transport.invoke<void>("image_reveal", { image }),
    ...(can?.share
      ? {
          share: (image: OpenImage, anchor: DOMRect) =>
            transport.invoke<void>("image_share", {
              image,
              anchor: { x: anchor.x, y: anchor.y, width: anchor.width, height: anchor.height },
            }),
        }
      : {}),
    copyImage: ({ width, height, rgba }) =>
      transport.invoke<void>("copy_image", { width, height, rgba: base64Of(rgba) }),
    copyText: (text) => transport.invoke<void>("copy_text", { text }),
  };
}

/** `bytes` in base64, a chunk at a time: a large image overflows one call's arguments. */
function base64Of(bytes: Uint8ClampedArray): string {
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(binary);
}
