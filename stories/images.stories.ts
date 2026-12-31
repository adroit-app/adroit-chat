import {
  type AdroitChat,
  type AdroitImageViewer,
  bytesOf,
  type ImageActions,
  type ImageUnread,
  SAFE_MARKDOWN,
} from "@adroit-app/chat-ui";
import type { OpenImage, SessionUpdate } from "@adroit-app/chat-core";
import { SCENARIOS, type Scenario } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, userEvent, waitFor } from "storybook/test";
import { CHAT_ARG_TYPES, type ChatArgs, frame, mount, tokenColour } from "./play.ts";

const meta: Meta<ChatArgs> = {
  title: "Chat/Images",
  args: { pace: "end", openTools: true, ...SAFE_MARKDOWN },
  argTypes: CHAT_ARG_TYPES,
};
export default meta;

type Story = StoryObj<ChatArgs>;

/** A picture drawn for the stories: a gradient with a label, `width` by `height`. */
function picture(width: number, height: number, hue: number, label: string): string {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext("2d") as CanvasRenderingContext2D;
  const fill = g.createLinearGradient(0, 0, width, height);
  fill.addColorStop(0, `hsl(${hue} 70% 55%)`);
  fill.addColorStop(1, `hsl(${(hue + 60) % 360} 70% 35%)`);
  g.fillStyle = fill;
  g.fillRect(0, 0, width, height);
  g.fillStyle = "rgba(255,255,255,0.9)";
  g.font = `${Math.round(height / 6)}px sans-serif`;
  g.fillText(label, width / 12, height / 2);
  return canvas.toDataURL("image/png").split(",")[1] as string;
}

function file(name: string, data: string, type = "image/png"): File {
  return new File([bytesOf(data)], name, { type });
}

const theme = (globals: Record<string, unknown>) => (globals.theme === "light" ? "light" : "dark");

function scenario(id: string): Scenario {
  const found = SCENARIOS.find((s) => s.id === id);
  if (!found) throw new Error(`no scenario ${id}`);
  return found;
}

/** A Chat on an agent that takes images, as Claude Code through acp-adapter does. */
function seeing(s: Scenario, args: ChatArgs, t: "light" | "dark"): AdroitChat {
  const chat = mount(s, args, t);
  Object.assign(chat.connection as object, { promptCapabilities: { image: true } });
  return chat;
}

/** The attaching each Chat's render started, for its play to wait on. */
const attachingOf = new WeakMap<AdroitChat, Promise<void>>();

/** Attaches `files` to `chat` once it is drawn. */
function attachOnce(chat: AdroitChat, files: () => File[]): AdroitChat {
  attachingOf.set(
    chat,
    chat.updateComplete.then(() => chat.attach(files())),
  );
  return chat;
}

/** The Chat in `canvas`, once the images its render attaches are all read. */
async function attached(canvas: HTMLElement): Promise<AdroitChat> {
  const chat = canvas.querySelector("adroit-chat") as AdroitChat;
  await attachingOf.get(chat);
  return chat;
}

function attaching(files: () => File[]): Story {
  return {
    render: (args, { globals }) =>
      frame(attachOnce(seeing(scenario("reply"), args, theme(globals)), files)),
    play: async ({ canvasElement }) => {
      await attached(canvasElement);
    },
  };
}

/** Images attached in the composer, above what is written, each with its name and size. */
export const Attached: Story = {
  ...attaching(() => [
    file("login-screen.png", picture(1200, 800, 210, "Login")),
    file("error-dialog.png", picture(640, 480, 0, "Error")),
  ]),
  play: async ({ canvasElement }) => {
    const chat = await attached(canvasElement);
    expect(chat.attachments).toHaveLength(2);
    const root = chat.shadowRoot as ShadowRoot;
    // Something to send: the images alone are.
    expect(root.querySelector<HTMLButtonElement>(".composer-button.send")?.disabled).toBe(false);
    expect(
      getComputedStyle(root.querySelector(".composer-button.send") as Element).backgroundColor,
    ).toBe(tokenColour(chat, "--text"));
  },
};

/** Backspace in the empty text leaves the images: only their own button takes one off. */
export const AttachedKept: Story = {
  name: "Attached, kept through Backspace",
  ...attaching(() => [
    file("login-screen.png", picture(1200, 800, 210, "Login")),
    file("error-dialog.png", picture(640, 480, 0, "Error")),
  ]),
  play: async ({ canvasElement }) => {
    const chat = await attached(canvasElement);
    expect(chat.attachments).toHaveLength(2);
    const root = chat.shadowRoot as ShadowRoot;
    root.querySelector("textarea")?.focus();
    await userEvent.keyboard("{Backspace}{Backspace}");
    expect(chat.attachments.map((a) => a.name)).toEqual(["login-screen.png", "error-dialog.png"]);
  },
};

/**
 * More images than a row holds: four lie whole, and the fifth says how many
 * more there are, so the composer is never pushed up however many are attached.
 */
export const ManyAttached: Story = {
  name: "Many attached",
  ...attaching(() =>
    Array.from({ length: 20 }, (_, n) =>
      file(`breakpoint-${n + 1}.png`, picture(320, 200, n * 18, `#${n + 1}`)),
    ),
  ),
  play: async ({ canvasElement }) => {
    const chat = await attached(canvasElement);
    const root = chat.shadowRoot as ShadowRoot;
    expect(chat.attachments).toHaveLength(20);
    const tiles = [...root.querySelectorAll(".strip .thumb")];
    expect(tiles).toHaveLength(5);
    const last = tiles[4] as Element;
    expect(last.querySelector(".more")?.textContent).toBe("+16");
    expect(last.querySelector(".thumb-name")?.textContent).toBe("Show all");
    expect(last.querySelector(".thumb-size")?.textContent).toBe("20 images");
    // One row: every tile sits on the first's line.
    const top = (el: Element) => el.getBoundingClientRect().top;
    expect(tiles.every((t) => top(t) === top(tiles[0] as Element))).toBe(true);
  },
};

