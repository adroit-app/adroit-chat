import type { ContentBlock } from "@adroit-app/chat-core";
import type { AdroitChat } from "@adroit-app/chat-ui";
import { SAFE_MARKDOWN } from "@adroit-app/chat-ui";
import { type FakeAgent, SCENARIOS, type Scenario } from "@adroit-app/fake-agent";
import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, userEvent, waitFor } from "storybook/test";
import { CHAT_ARG_TYPES, type ChatArgs, frame, mount } from "./play.ts";

const meta: Meta<ChatArgs> = {
  title: "Chat/Composer history",
  args: { pace: "end", openTools: false, ...SAFE_MARKDOWN },
  argTypes: CHAT_ARG_TYPES,
};
export default meta;
type Story = StoryObj<ChatArgs>;
const empty = SCENARIOS.find((one) => one.id === "empty") as Scenario;
const first = "First completed prompt 日本語";
const second = "Second completed prompt\n二行目";
const unfinished = "未完了 日本語\n  keep whitespace  \n";
const render: NonNullable<Story["render"]> = (args, { globals }) =>
  frame(mount(empty, args, globals.theme === "light" ? "light" : "dark"));
async function composer(canvas: HTMLElement) {
  const chat = canvas.querySelector("adroit-chat") as AdroitChat;
  await chat.updateComplete;
  const area = chat.shadowRoot?.querySelector("textarea") as HTMLTextAreaElement;
  await waitFor(() => expect(area.disabled).toBe(false));
  area.focus();
  return { chat, area, root: chat.shadowRoot as ShadowRoot };
}
function type(area: HTMLTextAreaElement, text: string) {
  area.focus();
  area.setRangeText(text, area.selectionStart, area.selectionEnd, "end");
  area.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true, data: text }));
}
function sent(chat: AdroitChat): ContentBlock[][] {
  const agent = chat.connection as FakeAgent;
  const original = agent.prompt.bind(agent);
  const prompts: ContentBlock[][] = [];
  agent.prompt = (request) => {
    prompts.push(request.prompt);
    return original(request);
  };
  return prompts;
}
function changesAt(canvas: HTMLElement): string[] {
  const changes: string[] = [];
  canvas.addEventListener("draft-change", (event) =>
    changes.push((event as CustomEvent<{ text: string }>).detail.text),
  );
  return changes;
}
async function seed(chat: AdroitChat) {
  chat.send(first);
  await waitFor(() => expect(chat.shadowRoot?.querySelectorAll(".message.user")).toHaveLength(1));
  await waitFor(() => expect(chat.working).toBe(false));
  chat.send(second);
  await waitFor(() => expect(chat.shadowRoot?.querySelectorAll(".message.user")).toHaveLength(2));
  await waitFor(() => expect(chat.working).toBe(false));
}
export const PublicDraftAndSend: Story = {
  name: "Public draft and send",
  render,
  play: async ({ canvasElement }) => {
    const { chat, area, root } = await composer(canvasElement);
    const changes: { text: string; bubbles: boolean; composed: boolean }[] = [];
    canvasElement.addEventListener("draft-change", (event) => {
      changes.push({
        text: (event as CustomEvent<{ text: string }>).detail.text,
        bubbles: event.bubbles,
        composed: event.composed,
      });
    });
    const prompts = sent(chat);
    chat.draft = unfinished;
    await waitFor(() => expect(area.value).toBe(unfinished));
    expect(chat.draft).toBe(unfinished);
    area.setSelectionRange(area.value.length, area.value.length);
    type(area, "追加");
    await waitFor(() => expect(chat.draft).toBe(`${unfinished}追加`));
    await waitFor(() => expect(changes.at(-1)?.text).toBe(`${unfinished}追加`));
    expect(changes.every((change) => change.bubbles && change.composed)).toBe(true);
    (root.querySelector('.composer-button[aria-label="Send"]') as HTMLButtonElement).click();
    await waitFor(() => expect(prompts).toHaveLength(1));
    expect(prompts[0]).toEqual([{ type: "text", text: `${unfinished}追加` }]);
    await waitFor(() => expect(chat.draft).toBe(""));
    expect(area.value).toBe("");
    await waitFor(() => expect(changes.at(-1)?.text).toBe(""));
  },
};
export const RecallAndOriginalDraft: Story = {
  name: "Recall and original draft",
  render,
  play: async ({ canvasElement }) => {
    const { chat, area } = await composer(canvasElement);
    await seed(chat);
    const prompts = sent(chat);
    const changes = changesAt(canvasElement);
    // A host keymap without recall keys continues to get the default ones.
    chat.keymap = {
      send: ["Ctrl+Enter"],
      newline: ["Enter"],
      stop: ["Ctrl+c"],
    };
    chat.draft = unfinished;
    await chat.updateComplete;
    area.focus();
    for (const [key, expected] of [
      ["p", second],
      ["p", first],
      ["p", first],
      ["n", second],
      ["n", unfinished],
      ["n", unfinished],
    ]) {
      await userEvent.keyboard(`{Control>}${key}{/Control}`);
      expect(chat.draft).toBe(expected);
      expect(area.value).toBe(expected);
      await waitFor(() => expect(changes.at(-1)).toBe(expected));
    }
    await userEvent.keyboard("{Control>}p{/Control}");
    area.setSelectionRange(area.value.length, area.value.length);
    type(area, " edited 日本語");
    const edited = `${second} edited 日本語`;
    await waitFor(() => expect(chat.draft).toBe(edited));
    await userEvent.keyboard("{Control>}p{/Control}");
    expect(chat.draft).toBe(second);
    await userEvent.keyboard("{Control>}n{/Control}");
    expect(chat.draft).toBe(edited);
    chat.keymap = { previousPrompt: ["Alt+ArrowUp"], nextPrompt: ["Alt+ArrowDown"] };
    await userEvent.keyboard("{Alt>}{ArrowUp}{/Alt}");
    expect(chat.draft).toBe(second);
    await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
    expect(chat.draft).toBe(edited);
    expect(prompts).toHaveLength(0);
  },
};
export const CompletionAndComposition: Story = {
  name: "Completion and composition take priority",
  render,
  play: async ({ canvasElement }) => {
    const { chat, area, root } = await composer(canvasElement);
    await seed(chat);
    const prompts = sent(chat);
    const changes = changesAt(canvasElement);
    await (chat.connection as FakeAgent).play([
      {
        type: "update",
        update: {
          sessionUpdate: "available_commands_update",
          availableCommands: [
            { name: "review", description: "Review" },
            { name: "release", description: "Release" },
          ],
        } as never,
      },
    ]);
    chat.draft = "";
    await chat.updateComplete;
    type(area, "/re");
    await waitFor(() => expect(root.querySelectorAll(".commands .command")).toHaveLength(2));
    await userEvent.keyboard("{Control>}n{/Control}");
    expect(area.getAttribute("aria-activedescendant")).toBe("completion-1");
    expect(chat.draft).toBe("/re");
    await userEvent.keyboard("{Control>}p{/Control}");
    expect(area.getAttribute("aria-activedescendant")).toBe("completion-0");
    expect(chat.draft).toBe("/re");
    await userEvent.keyboard("{Enter}");
    expect(chat.draft).toBe("/review ");
    await waitFor(() => expect(changes.at(-1)).toBe("/review "));
    chat.draft = "";
    await chat.updateComplete;
    type(area, "/nomatch");
    await waitFor(() =>
      expect(root.querySelector(".completion-empty")?.textContent).toBe("No matching commands"),
    );
    await userEvent.keyboard("{Control>}p{/Control}");
    await userEvent.keyboard("{Control>}n{/Control}");
    expect(chat.draft).toBe("/nomatch");
    await userEvent.keyboard("{Escape}");
    chat.draft = unfinished;
    await chat.updateComplete;
    area.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true, composed: true, data: "に" }),
    );
    for (const key of ["p", "n"])
      area.dispatchEvent(
        new KeyboardEvent("keydown", {
          key,
          ctrlKey: true,
          isComposing: true,
          bubbles: true,
          composed: true,
          cancelable: true,
        }),
      );
    expect(chat.draft).toBe(unfinished);
    expect(area.value).toBe(unfinished);
    area.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true, composed: true, data: "に" }),
    );
    expect(prompts).toHaveLength(0);
  },
};
/** A send waits on a mention to resolve; the host replaces the draft meanwhile, which cancels that send. */
async function replacedWhileResolving(canvasElement: HTMLElement) {
  const { chat, area, root } = await composer(canvasElement);
  const prompts = sent(chat);
  let release!: (blocks: ContentBlock[]) => void;
  const resource = new Promise<ContentBlock[]>((resolve) => {
    release = resolve;
  });
  let resolving = false;
  chat.completionProviders = [
    {
      trigger: "@",
      complete: () => [
        { label: "owned", insertText: "@owned ", kind: "file", uri: "file:///work/owned" },
      ],
      resolve: () => {
        resolving = true;
        return resource;
      },
    },
  ];
  type(area, "@owned");
  await waitFor(() => expect(root.querySelectorAll(".commands .command")).toHaveLength(1));
  await userEvent.keyboard("{Enter}");
  (root.querySelector('.composer-button[aria-label="Send"]') as HTMLButtonElement).click();
  await waitFor(() => expect(resolving).toBe(true));
  const replacement = "Host restored a newer draft 日本語\nkeep this unsent";
  chat.draft = replacement;
  await waitFor(() => expect(area.value).toBe(replacement));
  release([{ type: "text", text: "OLD_DEFERRED_RESOURCE" }]);
  await resource;
  await chat.updateComplete;
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  expect(prompts).toHaveLength(0);
  expect(root.querySelectorAll(".message.user")).toHaveLength(0);
  expect(chat.draft).toBe(replacement);
  return { chat, root, prompts, replacement };
}

