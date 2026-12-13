import {
  type AdroitChat,
  defaultToolRenderer,
  SAFE_MARKDOWN,
  type ToolRenderer,
} from "@adroit-app/chat-ui";
import { MARKDOWN_SAMPLE, SCENARIOS, type Scenario, TOOL_SAMPLE } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, waitFor } from "storybook/test";
import { CHAT_ARG_TYPES, type ChatArgs, frame, labelled, mount } from "./play.ts";

const meta: Meta<ChatArgs> = {
  title: "Chat/Rendering",
  args: { pace: "end", openTools: false, ...SAFE_MARKDOWN },
  argTypes: CHAT_ARG_TYPES,
};
export default meta;

type Story = StoryObj<ChatArgs>;

const theme = (globals: Record<string, unknown>) => (globals.theme === "light" ? "light" : "dark");

/** The same reply under the safe policy and with raw HTML drawn, side by side. */
export const RawHtmlEscapedAndAllowed: Story = {
  name: "Markdown: raw HTML escaped / allowed",
  render: (args, { globals }) =>
    frame(
      labelled(`rawHtml: ${args.rawHtml}`, mount(MARKDOWN_SAMPLE, args, theme(globals))),
      labelled(
        "rawHtml: allow",
        mount(MARKDOWN_SAMPLE, { ...args, rawHtml: "allow" }, theme(globals)),
      ),
    ),
};

/** The reply with raw HTML filtered and formulas read. */
export const FilteredWithMath: Story = {
  name: "Markdown: raw HTML filtered, math on",
  args: { rawHtml: "filter", math: true },
  render: (args, { globals }) => frame(mount(MARKDOWN_SAMPLE, args, theme(globals))),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    await waitFor(() =>
      expect(root().querySelectorAll(".markdown-body blockquote")).toHaveLength(2),
    );
    // A quote, in the prompt or the reply, starts where the text around it does.
    for (const quote of root().querySelectorAll(".markdown-body blockquote")) {
      const body = quote.closest(".markdown-body") as Element;
      expect(quote.getBoundingClientRect().left).toBe(body.getBoundingClientRect().left);
    }
  },
};

/** Every policy loosened: remote images load, so this one is left out of the visual tests. */
export const Loosened: Story = {
  name: "Markdown: everything loosened",
  tags: ["!test"],
  args: { rawHtml: "allow", remoteImages: "load", math: true, htmlEmbed: true },
  render: (args, { globals }) => frame(mount(MARKDOWN_SAMPLE, args, theme(globals))),
};

/**
 * An answer under the safe policy: the diagram drawn, the code coloured. The
 * Chat drawing itself again leaves the answer as it is: a long transcript
 * would otherwise render every message again at each word streamed in.
 */
export const DiagramAndCode: Story = {
  name: "Markdown: a diagram and code",
  render: (args, { globals }) => {
    const answer = SCENARIOS.find((s) => s.id === "diagram-answer") as Scenario;
    return frame(mount(answer, args, theme(globals)));
  },
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    await waitFor(
      () => expect(root().querySelector("pre.preprocessed-mermaid > svg")).not.toBeNull(),
      { timeout: 5000 },
    );

    const viewer = root().querySelector(".message.agent .markdown-viewer") as Element;
    // The first draw ends with each block's copy button: a diagram gets its
    // own back only once it is drawn.
    await waitFor(() =>
      expect(
        [...viewer.querySelectorAll<HTMLElement>("pre")].every(
          (pre) => pre.dataset.copyButtonAdded === "yes",
        ),
      ).toBe(true),
    );
    const changed: string[] = [];
    const changes = new MutationObserver((records) => {
      for (const record of records) changed.push(record.attributeName ?? record.type);
    });
    changes.observe(viewer, { attributes: true, childList: true, subtree: true });
    chat.requestUpdate();
    await chat.updateComplete;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    changes.disconnect();
    expect(changed).toEqual([]);
  },
};