/** A file that is no image the agent takes is refused, saying why, beside what was attached. */
export const Refused: Story = {
  ...attaching(() => [
    file("notes.pdf", btoa("%PDF-1.7"), "application/pdf"),
    file("diagram.png", picture(800, 600, 140, "Diagram")),
  ]),
  play: async ({ canvasElement }) => {
    const chat = await attached(canvasElement);
    const root = chat.shadowRoot as ShadowRoot;
    await waitFor(() => expect(root.querySelector(".refused")?.textContent).toContain("notes.pdf"));
    expect(chat.attachments.map((a) => a.name)).toEqual(["diagram.png"]);
    // The note sits in the row of tiles as one: as tall as an image's tile, no wider than a few.
    const note = root.querySelector(".refused") as HTMLElement;
    const tile = root.querySelector(".strip .thumb-image") as HTMLElement;
    expect(note.getBoundingClientRect().height).toBe(tile.getBoundingClientRect().height);
    expect(note.getBoundingClientRect().width).toBeLessThanOrEqual(
      4 * tile.getBoundingClientRect().width + 3 * 6,
    );
    expect(note.getAttribute("title")).toContain("PNG, JPEG, GIF or WebP");
  },
};

/** A large image is scaled down to the size the host allows before it is sent. */
export const ScaledDown: Story = {
  name: "Scaled down",
  render: (args, { globals }) => {
    const chat = seeing(scenario("reply"), args, theme(globals));
    chat.imageMaxDimension = 400;
    return frame(attachOnce(chat, () => [file("wide.png", picture(1600, 900, 280, "Wide"))]));
  },
  play: async ({ canvasElement }) => {
    const chat = await attached(canvasElement);
    expect(chat.attachments).toHaveLength(1);
    const [image] = chat.attachments;
    const bitmap = await createImageBitmap(new Blob([bytesOf(image?.data ?? "")]));
    expect([bitmap.width, bitmap.height]).toEqual([400, 225]);
  },
};

/** Files dragged over the Chat: where they go is drawn over it. */
export const Dropping: Story = {
  render: (args, { globals }) => frame(seeing(scenario("reply"), args, theme(globals))),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await chat.updateComplete;
    const root = chat.shadowRoot as ShadowRoot;
    const transfer = new DataTransfer();
    transfer.items.add(file("photo.png", picture(200, 200, 30, "Photo")));
    root
      .querySelector(".chat")
      ?.dispatchEvent(new DragEvent("dragenter", { dataTransfer: transfer, bubbles: true }));
    await waitFor(() => expect(root.querySelector(".drop-target")).not.toBeNull());
    // What lies behind is blurred, so the words over it read.
    const target = root.querySelector(".drop-target") as HTMLElement;
    expect(getComputedStyle(target).backdropFilter).toContain("blur");
  },
};

/**
 * An agent that takes no images: attaching is turned off, and an image dropped
 * on the Chat is not attached; the composer says why, muted, for a moment.
 */
export const NotTaken: Story = {
  name: "Images refused by the agent: dropping says why",
  render: (args, { globals }) => frame(mount(scenario("reply"), args, theme(globals))),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    await waitFor(() => expect(chat.shadowRoot?.querySelector(".message.agent")).not.toBeNull());
    const root = chat.shadowRoot as ShadowRoot;
    const attach = root.querySelector<HTMLButtonElement>(".attach");
    expect(attach?.disabled).toBe(true);
    expect(attach?.title).toBe("The agent takes no images");
    const transfer = new DataTransfer();
    transfer.items.add(file("photo.png", picture(200, 200, 30, "Photo")));
    const area = root.querySelector(".chat") as Element;
    area.dispatchEvent(new DragEvent("dragenter", { dataTransfer: transfer, bubbles: true }));
    await waitFor(() =>
      expect(root.querySelector(".drop-target")?.textContent).toContain(
        "The agent takes no images",
      ),
    );
    area.dispatchEvent(new DragEvent("drop", { dataTransfer: transfer, bubbles: true }));
    await waitFor(() =>
      expect(root.querySelector(".no-images")?.textContent).toBe("This agent takes no images"),
    );
    expect(chat.attachments).toHaveLength(0);
    expect(root.querySelector(".refused")).toBeNull();
  },
};

const SHOT = picture(960, 600, 200, "Screenshot");
const CHART = picture(720, 420, 120, "Chart");
const PLOT = picture(640, 400, 330, "Plot");

/** Images in the conversation: the user's, the agent's, and a tool's, each a thumbnail that opens. */
const conversation: Scenario = {
  id: "images",
  title: "Images in the conversation",
  description: "A prompt with a screenshot, a reply with a chart and a tool that drew a plot.",
  steps: [
    {
      type: "update",
      update: {
        sessionUpdate: "user_message_chunk",
        messageId: "u1",
        content: { type: "text", text: "Why does the login page look like this?" },
      } as SessionUpdate,
    },
    {
      type: "update",
      update: {
        sessionUpdate: "user_message_chunk",
        messageId: "u1",
        content: { type: "image", mimeType: "image/png", data: SHOT },
      } as SessionUpdate,
    },
    { type: "start" },
    {
      type: "tool",
      title: "Plot the response times",
      kind: "execute",
      input: { command: "python plot.py" },
      content: [{ type: "content", content: { type: "image", mimeType: "image/png", data: PLOT } }],
    },
    {
      type: "say",
      text: "The form overflows its card on narrow screens. Here is how wide it gets:",
    },
    {
      type: "update",
      update: {
        sessionUpdate: "agent_message_chunk",
        messageId: "a-chart",
        content: { type: "image", mimeType: "image/png", data: CHART },
      } as SessionUpdate,
    },
    { type: "stop", reason: "end_turn" },
  ],
};

