import { describe, expect, test } from "vitest";
import type { McpChange, McpServer } from "./connection.ts";
import { ChatController } from "./controller.ts";
import { isMcpCommand, isSignInPage, mcpSettles } from "./mcp.ts";

const server = (name: string, status: McpServer["status"]): McpServer => ({ name, status });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A controller whose connection lists `servers` and makes each change as `answer` says. */
function managing(
  servers: McpServer[],
  answer: (server: string, change: McpChange) => Promise<{ signInUrl?: string }> = async () => ({}),
) {
  const changes: Array<[string, McpChange]> = [];
  let listed = 0;
  const now = { servers };
  const chat = new ChatController({
    sessionId: "s1",
    prompt: () => new Promise(() => {}),
    cancel: async () => {},
    connect: () => () => {},
    mcp: {
      list: async () => {
        listed++;
        return now.servers;
      },
      change: (name, change) => {
        changes.push([name, change]);
        return answer(name, change);
      },
    },
  });
  return { chat, changes, now, listed: () => listed };
}

describe("the command", () => {
  test("is /mcp and nothing else", () => {
    expect(isMcpCommand(" /mcp \n")).toBe(true);
    expect(isMcpCommand("/mcp list")).toBe(false);
    expect(isMcpCommand("/mcps")).toBe(false);
  });
});

describe("the agent's MCP servers", () => {
  test("are read from the agent", async () => {
    const { chat } = managing([server("docs", "connected")]);
    expect(chat.canManageMcp).toBe(true);
    expect(chat.state.mcp).toBeNull();
    chat.readMcp();
    expect(chat.state.mcp).toMatchObject({ reading: true, servers: null });
    await settle();
    expect(chat.state.mcp).toMatchObject({
      reading: false,
      servers: [{ name: "docs", status: "connected" }],
    });
  });

  test("are asked of no connection that cannot tell them", () => {
    const chat = new ChatController({
      sessionId: "s1",
      prompt: () => new Promise(() => {}),
      cancel: async () => {},
      connect: () => () => {},
    });
    expect(chat.canManageMcp).toBe(false);
    chat.readMcp();
    expect(chat.state.mcp).toBeNull();
  });

  test("are read again once one was changed", async () => {
    const { chat, changes, now } = managing([server("docs", "connected")]);
    chat.readMcp();
    await settle();
    now.servers = [server("docs", "disabled")];
    chat.changeMcp("docs", { action: "disable" });
    expect(chat.state.mcp?.changing).toEqual({ server: "docs", action: "disable" });
    await settle();
    expect(changes).toEqual([["docs", { action: "disable" }]]);
    expect(chat.state.mcp).toMatchObject({
      changing: null,
      servers: [{ name: "docs", status: "disabled" }],
    });
  });

  test("are read anew when a reading from before the change ends after it", async () => {
    const readings: Array<(servers: McpServer[]) => void> = [];
    const chat = new ChatController({
      sessionId: "s1",
      prompt: () => new Promise(() => {}),
      cancel: async () => {},
      connect: () => () => {},
      mcp: {
        list: () => new Promise((resolve) => readings.push(resolve)),
        change: async () => ({}),
      },
    });
    chat.readMcp();
    chat.changeMcp("docs", { action: "disable" });
    await settle();
    readings[0]?.([server("docs", "connected")]);
    await settle();
    expect(chat.state.mcp).toMatchObject({ reading: true, servers: null });
    readings[1]?.([server("docs", "disabled")]);
    await settle();
    expect(chat.state.mcp).toMatchObject({
      reading: false,
      servers: [{ name: "docs", status: "disabled" }],
    });
    expect(readings).toHaveLength(2);
  });

  test("are changed one at a time", async () => {
    const { chat, changes } = managing([server("docs", "connected")]);
    chat.changeMcp("docs", { action: "disable" });
    chat.changeMcp("web", { action: "disable" });
    await settle();
    expect(changes).toHaveLength(1);
  });

  test("say why a change was not made, and how they stand after it", async () => {
    const { chat, listed } = managing([server("docs", "failed")], () =>
      Promise.reject({ code: -32603, message: "Internal error", data: "ENOENT" }),
    );
    chat.changeMcp("docs", { action: "reconnect" });
    await settle();
    expect(chat.state.mcp).toMatchObject({
      changing: null,
      failed: { server: "docs", error: { summary: "ENOENT" } },
    });
    expect(listed()).toBe(1);
  });
});