const labelledEdges: Scenario = {
  id: "labelled-edges",
  title: "A diagram with labelled edges",
  description: "A Mermaid flowchart whose edges carry labels.",
  steps: [
    { type: "user", text: "How do the parts talk to each other?" },
    { type: "start" },
    {
      type: "say",
      text: [
        "```mermaid",
        "flowchart LR",
        '  A["contribution registry"]',
        '  B["extension host"]',
        '  C["adroit.git"]',
        '  A <-->|"Adroit Link: work stream"| B',
        '  B <-->|"JSON-RPC over stdio"| C',
        "```",
      ].join("\n"),
    },
    { type: "stop", reason: "end_turn" },
  ],
};

/**
 * An edge label sits on a box of the code block's colour, so the edge stops at its text;
 * the diagram's surface, border and accent are the Chat's.
 */
export const DiagramEdgeLabels: Story = {
  name: "Markdown: a diagram's edge labels",
  render: (args, { globals }) => frame(mount(labelledEdges, args, theme(globals))),
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = () => chat.shadowRoot as ShadowRoot;
    const boxes = () => [
      ...root().querySelectorAll("pre.preprocessed-mermaid .pele-edge-label > rect"),
    ];
    await waitFor(() => expect(boxes()).toHaveLength(2), { timeout: 5000 });
    const block = root().querySelector("pre.preprocessed-mermaid") as Element;
    const panel = getComputedStyle(block).backgroundColor;
    expect(panel).not.toBe("rgba(0, 0, 0, 0)");
    for (const box of boxes()) {
      expect(getComputedStyle(box).fill).toBe(panel);
    }
    const svg = getComputedStyle(root().querySelector("svg.pele") as Element);
    const value = (name: string) => svg.getPropertyValue(name).trim();
    expect({
      surface: value("--pele-surface"),
      border: value("--pele-border"),
      accent: value("--pele-accent"),
    }).toEqual({ surface: value("--panel"), border: value("--text-3"), accent: value("--run") });
  },
};

/** What the reply's blocks looked like each time the page changed while it streamed. */
interface Sample {
  diagramOpen: boolean;
  codeOpen: boolean;
  placeholder: Element | null;
  diagram: Element | null;
  code: Element | null;
  error: boolean;
  coloured: boolean;
}