export const InTheConversation: Story = {
  name: "In the conversation",
  render: (args, { globals }) => frame(seeing(conversation, args, theme(globals))),
};

/** The image the Chat shows over itself, inside its viewer. */
function lightboxImage(root: ShadowRoot): HTMLImageElement | null {
  const viewer = root.querySelector(".lightbox adroit-image-viewer");
  return viewer?.shadowRoot?.querySelector<HTMLImageElement>(".canvas img") ?? null;
}

/** What the host was asked to do, as the share menu and the copy button ask it. */
function recording(): ImageActions & { done: string[] } {
  const done: string[] = [];
  return {
    done,
    copyImage: async ({ width, height }) => {
      done.push(`copy image ${width}x${height}`);
    },
    copyText: async (text) => {
      done.push(`copy text ${text}`);
    },
    openWithApp: async () => {
      done.push("open");
    },
    reveal: async () => {
      done.push("reveal");
    },
    share: async () => {
      done.push("share");
    },
    openInWindow: async () => {
      done.push("window");
    },
  };
}

/** Clicks the sent image open in the lightbox, the host leaving it to the Chat. */
async function openLightbox(canvasElement: HTMLElement) {
  const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
  const root = chat.shadowRoot as ShadowRoot;
  const actions = chat.imageActions as ReturnType<typeof recording>;
  const seen: unknown[] = [];
  chat.addEventListener("open-image", (e) => seen.push((e as CustomEvent).detail));
  await waitFor(() => expect(root.querySelector(".message.user .image-thumb")).not.toBeNull());
  await userEvent.click(root.querySelector(".message.user .image-thumb") as HTMLElement);
  expect(seen).toEqual([{ data: SHOT, mimeType: "image/png", source: "message" }]);
  await waitFor(() => expect(lightboxImage(root)?.naturalWidth ?? 0).toBeGreaterThan(0));
  const viewer = root.querySelector(".lightbox adroit-image-viewer") as AdroitImageViewer;
  const inside = viewer.shadowRoot as ShadowRoot;
  const more = () => inside.querySelector("[aria-label=More]") as HTMLElement;
  const items = () => [...inside.querySelectorAll<HTMLElement>(".menu [data-item]")];
  return { root, actions, inside, more, items };
}

const lightboxRender: Story["render"] = (args, { globals }) => {
  const chat = seeing(conversation, args, theme(globals));
  chat.imageActions = recording();
  return frame(chat);
};

/**
 * Unhandled by the host, an image clicked opens over the Chat in the viewer
 * a window shows: fitted, zoomed by the wheel and fitted again.
 */
export const Lightbox: Story = {
  render: lightboxRender,
  play: async ({ canvasElement }) => {
    const { inside } = await openLightbox(canvasElement);
    // Fitted, then zoomed by a turn of the wheel about the pointer.
    const scale = () => inside.querySelector(".scale")?.textContent;
    const fitted = scale();
    const canvas = inside.querySelector(".canvas") as HTMLElement;
    canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: -100, clientX: 200, clientY: 200 }));
    await waitFor(() => expect(scale()).not.toBe(fitted));
    canvas.dispatchEvent(new MouseEvent("dblclick"));
    await waitFor(() => expect(scale()).toBe(fitted));
  },
};

/**
 * The lightbox copies through the host; an image the agent sent has no file,
 * so More holds open, reveal and share, and no path to copy.
 */
export const LightboxMore: Story = {
  name: "Lightbox, More menu",
  render: lightboxRender,
  play: async ({ canvasElement }) => {
    const { actions, inside, more, items } = await openLightbox(canvasElement);
    await userEvent.click(inside.querySelector(".copy") as HTMLElement);
    await waitFor(() => expect(actions.done.at(-1)).toMatch(/^copy image \d+x\d+$/));
    expect(inside.querySelector("[aria-label=Share]")).toBeNull();
    await userEvent.click(more());
    expect(items().map((i) => i.dataset.item)).toEqual(["open", "reveal", "share"]);
    await userEvent.click(items()[1] as HTMLElement);
    expect(actions.done.at(-1)).toBe("reveal");
    await userEvent.click(more());
    await waitFor(() => expect(items()).toHaveLength(3));
  },
};

/** A click outside the menu closes it alone; Escape closes the menu first, then the lightbox. */
export const LightboxClosed: Story = {
  name: "Lightbox, closed with Escape",
  render: lightboxRender,
  play: async ({ canvasElement }) => {
    const { root, inside, more, items } = await openLightbox(canvasElement);
    await userEvent.click(more());
    await waitFor(() => expect(items()).toHaveLength(3));
    await userEvent.click(inside.querySelector(".name") as HTMLElement);
    await waitFor(() => expect(items()).toHaveLength(0));
    expect(root.querySelector(".lightbox")).not.toBeNull();
    await userEvent.click(more());
    await waitFor(() => expect(items()).toHaveLength(3));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(items()).toHaveLength(0));
    expect(root.querySelector(".lightbox")).not.toBeNull();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(root.querySelector(".lightbox")).toBeNull());
  },
};

/** The lightbox moves to a window of its own through the host, and leaves the Chat. */
export const LightboxToWindow: Story = {
  name: "Lightbox, moved to a window",
  render: lightboxRender,
  play: async ({ canvasElement }) => {
    const { root, actions, inside } = await openLightbox(canvasElement);
    await waitFor(() =>
      expect(inside.querySelector("[aria-label='Open in a window']")).not.toBeNull(),
    );
    await userEvent.click(inside.querySelector("[aria-label='Open in a window']") as HTMLElement);
    await waitFor(() => expect(actions.done.at(-1)).toBe("window"));
    await waitFor(() => expect(root.querySelector(".lightbox")).toBeNull());
  },
};

