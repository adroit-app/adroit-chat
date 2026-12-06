import "@adroit-app/session-start";
import type { AdroitSessionStart, StartAgent, StartChoice } from "@adroit-app/session-start";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, userEvent, waitFor } from "storybook/test";

const meta: Meta = { title: "Session start" };
export default meta;

type Story = StoryObj;

/** The agents the adroit-chat window starts. */
const AGENTS: StartAgent[] = [
  {
    id: "claude",
    label: "Claude Code",
    description: "Your own Claude Code, signed in as it is",
    resume: "Session to continue",
  },
  {
    id: "codex",
    label: "Codex",
    description: "Your own Codex, with your configuration",
    resume: "Thread to continue",
  },
  {
    id: "acp",
    label: "Another ACP agent",
    description: "Any program that speaks ACP",
    command: true,
  },
];

const theme = (globals: Record<string, unknown>) => (globals.theme === "light" ? "light" : "dark");

function form(t: "light" | "dark", started: StartChoice[]): AdroitSessionStart {
  const page = document.createElement("adroit-session-start");
  page.theme = t;
  page.agents = AGENTS;
  page.defaults = { agent: "claude", cwd: "/Users/me/work/adroit-chat" };
  page.pickFolder = async () => "/Users/me/work/acp-adapter";
  page.style.height = "100vh";
  page.addEventListener("start", (e) => started.push((e as CustomEvent<StartChoice>).detail));
  return page;
}

/** As a window opens without a session: the agent, the folder, a session to continue. */
export const Form: Story = {
  render: (_, { globals }) => form(theme(globals), []),
};

/** Choosing an agent that is a command asks for it; Start says what is missing, then starts. */
export const Choosing: Story = {
  render: (_, { globals }) => {
    const started: StartChoice[] = [];
    const page = form(theme(globals), started);
    Object.assign(page, { started });
    return page;
  },
  play: async ({ canvasElement }) => {
    const page = canvasElement.querySelector("adroit-session-start") as AdroitSessionStart & {
      started: StartChoice[];
    };
    await page.updateComplete;
    const root = page.shadowRoot as ShadowRoot;
    const agents = [...root.querySelectorAll<HTMLButtonElement>(".agent")];
    expect(agents.map((a) => a.getAttribute("aria-checked"))).toEqual(["true", "false", "false"]);
    await userEvent.click(root.querySelector(".choose") as HTMLElement);
    await waitFor(() =>
      expect((root.querySelector("input[name=cwd]") as HTMLInputElement).value).toBe(
        "/Users/me/work/acp-adapter",
      ),
    );
    await userEvent.click(agents[2] as HTMLElement);
    await userEvent.click(root.querySelector(".start") as HTMLElement);
    await waitFor(() =>
      expect(root.querySelector(".problem")?.textContent).toBe(
        "Write the command that starts the agent",
      ),
    );
    expect(page.started).toEqual([]);
    await userEvent.type(root.querySelector("input[name=command]") as HTMLElement, "gemini --acp");
    await userEvent.keyboard("{Enter}");
    expect(page.started).toEqual([
      { agent: "acp", cwd: "/Users/me/work/acp-adapter", resume: null, command: "gemini --acp" },
    ]);
  },
};

/** The host could not start the session: the form says why and can be sent again. */
export const Failed: Story = {
  render: (_, { globals }) => {
    const page = form(theme(globals), []);
    page.problem = "/Users/me/work/gone is no folder";
    return page;
  },
};
