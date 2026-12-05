import { fitWithin } from "@adroit-app/chat-core";

/** Base64 of `bytes`, in chunks a call's arguments can hold. */
export function base64Of(bytes: Uint8Array): string {
  let binary = "";
  for (let at = 0; at < bytes.length; at += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  }
  return btoa(binary);
}

/** The bytes of base64 `data`. */
export function bytesOf(data: string): Uint8Array<ArrayBuffer> {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let at = 0; at < binary.length; at++) bytes[at] = binary.charCodeAt(at);
  return bytes;
}

/**
 * `file` as it is sent: its own bytes when it fits within `max` pixels on
 * its longer side, otherwise drawn smaller, a GIF as PNG since a canvas
 * cannot write GIF.
 */
export async function readImage(
  file: Blob,
  max: number,
): Promise<{ data: string; mimeType: string; size: number }> {
  const bitmap = await createImageBitmap(file);
  const fit = fitWithin(bitmap.width, bitmap.height, max);
  if (!fit.scaled) {
    bitmap.close();
    const bytes = new Uint8Array(await file.arrayBuffer());
    return { data: base64Of(bytes), mimeType: file.type, size: bytes.length };
  }
  const canvas = document.createElement("canvas");
  canvas.width = fit.width;
  canvas.height = fit.height;
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, fit.width, fit.height);
  bitmap.close();
  const mimeType = file.type === "image/gif" ? "image/png" : file.type;
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mimeType, 0.9));
  if (!blob) throw new Error("the image could not be drawn smaller");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return { data: base64Of(bytes), mimeType: blob.type || mimeType, size: bytes.length };
}

/** The image files a drag or a paste carries. */
export function filesOf(transfer: DataTransfer | null): File[] {
  if (!transfer) return [];
  return [...transfer.files];
}

/** Whether a drag carries files at all, which can be told before it is dropped. */
export function dragsFiles(transfer: DataTransfer | null): boolean {
  return transfer?.types.includes("Files") ?? false;
}