/** Zooms and pans the image of `viewer` with two fingers, then fits it again. */
async function pinch(viewer: AdroitImageViewer): Promise<void> {
  const inside = viewer.shadowRoot as ShadowRoot;
  const canvas = inside.querySelector(".canvas") as HTMLElement;
  const image = () => (inside.querySelector(".canvas img") as HTMLElement).getBoundingClientRect();
  // The browser captures only the pointers it made itself.
  canvas.setPointerCapture = () => {};
  const finger = async (type: string, pointerId: number, x: number, y: number) => {
    const at = { pointerId, pointerType: "touch", clientX: x, clientY: y };
    canvas.dispatchEvent(new PointerEvent(type, { ...at, bubbles: true }));
    await viewer.updateComplete;
  };
  const fit = [...inside.querySelectorAll("button")].find((b) => b.textContent === "Fit");
  const fitted = image();
  await finger("pointerdown", 1, 400, 300);
  await finger("pointerdown", 2, 500, 300);
  expect(image()).toEqual(fitted);
  await finger("pointermove", 1, 350, 340);
  await finger("pointermove", 2, 550, 340);
  // Twice as large, the point between the fingers moved with them from 300 to 340.
  expect(image().width).toBeCloseTo(fitted.width * 2, 1);
  expect(image().left).toBeCloseTo(450 - (450 - fitted.left) * 2, 1);
  expect(image().top).toBeCloseTo(340 - (300 - fitted.top) * 2, 1);
  expect(fit?.classList.contains("on")).toBe(false);

  // A third finger changes nothing, and the one left after a lift pans on from where it is.
  const zoomed = image();
  await finger("pointerdown", 3, 100, 200);
  await finger("pointermove", 3, 300, 400);
  await finger("pointerup", 3, 300, 400);
  await finger("pointerup", 1, 350, 340);
  expect(image()).toEqual(zoomed);
  await finger("pointermove", 2, 560, 345);
  expect(image().width).toBeCloseTo(zoomed.width, 1);
  expect(image().left).toBeCloseTo(zoomed.left + 10, 1);
  expect(image().top).toBeCloseTo(zoomed.top + 5, 1);

  // A finger the system takes away is no longer on the canvas.
  const left = image();
  await finger("pointercancel", 2, 560, 345);
  await finger("pointermove", 2, 700, 500);
  expect(image()).toEqual(left);
  viewer.fit();
  await viewer.updateComplete;
  expect(image()).toEqual(fitted);
}

/**
 * An image on its own, as the window shows one: fitted, with zoom, fit,
 * actual size, copy, and the share menu of an image that has a file.
 */
export const Viewer: Story = {
  render: (_, { globals }) => {
    const viewer = document.createElement("adroit-image-viewer") as AdroitImageViewer;
    viewer.theme = theme(globals);
    viewer.image = {
      data: SHOT,
      mimeType: "image/png",
      name: "login-screen.png",
      path: "/work/shots/login-screen.png",
      source: "markdown",
    };
    viewer.actions = recording();
    viewer.style.height = "100vh";
    return viewer;
  },
  play: async ({ canvasElement }) => {
    const viewer = canvasElement.querySelector("adroit-image-viewer") as AdroitImageViewer;
    const actions = viewer.actions as ReturnType<typeof recording>;
    const inside = viewer.shadowRoot as ShadowRoot;
    const more = () => inside.querySelector("[aria-label=More]") as HTMLElement;
    await waitFor(() => expect(more()).not.toBeNull());
    // Already in a window of its own: nothing to move it to.
    expect(inside.querySelector("[aria-label='Open in a window']")).toBeNull();
    await userEvent.click(more());
    const item = (id: string) => inside.querySelector<HTMLElement>(`.menu [data-item="${id}"]`);
    expect(item("copy-path")).not.toBeNull();
    await userEvent.click(item("copy-path") as HTMLElement);
    expect(actions.done).toEqual(["copy text /work/shots/login-screen.png"]);
    // A click outside the menu, on the image, closes it.
    await userEvent.click(more());
    await waitFor(() => expect(item("share")).not.toBeNull());
    await userEvent.click(inside.querySelector(".canvas") as HTMLElement);
    await waitFor(() => expect(item("share")).toBeNull());
    await pinch(viewer);
    // Left open, for its picture.
    await userEvent.click(more());
    await waitFor(() => expect(item("share")).not.toBeNull());
  },
};

const diagram: Scenario = {
  id: "diagram",
  title: "A diagram in a reply",
  description: "A Mermaid diagram the agent drew in its reply.",
  steps: [
    { type: "user", text: "How does a prompt reach the screen?" },
    { type: "start" },
    {
      type: "say",
      text: [
        "Like this:",
        "",
        "```mermaid",
        "graph LR",
        "  A[Agent] -->|ACP| B[acp-adapter] --> C[chat-core] --> D[chat-ui]",
        "```",
      ].join("\n"),
    },
    { type: "stop", reason: "end_turn" },
  ],
};

/** A diagram clicked opens as an image of its own, SVG in the colours it was drawn in. */
export const DiagramOpened: Story = {
  name: "Diagram, opened",
  render: (args, { globals }) => frame(seeing(diagram, args, theme(globals))),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = chat.shadowRoot as ShadowRoot;
    const seen: Array<{ data: string; mimeType: string; source: string }> = [];
    chat.addEventListener("open-image", (e) => seen.push((e as CustomEvent).detail));
    const svg = () => root.querySelector<SVGSVGElement>("pre.preprocessed-mermaid > svg");
    await waitFor(() => expect(svg()).not.toBeNull(), { timeout: 5000 });
    expect(getComputedStyle(svg() as Element).cursor).toBe("zoom-in");
    await userEvent.click(svg() as Element);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ mimeType: "image/svg+xml", source: "markdown" });
    const markup = new TextDecoder().decode(
      Uint8Array.from(atob(seen[0]?.data ?? ""), (c) => c.charCodeAt(0)),
    );
    expect(markup).not.toContain("var(");
    const shown = () => lightboxImage(root);
    await waitFor(() => expect(shown()?.naturalWidth ?? 0).toBeGreaterThan(0));
  },
};

