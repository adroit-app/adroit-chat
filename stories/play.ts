import "@adroit-app/chat-ui";
import type { AdroitChat, MarkdownPolicy, ToolRenderer } from "@adroit-app/chat-ui";
import { fromV1 } from "@adroit-app/chat-core";
import { FakeAgent, FakeV1Agent, type Scenario, type V1Scenario } from "@adroit-app/fake-agent";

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
  chat.openTools = openTools;
  chat.toolRenderer = toolRenderer;
  chat.style.height = "100%";
  const agent = new FakeAgent({
    pace: pace === "live" ? "live" : "instant",
    whileWorking: scenario.whileWorking ?? "hold",
    ...(scenario.takeIn !== undefined ? { takeIn: scenario.takeIn } : {}),
    ...(scenario.signIn ? { signIn: scenario.signIn } : {}),
    ...(scenario.configOptions ? { configOptions: scenario.configOptions } : {}),
  });
  if (scenario.agent) chat.agent = scenario.agent;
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

/** A frame as tall as the story's canvas, holding what is rendered in it. */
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
