import type { CompletionItem, CompletionProvider } from "@adroit-app/chat-core";

/** A tree of files the stories complete `@` paths from, as a host's provider would. */
export const FAKE_FILES = [
  "README.md",
  "package.json",
  "src/main.ts",
  "src/config.ts",
  "src/server/login.ts",
  "src/server/session.ts",
  "src/server/middleware.ts",
  "src/ui/App.tsx",
  "src/ui/Settings.tsx",
  "tests/session.test.ts",
];

/**
 * `@` path completion over `files`, relative to `root`: the entries of the
 * folder written so far whose names start with what follows it, folders
 * first. Answers after `delay` ms unless the query goes stale first.
 */
export function fileProvider(
  files: string[] = FAKE_FILES,
  options: { delay?: number; root?: string } = {},
): CompletionProvider {
  const root = options.root ?? "/work/app";
  return {
    trigger: "@",
    async complete(query, { signal }) {
      if (options.delay) {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, options.delay);
          signal.addEventListener("abort", () => {
            clearTimeout(timer);
            reject(signal.reason);
          });
        });
      }
      const slash = query.lastIndexOf("/");
      const folder = query.slice(0, slash + 1);
      const typed = query.slice(slash + 1).toLowerCase();
      const entries = new Map<string, CompletionItem>();
      for (const file of files) {
        if (!file.startsWith(folder)) continue;
        const rest = file.slice(folder.length);
        const [name, ...below] = rest.split("/");
        if (!name?.toLowerCase().startsWith(typed)) continue;
        const directory = below.length > 0;
        const path = `${folder}${name}${directory ? "/" : ""}`;
        entries.set(path, {
          label: directory ? `${name}/` : name,
          insertText: `@${path}`,
          detail: folder || "./",
          kind: directory ? "directory" : "file",
          ...(directory ? {} : { uri: `file://${root}/${path}` }),
        });
      }
      return [...entries.values()].sort(
        (a, b) =>
          Number(b.kind === "directory") - Number(a.kind === "directory") ||
          a.label.localeCompare(b.label),
      );
    },
  };
}