const svgBlock: Scenario = {
  id: "svg-block",
  title: "An svg block in a reply",
  description:
    "SVG the agent wrote as a fenced block, drawn as an image with a switch to its code.",
  steps: [
    { type: "user", text: "Draw me a sunset." },
    { type: "start" },
    {
      type: "say",
      text: [
        "Here it is:",
        "",
        "```svg",
        '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="160" viewBox="0 0 320 160">',
        '  <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">',
        '    <stop offset="0" stop-color="#1e3a8a"/><stop offset="1" stop-color="#f97316"/>',
        "  </linearGradient></defs>",
        '  <rect width="320" height="160" fill="url(#sky)"/>',
        '  <circle cx="160" cy="112" r="32" fill="#fde047"/>',
        '  <path d="M0 120 L70 80 L130 120 L200 70 L320 128 L320 160 L0 160 Z" fill="#111827"/>',
        "</svg>",
        "```",
      ].join("\n"),
    },
    { type: "stop", reason: "end_turn" },
  ],
};

/** An svg block is drawn as an image. */
export const SvgBlock: Story = {
  name: "SVG block",
  render: (args, { globals }) => frame(seeing(svgBlock, args, theme(globals))),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = chat.shadowRoot as ShadowRoot;
    const image = () => root.querySelector<HTMLImageElement>(".svg-block > .svg-image");
    const code = () => root.querySelector<HTMLElement>(".svg-block > pre");
    await waitFor(() => expect(image()?.naturalWidth ?? 0).toBe(320));
    expect(code()?.offsetParent).toBeNull();
  },
};

/** An svg block switches to its code and back. */
export const SvgBlockCode: Story = {
  name: "SVG block, code shown",
  render: (args, { globals }) => frame(seeing(svgBlock, args, theme(globals))),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = chat.shadowRoot as ShadowRoot;
    const image = () => root.querySelector<HTMLImageElement>(".svg-block > .svg-image");
    const code = () => root.querySelector<HTMLElement>(".svg-block > pre");
    await waitFor(() => expect(image()?.naturalWidth ?? 0).toBe(320));
    expect(code()?.offsetParent).toBeNull();
    const toggle = root.querySelector(".svg-toggle") as HTMLElement;
    await userEvent.click(toggle);
    expect(image()?.offsetParent).toBeNull();
    expect(code()?.offsetParent).not.toBeNull();
    await userEvent.click(toggle);
    expect(image()?.offsetParent).not.toBeNull();
    await userEvent.click(toggle);
    expect(code()?.offsetParent).not.toBeNull();
  },
};

/** An svg block's image opens on its own like any image. */
export const SvgBlockOpened: Story = {
  name: "SVG block, opened",
  render: (args, { globals }) => frame(seeing(svgBlock, args, theme(globals))),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = chat.shadowRoot as ShadowRoot;
    const image = () => root.querySelector<HTMLImageElement>(".svg-block > .svg-image");
    const code = () => root.querySelector<HTMLElement>(".svg-block > pre");
    await waitFor(() => expect(image()?.naturalWidth ?? 0).toBe(320));
    expect(code()?.offsetParent).toBeNull();
    const seen: Array<{ src?: string; source: string }> = [];
    chat.addEventListener("open-image", (e) => seen.push((e as CustomEvent).detail));
    await userEvent.click(image() as HTMLElement);
    expect(seen[0]?.src).toMatch(/^data:image\/svg\+xml;base64,/);
    expect(seen[0]?.source).toBe("markdown");
  },
};

const leftOut: Scenario = {
  id: "left-out-images",
  title: "Images the policy leaves out",
  description:
    "A local image and a web image under the safe policy: each says why it is not shown, and nothing is fetched.",
  steps: [
    { type: "user", text: "Paste the screenshots here." },
    { type: "start" },
    {
      type: "say",
      text: [
        "The light theme:",
        "",
        "![questions light](/tmp/shots/questions-light.png)",
        "",
        "And the build badge: ![build status](https://ci.example.com/badge.svg)",
      ].join("\n"),
    },
    { type: "stop", reason: "end_turn" },
  ],
};

/** An image the policy leaves out says why, and which setting would show it. */
export const LeftOut: Story = {
  name: "Left out",
  render: (args, { globals }) => frame(seeing(leftOut, args, theme(globals))),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = chat.shadowRoot as ShadowRoot;
    await waitFor(() => expect(root.querySelectorAll(".image-left-out")).toHaveLength(2));
    expect(root.querySelector(".image-left-out.local .why")?.textContent).toContain(
      "allow local images",
    );
    expect(root.querySelector(".image-left-out.remote .why")?.textContent).toContain(
      "allow web images",
    );
    expect(root.querySelector('img[src^="https:"]')).toBeNull();
  },
};

const notRead: Scenario = {
  id: "unread-images",
  title: "Images the host did not read",
  description:
    "Local images the policy lets in, which the host did not read: each says the host's reason, and one that the host gave none.",
  steps: [
    { type: "user", text: "Show me the screenshots." },
    { type: "start" },
    {
      type: "say",
      text: [
        "The questions page: ![questions](/tmp/shots/questions.png)",
        "",
        "The wallpaper: ![wallpaper](</Library/Desktop Pictures/wallpaper.png>)",
        "",
        "The whole screen: ![screen](/tmp/shots/screen.png)",
        "",
        "And the icon: ![icon](icons/app.png)",
      ].join("\n"),
    },
    { type: "stop", reason: "end_turn" },
  ],
};

