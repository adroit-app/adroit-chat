import { describe, expect, test } from "vitest";
import type { SessionUpdate } from "./acp.ts";
import type { ChatClient, ChatConnection } from "./connection.ts";
import { ChatController } from "./controller.ts";
import { AUTH_REQUIRED } from "./state.ts";

const running = { sessionUpdate: "state_update", state: "running" } as SessionUpdate;
const ended = {
  sessionUpdate: "state_update",
  state: "idle",
  stopReason: "end_turn",
} as SessionUpdate;
const signedOut = {
  sessionUpdate: "state_update",
  state: "idle",
  stopReason: "error",
  error: { code: AUTH_REQUIRED, message: "Authentication required" },
} as SessionUpdate;
const signedOutAgain = { ...signedOut, background: [] } as SessionUpdate;

const chunk = (sessionUpdate: string, messageId: string) =>
  ({ sessionUpdate, messageId, content: { type: "text", text: "Working" } }) as SessionUpdate;
const says = (messageId: string) => chunk("agent_message_chunk", messageId);
const thinks = (messageId: string) => chunk("agent_thought_chunk", messageId);
const runs = (toolCallId: string, status = "in_progress") =>
  ({ sessionUpdate: "tool_call_update", toolCallId, title: "Read", status }) as SessionUpdate;

/**
 * A Chat on an agent that `tell` speaks for, which refuses prompts while
 * `refusing`, and whose history before that is `earlier`.
 */
