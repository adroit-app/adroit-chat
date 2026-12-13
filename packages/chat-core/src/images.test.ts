import { describe, expect, test } from "vitest";
import {
  fitWithin,
  formatBytes,
  IMAGE_TYPES,
  imageBytes,
  imageFile,
  imageRefusal,
  imagesOf,
} from "./images.ts";

describe("which files are attached as images", () => {
  test("PNG, JPEG, GIF and WebP are", () => {
    for (const type of ["image/png", "image/jpeg", "image/gif", "image/webp"]) {
      expect(imageRefusal({ name: "a", type, size: 10 })).toBeNull();
    }
    expect(IMAGE_TYPES).toHaveLength(4);
  });

  test("anything else is refused, saying what it was", () => {
    expect(imageRefusal({ name: "notes.pdf", type: "application/pdf", size: 10 })).toBe(
      "notes.pdf is not an image the agent can take: PNG, JPEG, GIF or WebP",
    );
    expect(imageRefusal({ name: "icon.svg", type: "image/svg+xml", size: 10 })).not.toBeNull();
  });

  test("an empty file is refused", () => {
    expect(imageRefusal({ name: "a.png", type: "image/png", size: 0 })).toBe("a.png is empty");
  });
});

describe("fitWithin", () => {
  test("an image within the size is kept as it is", () => {
    expect(fitWithin(800, 600, 1568)).toEqual({ width: 800, height: 600, scaled: false });
  });

  test("a larger one is scaled down by its longer side, keeping its shape", () => {
    expect(fitWithin(4000, 3000, 1568)).toEqual({ width: 1568, height: 1176, scaled: true });
    expect(fitWithin(1000, 3000, 1500)).toEqual({ width: 500, height: 1500, scaled: true });
  });
});

describe("formatBytes", () => {
  test("says a size the way a file list does", () => {
    expect(formatBytes(900)).toBe("900 B");
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(1536 * 1024)).toBe("1.5 MB");
  });
});

describe("imagesOf", () => {
  test("finds the images in content an agent sent", () => {
    expect(
      imagesOf([
        { type: "text", text: "a" },
        { type: "image", mimeType: "image/png", data: "AAA" },
        { type: "content", content: { type: "image", mimeType: "image/jpeg", data: "BBB" } },
      ] as never),
    ).toEqual([
      { mimeType: "image/png", data: "AAA" },
      { mimeType: "image/jpeg", data: "BBB" },
    ]);
  });
});

describe("imageBytes", () => {
  test("an image's own data, in its type or PNG", () => {
    expect(imageBytes({ data: "AQID", mimeType: "image/jpeg", source: "message" })).toEqual({
      data: "AQID",
      mimeType: "image/jpeg",
    });
    expect(imageBytes({ data: "AQID", source: "message" })).toEqual({
      data: "AQID",
      mimeType: "image/png",
    });
  });

  test("the data of a data: URL, in the type it names", () => {
    expect(imageBytes({ src: "data:image/webp;base64,AQID", source: "markdown" })).toEqual({
      data: "AQID",
      mimeType: "image/webp",
    });
  });

  test("none for an image shown by its address or only its path", () => {
    expect(imageBytes({ src: "https://example.com/a.png", source: "markdown" })).toBeNull();
    expect(imageBytes({ path: "/work/a.png", source: "markdown" })).toBeNull();
    expect(imageBytes({ src: "data:image/svg+xml,<svg/>", source: "markdown" })).toBeNull();
  });
});

describe("imageFile", () => {
  test("a file of the image's bytes, named as it is", async () => {
    const file = imageFile({
      data: "AQID",
      mimeType: "image/jpeg",
      name: "shots/login.jpg",
      source: "message",
    });
    expect(file?.name).toBe("login.jpg");
    expect(file?.type).toBe("image/jpeg");
    expect([...new Uint8Array((await file?.arrayBuffer()) ?? new ArrayBuffer(0))]).toEqual([
      1, 2, 3,
    ]);
  });

  test("a name of its type's extension when the image has none of its own", () => {
    expect(imageFile({ data: "AQID", mimeType: "image/webp", source: "message" })?.name).toBe(
      "image.webp",
    );
    expect(
      imageFile({ src: "data:image/gif;base64,AQID", name: "diagram", source: "markdown" })?.name,
    ).toBe("diagram.gif");
  });

  test("its type's extension added when its name has another's", () => {
    expect(
      imageFile({ data: "AQID", mimeType: "image/png", name: "anim.gif", source: "attachment" })
        ?.name,
    ).toBe("anim.gif.png");
    expect(
      imageFile({ data: "AQID", mimeType: "image/jpeg", name: "photo.JPEG", source: "message" })
        ?.name,
    ).toBe("photo.JPEG");
  });

  test("none for an image without bytes", () => {
    expect(imageFile({ src: "https://example.com/a.png", source: "markdown" })).toBeNull();
  });
});