/** A local image the policy lets in but the host did not read says the host's reason, or only that it was not read. */
export const NotRead: Story = {
  name: "Not read",
  render: (args, { globals }) => {
    const chat = seeing(notRead, { ...args, localImages: "inline" }, theme(globals));
    const unread: Record<string, ImageUnread> = {
      "/tmp/shots/questions.png": { why: "missing" },
      "/Library/Desktop Pictures/wallpaper.png": { why: "outside" },
      "/tmp/shots/screen.png": { why: "large", size: 20.5 * 2 ** 20, max: 16 << 20 },
    };
    chat.files = { stat: () => null, read: () => null, unread: (path) => unread[path] ?? null };
    return frame(chat);
  },
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = chat.shadowRoot as ShadowRoot;
    await waitFor(() => expect(root.querySelectorAll(".image-left-out")).toHaveLength(4));
    const why = (kind: string) => root.querySelector(`.image-left-out.${kind} .why`)?.textContent;
    expect(why("missing")).toContain("not found");
    expect(why("outside")).toContain("outside the session's folder");
    expect(why("large")).toContain("20.5 MiB");
    expect(why("unknown")).toBe("The image could not be read");
    expect(root.querySelector(".image-left-out.local")).toBeNull();
  },
};

/** A prompt sent with `count` images, and the agent's reply to it. */
function sentImages(count: number): Scenario {
  const images = Array.from({ length: count }, (_, n) => picture(480, 300, n * 18, `#${n + 1}`));
  return {
    id: `sent-${count}-images`,
    title: `${count} images sent`,
    description: `A prompt sent with ${count} images.`,
    steps: [
      {
        type: "update",
        update: {
          sessionUpdate: "user_message_chunk",
          messageId: "u1",
          content: {
            type: "text",
            text: "These screens changed after the redesign. Check each one.",
          },
        } as SessionUpdate,
      },
      ...images.map((data): Scenario["steps"][number] => ({
        type: "update",
        update: {
          sessionUpdate: "user_message_chunk",
          messageId: "u1",
          content: { type: "image", mimeType: "image/png", data },
        } as SessionUpdate,
      })),
      { type: "start" },
      { type: "say", text: "They all keep the old layout's spacing." },
      { type: "stop", reason: "end_turn" },
    ],
  };
}

/** Five images sent with a prompt lie under its text whole, as tiles of one size. */
export const SentImages: Story = {
  name: "Sent images",
  render: (args, { globals }) => frame(seeing(sentImages(5), args, theme(globals))),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = chat.shadowRoot as ShadowRoot;
    const tiles = () => [...root.querySelectorAll<HTMLElement>(".message.user .prompt-images > *")];
    await waitFor(() => expect(tiles()).toHaveLength(5));
    expect(root.querySelector(".message.user .more")).toBeNull();
    const sizes = new Set(tiles().map((t) => `${t.offsetWidth}x${t.offsetHeight}`));
    expect(sizes.size).toBe(1);
  },
};

/** Twenty images sent with a prompt: four tiles, and a fifth saying how many more. */
export const SentManyImages: Story = {
  name: "Sent many images",
  render: (args, { globals }) => frame(seeing(sentImages(20), args, theme(globals))),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = chat.shadowRoot as ShadowRoot;
    const tiles = () => [...root.querySelectorAll<HTMLElement>(".message.user .prompt-images > *")];
    await waitFor(() => expect(tiles()).toHaveLength(5));
    expect(root.querySelector(".message.user .more")?.textContent).toBe("+16");
  },
};

/** `count` images as the viewer is given them, each named as a screenshot is. */
function screens(count: number): OpenImage[] {
  return Array.from({ length: count }, (_, n) => ({
    data: picture(960, 600, n * 18, `Screen ${n + 1}`),
    mimeType: "image/png",
    name: `screen-${n + 1}.png`,
    source: "message" as const,
  }));
}

/** The viewer given the images its image came with. */
function gallery(images: OpenImage[], shown: number): StoryObj["render"] {
  return (_, { globals }) => {
    const viewer = document.createElement("adroit-image-viewer") as AdroitImageViewer;
    viewer.theme = theme(globals);
    viewer.images = images;
    viewer.image = images[shown] ?? null;
    viewer.closable = true;
    viewer.style.height = "100vh";
    return viewer;
  };
}

/**
 * One of a prompt's images: the viewer says which of them it shows, steps
 * to the one before or after with its buttons or the arrow keys, and lays
 * them all out under the image, the one shown marked.
 */
export const ViewerGallery: Story = {
  name: "Viewer, several images",
  render: gallery(screens(5), 2),
  play: async ({ canvasElement }) => {
    const viewer = canvasElement.querySelector("adroit-image-viewer") as AdroitImageViewer;
    const inside = viewer.shadowRoot as ShadowRoot;
    const count = () => inside.querySelector(".count")?.textContent?.trim();
    const current = () =>
      inside.querySelector(".filmstrip [aria-current=true]")?.getAttribute("title");
    await waitFor(() => expect(count()).toBe("3 / 5"));
    expect(inside.querySelectorAll(".filmstrip button")).toHaveLength(5);
    expect(current()).toBe("screen-3.png");

    await userEvent.click(inside.querySelector(".step.next") as HTMLElement);
    await waitFor(() => expect(count()).toBe("4 / 5"));
    expect(inside.querySelector(".name")?.textContent).toBe("screen-4.png");
    expect(current()).toBe("screen-4.png");

    viewer.focus();
    await userEvent.keyboard("{ArrowRight}");
    await waitFor(() => expect(count()).toBe("5 / 5"));
    expect(inside.querySelector<HTMLButtonElement>(".step.next")?.disabled).toBe(true);
    await userEvent.keyboard("{ArrowRight}");
    expect(count()).toBe("5 / 5");

    await userEvent.click(
      inside.querySelectorAll<HTMLElement>(".filmstrip button")[0] as HTMLElement,
    );
    await waitFor(() => expect(count()).toBe("1 / 5"));
    expect(inside.querySelector<HTMLButtonElement>(".step.prev")?.disabled).toBe(true);
    // Left on the fourth, as it is pictured.
    await userEvent.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}");
    await waitFor(() => expect(count()).toBe("4 / 5"));
    (document.activeElement as HTMLElement | null)?.blur();
  },
};