function shown(earlier?: SessionUpdate[]) {
  let client: ChatClient | undefined;
  const agent = { refusing: false };
  const connection: ChatConnection = {
    sessionId: "s1",
    async prompt({ idempotencyKey }) {
      if (agent.refusing) throw { code: AUTH_REQUIRED, message: "Authentication required" };
      return { messageId: idempotencyKey };
    },
    async cancel() {},
    connect(to) {
      client = to;
      return () => {};
    },
    ...(earlier
      ? {
          earlier: async () => ({
            updates: earlier.map((update) => ({ sessionId: "s1", update })),
            more: false,
          }),
        }
      : {}),
  };
  const chat = new ChatController(connection);
  const tell = (...updates: SessionUpdate[]) => {
    for (const update of updates) client?.sessionUpdate({ sessionId: "s1", update });
  };
  /** Sends `text` and waits until the agent took it in or refused it. */
  const send = async (text: string) => {
    chat.send(text);
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return { chat, agent, tell, send };
}

const prompt = (text: string) => ({ prompt: [{ type: "text", text }] });

describe("the sign-in asked for after a turn failed", () => {
  test.each([
    ["says something", says("m1")],
    ["thinks", thinks("t1")],
    ["uses a tool", runs("c1")],
  ])("is let go once the agent %s in a later turn", (_, work) => {
    const { chat, tell } = shown();
    tell(running, signedOut, running, work);
    expect(chat.state.signIn).toBeNull();
  });

  test("is let go once a later turn asks to use a tool", () => {
    let client: ChatClient | undefined;
    const chat = new ChatController({
      sessionId: "s1",
      prompt: async () => ({ messageId: "u1" }),
      cancel: async () => {},
      connect: (to) => {
        client = to;
        return () => {};
      },
    });
    for (const update of [running, signedOut, running]) {
      client?.sessionUpdate({ sessionId: "s1", update });
    }
    void client?.requestPermission({
      sessionId: "s1",
      title: "Run it?",
      options: [],
      subject: { type: "tool_call", toolCall: { toolCallId: "c1", title: "Run" } },
    } as never);
    expect(chat.state.signIn).toBeNull();
  });

  test("stays when a later turn only begins, which may fail the same way", () => {
    const { chat, tell } = shown();
    tell(running, signedOut, running);
    expect(chat.state.signIn).not.toBeNull();
    tell(signedOut);
    expect(chat.state.signIn).not.toBeNull();
  });

  test("stays for what the failed turn did, told before or after it failed", () => {
    const { chat, tell } = shown();
    tell(running, says("m1"), runs("c1"), signedOut, says("m2"), runs("c1", "failed"));
    expect(chat.state.signIn).not.toBeNull();
    tell(running, runs("c1", "failed"));
    expect(chat.state.signIn).not.toBeNull();
  });

  test("is not asked for again when the same failure is told again", () => {
    const { chat, tell } = shown();
    tell(running, signedOut);
    chat.signedIn();
    tell(signedOutAgain);
    expect(chat.state.signIn).toBeNull();
  });

  test("is not asked for again when a failure whose turn was never told is told again", () => {
    const { chat, tell } = shown();
    tell(signedOut);
    expect(chat.state.signIn).not.toBeNull();
    chat.signedIn();
    tell(signedOutAgain);
    expect(chat.state.signIn).toBeNull();
  });

  test("is asked for again when a later turn fails for want of it", () => {
    const { chat, tell } = shown();
    tell(running, signedOut, running, says("m1"), ended, running, signedOut);
    expect(chat.state.signIn).not.toBeNull();
    chat.signedIn();
    tell(running, signedOut);
    expect(chat.state.signIn).not.toBeNull();
  });
});

describe("the prompt offered to send again", () => {
  test("is none when the agent already has it and works again", async () => {
    const { chat, tell, send } = shown();
    await send("Fix it");
    tell(running, signedOut, running, says("m1"));
    expect(chat.state.signIn).toBeNull();
    expect(chat.state.retry).toBeNull();
  });

  test("is not one the agent worked after, when a later turn fails too", async () => {
    const { chat, tell, send } = shown();
    await send("Fix it");
    tell(running, signedOut, running, says("m1"), signedOut);
    expect(chat.state.signIn).toMatchObject({ retry: null });
  });

  test("is not one a turn already ended on, when a turn of the agent's own fails", async () => {
    const { chat, tell, send } = shown();
    await send("Fix it");
    tell(running, says("m1"), ended, running, signedOut);
    expect(chat.state.signIn).toMatchObject({ retry: null });
  });

  test("is still the one that failed when the turn after it fails too", async () => {
    const { chat, tell, send } = shown();
    await send("Fix it");
    tell(running, signedOut, running, signedOut);
    expect(chat.state.signIn?.retry).toMatchObject(prompt("Fix it"));
  });

  test("stays offered when its failure is told again", async () => {
    const { chat, tell, send } = shown();
    await send("Fix it");
    tell(running, signedOut);
    chat.signedIn();
    tell(signedOutAgain);
    expect(chat.state.retry).toMatchObject(prompt("Fix it"));
  });

  test("is not offered once more after the user let it go", async () => {
    const { chat, tell, send } = shown();
    await send("Fix it");
    tell(running, signedOut);
    chat.signedIn();
    chat.dismissRetry();
    tell(running, signedOut);
    expect(chat.state.signIn).toMatchObject({ retry: null });
  });
});

describe("the sign-in asked for by a prompt the agent refused", () => {
  test("stays whatever the agent did before, or goes on doing in the turn under way", async () => {
    const { chat, agent, tell, send } = shown();
    tell(running, signedOut, running, says("m1"));
    agent.refusing = true;
    await send("Go on");
    tell(says("m2"), runs("c1"), ended);
    expect(chat.state.signIn?.retry).toMatchObject(prompt("Go on"));
  });

  test("leaves the prompt to send again when a later turn lets it go", async () => {
    const { chat, agent, tell, send } = shown();
    agent.refusing = true;
    await send("Go on");
    tell(running, says("m1"));
    expect(chat.state.signIn).toBeNull();
    expect(chat.state.retry).toMatchObject(prompt("Go on"));
  });

  test("keeps the prompt when a turn fails for want of sign-in after it", async () => {
    const { chat, agent, tell, send } = shown();
    await send("Fix it");
    agent.refusing = true;
    await send("Go on");
    tell(running, signedOut);
    expect(chat.state.signIn?.retry).toMatchObject(prompt("Go on"));
    tell(running, says("m1"));
    expect(chat.state.retry).toMatchObject(prompt("Go on"));
  });

  test("keeps the prompt still offered when a turn of the agent's own fails", async () => {
    const { chat, agent, tell, send } = shown();
    agent.refusing = true;
    await send("Go on");
    tell(running, says("m1"), ended, running, signedOut);
    chat.signedIn();
    expect(chat.state.retry).toMatchObject(prompt("Go on"));
  });
});

describe("earlier history read back to", () => {
  test("asks for no sign-in the agent worked after", async () => {
    const { chat, tell } = shown([running, signedOut]);
    tell(running, says("m1"), ended);
    await chat.loadEarlier();
    expect(chat.state.entries.filter((e) => e.kind === "turn")).toHaveLength(2);
    expect(chat.state.signIn).toBeNull();
  });

  test("lets the sign-in go for work begun in it", async () => {
    const { chat, tell } = shown([running, signedOut, running, says("m1")]);
    tell(says("m1"), ended);
    await chat.loadEarlier();
    expect(chat.state.signIn).toBeNull();
  });

  test("brings back no sign-in whose failure is told again after it", async () => {
    const { chat, tell } = shown([running, signedOut]);
    tell(signedOutAgain);
    chat.signedIn();
    tell(signedOutAgain);
    await chat.loadEarlier();
    expect(chat.state.signIn).toBeNull();
  });

  test("leaves a refused prompt to send again", async () => {
    const { chat, agent, tell, send } = shown([running, signedOut, running, says("m0"), ended]);
    tell(running, says("m1"), ended);
    agent.refusing = true;
    await send("Go on");
    await chat.loadEarlier();
    expect(chat.state.signIn?.retry).toMatchObject(prompt("Go on"));
  });
});