describe("a sign-in", () => {
  const url = "https://example.com/authorize";
  const signingIn = async () => {
    const managed = managing([server("docs", "needs_sign_in")], async (_, { action }) =>
      action === "sign_in" ? { signInUrl: url } : {},
    );
    managed.chat.changeMcp("docs", { action: "sign_in" });
    await settle();
    return managed;
  };

  test("waits at its page until its server connects", async () => {
    const { chat, now } = await signingIn();
    expect(chat.state.mcp?.signIns).toEqual([{ server: "docs", url }]);
    expect(mcpSettles(chat.state.mcp)).toBe(true);
    now.servers = [server("docs", "connected")];
    chat.readMcp();
    await settle();
    expect(chat.state.mcp?.signIns).toEqual([]);
    expect(mcpSettles(chat.state.mcp)).toBe(false);
  });

  test("goes on past another server's change, and past an address handed over", async () => {
    const { chat } = await signingIn();
    chat.changeMcp("web", { action: "disable" });
    await settle();
    chat.changeMcp("docs", { action: "finish_sign_in", callbackUrl: "http://localhost/?code=c" });
    await settle();
    expect(chat.state.mcp?.signIns).toEqual([{ server: "docs", url }]);
  });

  test("goes on while another server is signed in to, and ends alone", async () => {
    const both = [server("docs", "needs_sign_in"), server("web", "needs_sign_in")];
    const { chat, now } = managing(both, async (name) => ({ signInUrl: `${url}?${name}` }));
    chat.changeMcp("docs", { action: "sign_in" });
    await settle();
    chat.changeMcp("web", { action: "sign_in" });
    await settle();
    expect(chat.state.mcp?.signIns).toEqual([
      { server: "docs", url: `${url}?docs` },
      { server: "web", url: `${url}?web` },
    ]);
    now.servers = [server("docs", "needs_sign_in"), server("web", "connected")];
    chat.readMcp();
    await settle();
    expect(chat.state.mcp?.signIns).toEqual([{ server: "docs", url: `${url}?docs` }]);
  });

  test("goes on at its new page when it is started again", async () => {
    let started = 0;
    const { chat } = managing([server("docs", "needs_sign_in")], async () => ({
      signInUrl: `${url}?${++started}`,
    }));
    chat.changeMcp("docs", { action: "sign_in" });
    await settle();
    chat.changeMcp("docs", { action: "sign_in" });
    await settle();
    expect(chat.state.mcp?.signIns).toEqual([{ server: "docs", url: `${url}?2` }]);
  });

  test("is let go of when its server is changed otherwise", async () => {
    const { chat } = await signingIn();
    chat.changeMcp("docs", { action: "disable" });
    await settle();
    expect(chat.state.mcp?.signIns).toEqual([]);
  });

  test("opens a web page and nothing else", () => {
    expect(isSignInPage(url)).toBe(true);
    expect(isSignInPage("http://127.0.0.1:1/authorize")).toBe(true);
    expect(isSignInPage("javascript:alert(1)")).toBe(false);
    expect(isSignInPage("file:///etc/passwd")).toBe(false);
    expect(isSignInPage("not a url")).toBe(false);
  });
});

test("a connecting server is about to stand otherwise", () => {
  const at = (status: McpServer["status"]) =>
    mcpSettles({
      reading: false,
      servers: [server("docs", status)],
      error: null,
      changing: null,
      failed: null,
      signIns: [],
    });
  expect(at("connecting")).toBe(true);
  expect(at("failed")).toBe(false);
});