/** More images than the strip holds: it scrolls, keeping the image shown in its middle and fading its ends. */
export const ViewerGalleryMany: Story = {
  name: "Viewer, many images",
  render: gallery(screens(36), 17),
  play: async ({ canvasElement }) => {
    const viewer = canvasElement.querySelector("adroit-image-viewer") as AdroitImageViewer;
    const inside = viewer.shadowRoot as ShadowRoot;
    await waitFor(() =>
      expect(inside.querySelector(".count")?.textContent?.trim()).toBe("18 / 36"),
    );
    const film = inside.querySelector(".film") as HTMLElement;
    const shown = inside.querySelector(".filmstrip [aria-current=true]") as HTMLElement;
    await waitFor(() => expect(film.classList.contains("left")).toBe(true));
    expect(film.classList.contains("right")).toBe(true);
    const middle = film.getBoundingClientRect();
    const tile = shown.getBoundingClientRect();
    expect(Math.abs(tile.left + tile.width / 2 - (middle.left + middle.width / 2))).toBeLessThan(2);
  },
};

/** The controls of `viewer` drawn now, each by its accessible name. */
function controls(viewer: AdroitImageViewer): Map<string, HTMLElement> {
  const buttons = [
    ...(viewer.shadowRoot as ShadowRoot).querySelectorAll<HTMLElement>("header button, .step"),
  ].filter((b) => b.getClientRects().length > 0);
  return new Map(buttons.map((b) => [b.getAttribute("aria-label") ?? b.textContent.trim(), b]));
}

/** Why a press on the middle of `button` would not reach it, or null when it would. */
function unreachable(viewer: AdroitImageViewer, button: HTMLElement): string | null {
  const box = viewer.getBoundingClientRect();
  const { left, right, top, bottom, width, height } = button.getBoundingClientRect();
  if (left < box.left || right > box.right || top < box.top || bottom > box.bottom) {
    return `at ${Math.round(left)}-${Math.round(right)}, outside ${box.left}-${box.right}`;
  }
  const hit = viewer.shadowRoot?.elementFromPoint(left + width / 2, top + height / 2);
  return hit && button.contains(hit) ? null : `covered by ${hit?.className || hit?.tagName}`;
}

/**
 * As narrow as a phone leaves it, at either size of text, the viewer keeps
 * every control inside it, large enough for a finger: the zoom on a row of
 * its own, copying and the move to a window in the More menu.
 */
export const ViewerNarrow: Story = {
  name: "Viewer, narrow",
  render: (_, { globals }) => {
    const viewer = document.createElement("adroit-image-viewer") as AdroitImageViewer;
    viewer.theme = theme(globals);
    viewer.closable = true;
    viewer.style.height = "640px";
    return viewer;
  },
  play: async ({ canvasElement }) => {
    const viewer = canvasElement.querySelector("adroit-image-viewer") as AdroitImageViewer;
    const all = recording();
    const hosts: Array<[string, ImageActions | null]> = [
      ["no actions", null],
      ["a window only", { openInWindow: all.openInWindow }],
      ["every action", all],
    ];
    const drawn = screens(12).map((image) => ({ ...image, path: `/work/${image.name}` }));
    const failures: string[] = [];
    const show = async (
      width: number,
      scale: number,
      count: number,
      actions: ImageActions | null,
    ) => {
      viewer.style.width = `${width}px`;
      viewer.style.setProperty("--adroit-chat-font-scale", String(scale));
      const images = drawn.slice(0, count);
      viewer.images = images;
      viewer.image = images[count - 1] ?? null;
      viewer.actions = actions;
      await viewer.updateComplete;
    };
    // 320px and 390px screens, less the 36px or 8px a host leaves at either side.
    for (const width of [248, 304, 318, 374]) {
      for (const scale of [1, 1.2]) {
        for (const count of [1, 12]) {
          for (const [host, actions] of hosts) {
            await show(width, scale, count, actions);
            const where = `${width}px at ${scale}, ${count} images, ${host}`;
            const check = (names: string[]) => {
              const shown = controls(viewer);
              for (const name of names) {
                const button = shown.get(name);
                button?.scrollIntoView({ block: "nearest" });
                const why = button ? unreachable(viewer, button) : "not drawn";
                if (why) failures.push(`${where}: ${name} ${why}`);
                const { width: w = 0, height: h = 0 } = button?.getBoundingClientRect() ?? {};
                if (button && Math.min(w, h) < 36) failures.push(`${where}: ${name} ${w}x${h}`);
              }
            };
            check(["Zoom out", "Zoom in", "Fit", "Actual size", "More", "Close"]);
            if (count > 1) check(["The previous image", "The next image"]);
            const more = controls(viewer).get("More");
            if (!more) continue;
            more.click();
            await viewer.updateComplete;
            check([
              "Copy the image",
              ...(actions?.openInWindow ? ["Open in a window"] : []),
              ...(actions?.share
                ? ["Open with the default app", "Show in folder", "Copy path", "Share…"]
                : []),
            ]);
            // Lower than the menu is tall, as the smallest window leaves it: the menu scrolls.
            viewer.style.height = "300px";
            check(["Copy the image", ...(actions?.share ? ["Copy path", "Share…"] : [])]);
            viewer.style.height = "640px";
            more.click();
            await viewer.updateComplete;
          }
        }
      }
    }
    expect(failures.join("\n")).toBe("");

    await show(374, 1, 5, all);
    controls(viewer).get("More")?.click();
    await viewer.updateComplete;
    controls(viewer).get("Copy the image")?.click();
    await waitFor(() => expect(all.done.at(-1)).toBe("copy image 960x600"));
    await waitFor(() => expect(controls(viewer).has("Copy the image")).toBe(false));
    const closed = new Promise((resolve) => viewer.addEventListener("close", resolve));
    controls(viewer).get("More")?.click();
    await viewer.updateComplete;
    controls(viewer).get("Open in a window")?.click();
    await closed;
    await waitFor(() => expect(all.done.at(-1)).toBe("window"));
    // Pictured once what the copy said is gone.
    await waitFor(() => expect(viewer.shadowRoot?.querySelector(".note")).toBeNull(), {
      timeout: 3000,
    });
    (document.activeElement as HTMLElement | null)?.blur();
  },
};

