import type { CompletionItem, CompletionProvider, ContentBlock } from "@adroit-app/chat-core";

/** What a host such as Adroit holds and lets the user mention: a name and what it shows. */
export interface FakeHeld {
  name: string;
  detail: string;
  /** What it holds, as it would be sent: a session's transcript, a terminal's output. */
  text: string;
}

export const FAKE_SESSIONS: FakeHeld[] = [
  {
    name: "fix-login",
    detail: "Claude Code · 2 h ago",
    text: "User: The login form rejects valid passwords.\nAgent: The hash was compared before trimming; fixed in src/server/login.ts.",
  },
  {
    name: "review-session-store",
    detail: "Codex · yesterday",
    text: "User: Review the session store.\nAgent: Sessions never expire; add a TTL.",
  },
];

export const FAKE_TERMINALS: FakeHeld[] = [
  {
    name: "dev-server",
    detail: "bun run dev",
    text: "$ bun run dev\nListening on http://localhost:3000\nGET /login 500 (TypeError: hash is undefined)",
  },
  {
    name: "tests",
    detail: "bun test --watch",
    text: "$ bun test --watch\n12 pass\n1 fail: session expires after an hour",
  },
];

/** How a fake held provider reads what an accepted item stands for. */
export interface HeldOptions {
  /** How long, in ms, it takes to list. */
  delay?: number;
  /** How long, in ms, it takes to read an item, unless the read is stopped first. */
  readDelay?: number;
  /** The names it cannot read: their read fails as if they were gone. */
  gone?: string[];
}

/**
 * `#` completion of one kind a host holds, answering its prefix (`#s:`,
 * `#t:`), as a provider per kind would in Adroit: each item is written with
 * the prefix and names its `adroit://` URI, and is read, when the prompt is
 * sent, into a `resource` with its text.
 */
export function heldProvider(
  kind: string,
  prefix: string,
  held: FakeHeld[],
  options: HeldOptions = {},
): CompletionProvider {
  return {
    trigger: "#",
    prefix,
    async complete(query, { signal }) {
      if (options.delay) await wait(options.delay, signal);
      const typed = query.toLowerCase();
      return held
        .filter((h) => h.name.toLowerCase().includes(typed))
        .map(
          (h): CompletionItem => ({
            label: h.name,
            insertText: `#${prefix}:${h.name}`,
            detail: h.detail,
            kind,
            uri: `adroit://${kind}/${h.name}`,
          }),
        );
    },
    async resolve(item, { signal }) {
      if (options.readDelay) await wait(options.readDelay, signal);
      const found = held.find((h) => item.uri === `adroit://${kind}/${h.name}`);
      if (!found || options.gone?.includes(found.name)) {
        throw new Error(`the ${kind} ${item.label} is gone`);
      }
      return {
        type: "resource",
        resource: { uri: item.uri as string, mimeType: "text/plain", text: found.text },
      } as ContentBlock;
    },
  };
}

/** Adroit's sessions and terminals, a provider each behind `#`. */
export function heldProviders(options: HeldOptions = {}): CompletionProvider[] {
  return [
    heldProvider("session", "s", FAKE_SESSIONS, options),
    heldProvider("terminal", "t", FAKE_TERMINALS, options),
  ];
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });
}
