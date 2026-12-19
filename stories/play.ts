import "@adroit-app/chat-ui";
import type { AdroitChat, MarkdownPolicy, ToolRenderer } from "@adroit-app/chat-ui";
import "../crates/adroit-chat-app/ui/head.ts";
import { fromV1 } from "@adroit-app/chat-core";
import { FakeAgent, FakeV1Agent, type Scenario, type V1Scenario } from "@adroit-app/fake-agent";
import type { InputType } from "storybook/internal/types";

/** What every story can be played with: its pace and the Markdown policy. */
export interface ChatArgs extends MarkdownPolicy {
  /** `end` shows where the scenario ends at once; `live` plays it as an agent would. */
  pace: "end" | "live";
  openTools: boolean;
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** A Chat connected to a fake agent playing `scenario`. */
export function mount(
  scenario: Scenario,
  args: ChatArgs,
  theme: "light" | "dark",
  toolRenderer: ToolRenderer | null = null,
): AdroitChat {
  const { pace, openTools, ...markdown } = args;
  const chat = document.createElement("adroit-chat");
  chat.theme = theme;
  chat.markdown = markdown;
  chat.cwd = "/work/app";
  // The host passes the Chat what it started the agent with, as the app does.
  chat.startedWith = scenario.agent ?? null;
  chat.openTools = openTools;
  chat.toolRenderer = toolRenderer;
  chat.style.height = "100%";
  const agent = new FakeAgent({
    pace: pace === "live" ? "live" : "instant",
    whileWorking: scenario.whileWorking ?? "hold",
    ...(scenario.takeIn !== undefined ? { takeIn: scenario.takeIn } : {}),
    ...(scenario.turnFirst ? { turnFirst: true } : {}),
    ...(scenario.signIn ? { signIn: scenario.signIn } : {}),
    ...(scenario.configOptions ? { configOptions: scenario.configOptions } : {}),
    ...(scenario.configRefusals ? { configRefusals: scenario.configRefusals } : {}),
    ...(scenario.delivery ? { delivery: scenario.delivery } : {}),
    ...(scenario.context ? { context: true } : {}),
    ...(scenario.breakdown ? { breakdown: scenario.breakdown } : {}),
    ...(scenario.mcp ? { mcp: scenario.mcp } : {}),
  });
  agent.driver = {
    send: (text) => chat.send(text),
    scrollUp: async () => {
      // The Markdown drawn after each update grows the view; scroll once it has settled.
      await chat.updateComplete;
      await new Promise((resolve) => setTimeout(resolve, 300));
      chat.scrollToStart();
      await nextFrame();
    },
  };
  chat.connection = agent;
  void chat.updateComplete.then(() => agent.play(scenario.steps));
  return chat;
}

/**
 * `chat` under the header the adroit-chat window draws over it, naming the
 * agent as the scenario's host does.
 */
export function headed(chat: AdroitChat, scenario: { agent?: Scenario["agent"] }): HTMLElement {
  const head = document.createElement("adroit-chat-head");
  head.chat = chat;
  head.agent = scenario.agent ?? null;
  head.theme = chat.theme;
  const box = document.createElement("div");
  box.style.cssText = "display:flex;flex-direction:column;min-height:0";
  chat.style.flex = "1";
  chat.style.minHeight = "0";
  box.append(head, chat);
  return box;
}

/** How many times `chat` is drawn from now on, as a function that tells it so far. */
export function redraws(chat: AdroitChat): () => number {
  let count = 0;
  const draw: () => void = Reflect.get(chat, "performUpdate");
  Reflect.set(chat, "performUpdate", function (this: AdroitChat) {
    count++;
    draw.call(this);
  });
  return () => count;
}

/** Whether a count of how long something has run is on anywhere, and so its timer. */
export function counting(): boolean {
  const Elapsed = customElements.get("adroit-elapsed");
  return Elapsed !== undefined && Reflect.get(Elapsed, "ticking") === true;
}

/** Waits `ms` of real time: the stories freeze only the clock the Chat reads. */
export const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The colour the Chat's token `name` (`--run`, `--wait`) resolves to, as computed styles give colours. */
export function tokenColour(chat: AdroitChat, name: string): string {
  const value = getComputedStyle(chat.shadowRoot?.querySelector(".chat") as Element)
    .getPropertyValue(name)
    .trim();
  const probe = document.createElement("span");
  probe.style.color = value;
  document.body.append(probe);
  const colour = getComputedStyle(probe).color;
  probe.remove();
  return colour;
}

/** A frame as tall as the story's canvas, holding what is rendered in it. */
/** The controls of every Chat story: each policy's values offered as choices. */
export const CHAT_ARG_TYPES = {
  pace: choice<ChatArgs["pace"]>()(["end", "live"]),
  openTools: { control: "boolean" },
  rawHtml: choice<MarkdownPolicy["rawHtml"]>()(["escape", "filter", "allow"]),
  remoteImages: choice<MarkdownPolicy["remoteImages"]>()(["block", "load"]),
  localImages: choice<MarkdownPolicy["localImages"]>()(["block", "defer", "inline"]),
  highlight: choice<MarkdownPolicy["highlight"]>()(["off", "common", "all"]),
  math: { control: "boolean" },
  mermaid: { control: "boolean" },
  svg: { control: "boolean" },
  htmlEmbed: { control: "boolean" },
} as const satisfies Record<keyof ChatArgs, InputType>;

/**
 * A radio of every value of `T`. The union lives only in the types, so the
 * values are written out, and the compiler refuses a list that misses one.
 */
function choice<T extends string>() {
  return <const A extends readonly T[]>(options: A & ([T] extends [A[number]] ? unknown : never)) =>
    ({ control: "inline-radio", options }) as const;
}

/** `child` under a caption saying what sets it apart from the Chat beside it. */
export function labelled(caption: string, child: HTMLElement): HTMLElement {
  const box = document.createElement("div");
  box.style.cssText =
    "display:grid;grid-template-rows:auto minmax(0,1fr);min-height:0;background:#888";
  const label = document.createElement("div");
  label.textContent = caption;
  label.style.cssText =
    "padding:4px 10px;font:600 12px/1.4 system-ui,sans-serif;color:#f4f4f5;background:#3f3f46";
  box.append(label, child);
  return box;
}

export function frame(...children: HTMLElement[]): HTMLElement {
  const box = document.createElement("div");
  box.style.cssText = `height:100vh;display:grid;grid-template-columns:repeat(${children.length},minmax(0,1fr));gap:1px;background:#888`;
  box.append(...children);
  return box;
}

/** A Chat connected through `fromV1` to a fake agent speaking ACP v1 playing `scenario`. */
export function mountV1(scenario: V1Scenario, args: ChatArgs, theme: "light" | "dark"): AdroitChat {
  const { pace, openTools, ...markdown } = args;
  const chat = document.createElement("adroit-chat");
  chat.theme = theme;
  chat.markdown = markdown;
  chat.cwd = "/work/app";
  chat.openTools = openTools;
  chat.style.height = "100%";
  const agent = new FakeV1Agent({
    pace: pace === "live" ? "live" : "instant",
    extensions: scenario.extensions,
  });
  agent.driver = { send: (text) => chat.send(text), scrollUp: () => chat.scrollToStart() };
  chat.connection = fromV1(agent);
  void chat.updateComplete.then(() => agent.play(scenario.steps));
  return chat;
}

/**
 * The time a prompt written now shows, as the Chat writes it: hours and
 * minutes in local time, so a story reads the same in any time zone.
 */
export function clockNow(): string {
  const date = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(date.getHours())}:${two(date.getMinutes())}`;
}
