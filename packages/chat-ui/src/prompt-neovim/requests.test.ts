import { describe, expect, test } from "vitest";
import type { NeovimRequest } from "./protocol.ts";
import { NeovimRequests } from "./requests.ts";

/** An editor that answers each request a little later, holding what it is typed. */
function slowEditor() {
  let held = "";
  const asked: string[] = [];
  const ask = async (request: NeovimRequest): Promise<unknown> => {
    asked.push(request.op);
    await new Promise((done) => setTimeout(done, 5));
    switch (request.op) {
      case "keys":
        held += request.keys;
        return null;
      case "set":
        held = request.text;
        return null;
      case "close":
        return { text: held };
    }
    return null;
  };
  return { ask, asked };
}

describe("what is asked of Neovim", () => {
  test("is asked in the order it was sent, each once the one before is answered", async () => {
    const editor = slowEditor();
    const requests = new NeovimRequests(editor.ask);

    void requests.send({ op: "keys", editor: "e1", keys: "ab" });
    void requests.send({ op: "set", editor: "e1", text: "x" });
    void requests.send({ op: "keys", editor: "e1", keys: "c" });

    expect(await requests.close("e1")).toBe("xc");
    expect(editor.asked).toEqual(["keys", "set", "keys", "close"]);
  });

  test("goes on past a request Neovim refused", async () => {
    let refuse = true;
    const requests = new NeovimRequests(async (request) => {
      if (refuse) {
        refuse = false;
        throw new Error("refused");
      }
      return request.op === "close" ? { text: "still here" } : null;
    });

    void requests.send({ op: "keys", editor: "e1", keys: "x" });

    expect(await requests.close("e1")).toBe("still here");
  });

  test("answers what Neovim held as it closes, after what was typed", async () => {
    const editor = slowEditor();
    const requests = new NeovimRequests(editor.ask);

    void requests.send({ op: "keys", editor: "e1", keys: "last words" });

    expect(await requests.close("e1")).toBe("last words");
  });
});
