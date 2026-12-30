import { EventEmitter } from "node:events";
import { askCredentials, createPrompter, PromptCancelled } from "../prompt.ts";

class FakeInput extends EventEmitter {
  isTTY: boolean;
  rawModes: boolean[] = [];
  constructor(tty: boolean) { super(); this.isTTY = tty; }
  setRawMode(m: boolean) { this.rawModes.push(m); }
  resume() {}
  pause() {}
  type(s: string) { this.emit("data", s); }
}
function setup(tty = true) {
  const input = new FakeInput(tty);
  let out = "";
  const p = createPrompter(input, { write: (s: string) => { out += s; } });
  return { input, p, out: () => out };
}

describe("createPrompter on a terminal", () => {
  it("shows the prompt before any input is typed and echoes visible input", async () => {
    const { input, p, out } = setup();
    const answer = p.ask("Garmin username (email): ");
    expect(out()).toBe("Garmin username (email): ");
    input.type("me@x.invalid\r");
    expect(await answer).toBe("me@x.invalid");
    expect(out()).toBe("Garmin username (email): me@x.invalid\n");
    expect(input.rawModes).toEqual([true, false]);
  });
  it("never echoes hidden input, and the prompt stays", async () => {
    const { input, p, out } = setup();
    const answer = p.ask("Garmin password (typing is hidden): ", { hidden: true });
    input.type("pw-SENTINEL");
    input.type("\r");
    expect(await answer).toBe("pw-SENTINEL");
    expect(out()).toBe("Garmin password (typing is hidden): \n");
  });
  it("handles backspace and ignores arrow keys", async () => {
    const { input, p } = setup();
    const answer = p.ask("> ", { hidden: true });
    input.type("abx\u007fc\u001b[Dd\n");
    expect(await answer).toBe("abcd");
  });
  it("Ctrl-C cancels and restores the terminal", async () => {
    const { input, p } = setup();
    const answer = p.ask("> ", { hidden: true });
    input.type("ab\u0003");
    await expect(answer).rejects.toBeInstanceOf(PromptCancelled);
    expect(input.rawModes).toEqual([true, false]);
  });
});

describe("createPrompter on a pipe", () => {
  it("keeps the rest of a chunk for the next question", async () => {
    const { input, p, out } = setup(false);
    const first = p.ask("u: ");
    input.type("user@x.invalid\npass word\n");
    expect(await first).toBe("user@x.invalid");
    expect(await p.ask("p: ", { hidden: true })).toBe("pass word");
    expect(out()).toBe("u: \np: \n");
    expect(input.rawModes).toEqual([]);
  });
  it("returns what was read when the input ends", async () => {
    const { input, p } = setup(false);
    const answer = p.ask("u: ");
    input.type("partial");
    input.emit("end");
    expect(await answer).toBe("partial");
  });
});

describe("askCredentials", () => {
  const scripted = (answers: string[]) => {
    const asked: string[] = [];
    return { asked, ask: async (q: string) => { asked.push(q); return answers.shift() ?? ""; } };
  };
  it("asks for the username first, then the password", async () => {
    const s = scripted(["  me@x.invalid ", " pw "]);
    expect(await askCredentials(s.ask, () => {})).toEqual({ username: "me@x.invalid", password: " pw " });
    expect(s.asked).toEqual(["Garmin username (email): ", "Garmin password (typing is hidden): "]);
  });
  it("asks again for an empty username and never returns it", async () => {
    const said: string[] = [];
    const s = scripted(["", "   ", "me@x.invalid", "pw"]);
    expect(await askCredentials(s.ask, (m) => said.push(m))).toEqual({ username: "me@x.invalid", password: "pw" });
    expect(said).toEqual(["The username is empty. Type it and press Enter.", "The username is empty. Type it and press Enter."]);
  });
  it("gives up after three empty answers", async () => {
    expect(await askCredentials(scripted(["", "", ""]).ask, () => {})).toBeNull();
    expect(await askCredentials(scripted(["me@x.invalid", "", "", ""]).ask, () => {})).toBeNull();
  });
});
