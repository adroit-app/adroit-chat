import type { NeovimLink, NeovimRequest } from "./protocol.ts";

/**
 * What the page asks of Neovim, asked in order: each request once the one
 * before it is answered, so an edit the Chat makes lands after the keys
 * typed before it.
 */
export class NeovimRequests {
  readonly #ask: NeovimLink["ask"];
  #last: Promise<unknown> = Promise.resolve();

  constructor(ask: NeovimLink["ask"]) {
    this.#ask = ask;
  }

  /** Asks `request` after what was asked before; one refused does not stop the rest. */
  send(request: NeovimRequest): Promise<void> {
    return this.#then(async () => {
      try {
        await this.#ask(request);
      } catch (error) {
        console.debug("Neovim did not take", request.op, error);
      }
    });
  }

  /** Closes `editor`, after what was asked before, answering the text it held. */
  close(editor: string): Promise<string> {
    return this.#then(async () => {
      const answer = await this.#ask({ op: "close", editor });
      return textOf(answer);
    });
  }

  #then<T>(next: () => Promise<T>): Promise<T> {
    const done = this.#last.then(next);
    this.#last = done.catch(() => {});
    return done;
  }
}

function textOf(answer: unknown): string {
  if (typeof answer === "object" && answer !== null && "text" in answer) {
    return typeof answer.text === "string" ? answer.text : "";
  }
  return "";
}