export const HostReplacementDuringResolve: Story = {
  name: "Host replacement cancels a pending send",
  render,
  play: async ({ canvasElement }) => {
    await replacedWhileResolving(canvasElement);
  },
};

/** The host's replacement, kept unsent, is sent as it is when the user sends it. */
export const HostReplacementSent: Story = {
  name: "Host replacement sent afterwards",
  render,
  play: async ({ canvasElement }) => {
    const { chat, root, prompts, replacement } = await replacedWhileResolving(canvasElement);
    (root.querySelector('.composer-button[aria-label="Send"]') as HTMLButtonElement).click();
    await waitFor(() => expect(prompts).toHaveLength(1));
    expect(prompts[0]).toEqual([{ type: "text", text: replacement }]);
    await waitFor(() => expect(chat.draft).toBe(""));
  },
};

export const AcceptedResourceSurvivesRecall: Story = {
  name: "Accepted resource survives recall",
  render,
  play: async ({ canvasElement }) => {
    const { chat, area, root } = await composer(canvasElement);
    await seed(chat);
    const prompts = sent(chat);
    let reads = 0;
    const uri = "file:///work/owned-recall.txt";
    chat.completionProviders = [
      {
        trigger: "@",
        complete: () => [
          { label: "owned-recall.txt", insertText: "@owned-recall.txt", kind: "file", uri },
        ],
        resolve: () => {
          reads++;
          return {
            type: "resource",
            resource: { uri, mimeType: "text/plain", text: "OWNED_RECALLED_RESOURCE 日本語" },
          };
        },
      },
    ];
    chat.draft = "";
    await chat.updateComplete;
    type(area, "Read @owned");
    await waitFor(() => expect(root.querySelectorAll(".commands .command")).toHaveLength(1));
    await userEvent.keyboard("{Enter}");
    const acceptedDraft = "Read @owned-recall.txt ";
    expect(chat.draft).toBe(acceptedDraft);
    await userEvent.keyboard("{Control>}p{/Control}");
    expect(chat.draft).toBe(second);
    await userEvent.keyboard("{Control>}n{/Control}");
    expect(chat.draft).toBe(acceptedDraft);
    expect(prompts).toHaveLength(0);
    (root.querySelector('.composer-button[aria-label="Send"]') as HTMLButtonElement).click();
    await waitFor(() => expect(prompts).toHaveLength(1));
    expect(reads).toBe(1);
    expect(prompts[0]?.map((block) => block.type)).toEqual(["text", "resource"]);
    expect(prompts[0]?.[0]).toEqual({ type: "text", text: acceptedDraft });
    expect(prompts[0]?.[1]).toMatchObject({
      type: "resource",
      resource: { uri, mimeType: "text/plain", text: "OWNED_RECALLED_RESOURCE 日本語" },
    });
    await waitFor(() => expect(chat.draft).toBe(""));
  },
};

