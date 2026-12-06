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
};

/** Every policy loosened: remote images load, so this one is left out of the visual tests. */
export const Loosened: Story = {
  name: "Markdown: everything loosened",
  tags: ["!test"],
  args: { rawHtml: "allow", remoteImages: "load", math: true, htmlEmbed: true },
  render: (args, { globals }) => frame(mount(MARKDOWN_SAMPLE, args, theme(globals))),
};

/** An answer under the safe policy: the diagram drawn, the code coloured. */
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