/** Whether `source` has opened a fence of `language` and not closed it. */
const stillWriting = (source: string, language: string) => {
  const start = source.search(new RegExp(`\`\`\`${language}(?:\n|$)`));
  return start >= 0 && !/\n```(?:\n|$)/.test(source.slice(start));
};

/** The same answer streamed in as an agent writes it: each block drawn once, when complete. */
export const DiagramAndCodeStreamed: Story = {
  name: "Markdown: a diagram and code, streamed",
  args: { pace: "live" },
  render: (args, { globals }) => {
    const answer = SCENARIOS.find((s) => s.id === "diagram-answer") as Scenario;
    return frame(mount(answer, args, theme(globals)));
  },
  play: async ({ canvasElement }) => {
    const chat = canvasElement.querySelector("adroit-chat") as AdroitChat;
    const root = chat.shadowRoot as ShadowRoot;
    const samples: Sample[] = [];
    const sample = () => {
      const view = root.querySelector<HTMLElement & { source: string }>(
        ".message.agent adroit-markdown",
      );
      if (!view) return;
      const source = view.source ?? "";
      const code = view.querySelector("pre:has(> code.language-ts)");
      samples.push({
        diagramOpen: stillWriting(source, "mermaid"),
        codeOpen: stillWriting(source, "ts"),
        placeholder: view.querySelector(".diagram-drawing"),
        diagram: view.querySelector("pre.preprocessed-mermaid"),
        code,
        error: (view.querySelector("pre.preprocessed-mermaid")?.textContent ?? "").includes(
          "Mermaid Error",
        ),
        coloured: code?.querySelector("[class^='hljs-']") != null,
      });
    };
    const observer = new MutationObserver(sample);
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    try {
      await waitFor(() => expect(chat.working).toBe(false), { timeout: 20000 });
      await waitFor(
        () =>
          expect(
            root.querySelector(".message.agent pre.preprocessed-mermaid > svg"),
          ).not.toBeNull(),
        { timeout: 5000 },
      );
      await waitFor(() => expect(root.querySelector(".message.agent code.hljs")).not.toBeNull());
      sample();
    } finally {
      observer.disconnect();
    }

    expect(samples.some((s) => s.diagramOpen)).toBe(true);
    expect(samples.some((s) => s.codeOpen)).toBe(true);
    for (const s of samples) {
      expect(s.error).toBe(false);
      if (s.diagramOpen) {
        expect(s.placeholder).not.toBeNull();
        expect(s.diagram).toBeNull();
      } else {
        expect(s.placeholder).toBeNull();
      }
      if (s.codeOpen) expect(s.coloured).toBe(false);
    }
    // Once complete, a block keeps its node for the rest of the reply.
    const drawnDiagram = samples.findIndex((s) => s.diagram);
    expect(drawnDiagram).toBeGreaterThanOrEqual(0);
    for (const s of samples.slice(drawnDiagram))
      expect(s.diagram).toBe(samples[drawnDiagram]?.diagram);
    const colouredCode = samples.findIndex((s) => s.code && !s.codeOpen);
    expect(colouredCode).toBeGreaterThanOrEqual(0);
    for (const s of samples.slice(colouredCode)) expect(s.code).toBe(samples[colouredCode]?.code);
    // The placeholder stays one node while the diagram's source arrives, so its spinner turns on.
    const placeholders = new Set(samples.filter((s) => s.diagramOpen).map((s) => s.placeholder));
    expect(placeholders.size).toBe(1);
  },
};

/** Tool calls drawn the default way: input by its kind, output plain or JSON. */
export const ToolsByDefault: Story = {
  name: "Tools: default",
  args: { openTools: true },
  render: (args, { globals }) => frame(mount(TOOL_SAMPLE, args, theme(globals))),
};

/** No renderer set, and `defaultToolRenderer` set: the two draw the same. */
export const DefaultRendererSet: Story = {
  name: "Tools: no renderer and the default renderer",
  args: { openTools: true },
  render: (args, { globals }) => {
    const kinds = SCENARIOS.find((s) => s.id === "tool-kinds") as Scenario;
    return frame(
      labelled("No toolRenderer", mount(kinds, args, theme(globals))),
      labelled(
        "toolRenderer: defaultToolRenderer (draws the same)",
        mount(kinds, args, theme(globals), defaultToolRenderer),
      ),
    );
  },
  play: async ({ canvasElement }) => {
    const [unset, set] = [...canvasElement.querySelectorAll("adroit-chat")] as AdroitChat[];
    const transcript = (chat: AdroitChat | undefined) =>
      chat?.shadowRoot?.querySelector(".parts-inner")?.innerHTML ?? "";
    await waitFor(() => expect(unset?.working).toBe(false));
    await waitFor(() => expect(set?.working).toBe(false));
    await Promise.all([unset?.updateComplete, set?.updateComplete]);
    expect(transcript(unset)).toContain('class="fields"');
    expect(transcript(set)).toBe(transcript(unset));
  },
};

/** A bar chart a host might draw a tool's numbers with. */
class DemoChart extends HTMLElement {
  set values(values: number[]) {
    const max = Math.max(...values, 1);
    this.style.cssText = "display:flex;align-items:flex-end;gap:4px;height:64px;padding:4px 0";
    this.replaceChildren(
      ...values.map((v) => {
        const bar = document.createElement("div");
        bar.title = String(v);
        bar.style.cssText = `width:18px;height:${(v / max) * 100}%;background:currentColor;opacity:.7;border-radius:2px`;
        return bar;
      }),
    );
  }
}
if (!customElements.get("demo-chart")) customElements.define("demo-chart", DemoChart);

/** A host's choices: a fetch's output as Markdown, a query as SQL, numbers as a chart. */
const hostRenderer: ToolRenderer = ({ call, outputText }) => {
  if (call.toolKind === "fetch") return { output: { as: "markdown" } };
  if (call.title.includes("query")) return { output: { as: "code", language: "sql" } };
  if (call.title.startsWith("Chart") && outputText) {
    const chart = document.createElement("demo-chart") as DemoChart;
    chart.values = JSON.parse(outputText) as number[];
    return { output: { as: "element", element: chart } };
  }
  return undefined;
};

export const ToolsByHost: Story = {
  name: "Tools: drawn by the host",
  args: { openTools: true },
  render: (args, { globals }) => frame(mount(TOOL_SAMPLE, args, theme(globals), hostRenderer)),
};