export const CustomRecallClosesOldCompletion: Story = {
  name: "Custom recall closes old completion",
  render,
  play: async ({ canvasElement }) => {
    const { chat, area, root } = await composer(canvasElement);
    await seed(chat);
    const prompts = sent(chat);
    chat.keymap = { previousPrompt: ["Alt+p"], nextPrompt: ["Alt+n"] };
    chat.completionProviders = [
      {
        trigger: "@",
        complete: () => [
          {
            label: "stale-file",
            insertText: "@stale-file",
            kind: "file",
            uri: "file:///work/stale-file",
          },
        ],
      },
    ];
    chat.draft = "";
    await chat.updateComplete;
    type(area, "@sta");
    await waitFor(() => expect(root.querySelectorAll(".commands .command")).toHaveLength(1));
    await userEvent.keyboard("{Alt>}p{/Alt}");
    expect(chat.draft).toBe(second);
    await waitFor(() => expect(root.querySelector(".commands")).toBeNull());
    await userEvent.keyboard("{Enter}");
    expect(chat.draft).toBe(`${second}\n`);
    await userEvent.keyboard("{Tab}");
    expect(chat.draft).toBe(`${second}\n`);
    expect(chat.draft).not.toContain("@stale-file");
    expect(prompts).toHaveLength(0);
  },
};