/** Over a Chat as narrow as a phone, the viewer takes nearly all its width, and closes with its button. */
export const LightboxNarrow: Story = {
  name: "Lightbox, narrow",
  render: (args, { globals }) => {
    const chat = seeing(sentImages(5), args, theme(globals));
    chat.imageActions = recording();
    chat.fontScale = 1.2;
    const box = frame(chat);
    box.style.width = "320px";
    return box;
  },
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = chat.shadowRoot as ShadowRoot;
    const tile = () => root.querySelector<HTMLElement>(".message.user .prompt-images .image-thumb");
    const viewer = () => root.querySelector<AdroitImageViewer>(".lightbox adroit-image-viewer");
    const open = async () => {
      await waitFor(() => expect(tile()).not.toBeNull());
      await userEvent.click(tile() as HTMLElement);
      await waitFor(() => expect(viewer()).not.toBeNull());
      await viewer()?.updateComplete;
      return viewer() as AdroitImageViewer;
    };
    const opened = await open();
    expect(opened.getBoundingClientRect().width).toBeGreaterThanOrEqual(300);
    const close = controls(opened).get("Close") as HTMLElement;
    expect(unreachable(opened, close)).toBeNull();
    await userEvent.click(close);
    await waitFor(() => expect(viewer()).toBeNull());
    // Opened again, for its picture.
    await open();
  },
};

/** A tile of a sent prompt opens the viewer on that image, among the prompt's others. */
export const SentImagesOpened: Story = {
  name: "Sent images, one opened",
  render: (args, { globals }) => frame(seeing(sentImages(5), args, theme(globals))),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = chat.shadowRoot as ShadowRoot;
    const tiles = () => [
      ...root.querySelectorAll<HTMLElement>(".message.user .prompt-images .image-thumb"),
    ];
    await waitFor(() => expect(tiles()).toHaveLength(5));
    await userEvent.click(tiles()[3] as HTMLElement);
    const inside = () =>
      (root.querySelector(".lightbox adroit-image-viewer") as AdroitImageViewer | null)?.shadowRoot;
    await waitFor(() =>
      expect(inside()?.querySelector(".count")?.textContent?.trim()).toBe("4 / 5"),
    );
  },
};

/**
 * The last tile of a sent prompt opens every image of it, as the same tiles
 * in rows; one of them opens the viewer, which closes back onto the list.
 */
export const SentImageList: Story = {
  name: "Sent images, all listed",
  render: (args, { globals }) => frame(seeing(sentImages(20), args, theme(globals))),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = chat.shadowRoot as ShadowRoot;
    const list = () => root.querySelector<HTMLElement>(".image-list");
    await waitFor(() => expect(root.querySelector(".message.user .more")).not.toBeNull());
    await userEvent.click(root.querySelector(".message.user .more") as HTMLElement);
    await waitFor(() => expect(list()).not.toBeNull());
    expect(list()?.querySelector("header .name")?.textContent).toBe("20 images");
    expect(list()?.querySelectorAll(".list-image")).toHaveLength(20);

    await userEvent.click(list()?.querySelectorAll<HTMLElement>(".list-image")[6] as HTMLElement);
    const viewer = () => root.querySelector<AdroitImageViewer>(".lightbox adroit-image-viewer");
    await waitFor(() =>
      expect(viewer()?.shadowRoot?.querySelector(".count")?.textContent?.trim()).toBe("7 / 20"),
    );
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(viewer()).toBeNull());
    expect(list()).not.toBeNull();
    await waitFor(() => expect(root.activeElement).toBe(list()));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(list()).toBeNull());
    // Opened again, for its picture.
    await userEvent.click(root.querySelector(".message.user .more") as HTMLElement);
    await waitFor(() => expect(list()).not.toBeNull());
  },
};

/** The images on the next prompt, all listed from the composer's last tile, each taken off from its corner. */
export const AttachedImageList: Story = {
  name: "Attached images, all listed",
  ...attaching(() =>
    Array.from({ length: 20 }, (_, n) =>
      file(`breakpoint-${n + 1}.png`, picture(320, 200, n * 18, `#${n + 1}`)),
    ),
  ),
  play: async ({ canvasElement }) => {
    const chat = await attached(canvasElement);
    const root = chat.shadowRoot as ShadowRoot;
    const list = () => root.querySelector<HTMLElement>(".image-list");
    await userEvent.click(root.querySelector(".strip .more-thumb .thumb-image") as HTMLElement);
    await waitFor(() => expect(list()).not.toBeNull());
    expect(list()?.querySelector("header .name")?.textContent).toBe("20 images attached");
    expect(list()?.querySelectorAll(".list-item")).toHaveLength(20);

    await userEvent.click(list()?.querySelector(".list-remove") as HTMLElement);
    await waitFor(() => expect(chat.attachments).toHaveLength(19));
    expect(list()?.querySelector("header .name")?.textContent).toBe("19 images attached");
    expect(root.querySelector(".strip .more")?.textContent).toBe("+15");
  },
};
