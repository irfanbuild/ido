// Terminal prompts for the live check. Each question writes its prompt first, then reads one line.
// On a terminal the line is read in raw mode, so the prompt is never redrawn or erased (readline
// with a muted output did that) and hidden input is not echoed. When stdin is a pipe, lines are read
// as they come.

export interface PromptInput {
  isTTY?: boolean;
  setRawMode?(mode: boolean): unknown;
  setEncoding?(encoding: "utf8"): unknown;
  on(event: "data", fn: (chunk: string | Uint8Array) => void): unknown;
  on(event: "end", fn: () => void): unknown;
  off(event: "data", fn: (chunk: string | Uint8Array) => void): unknown;
  off(event: "end", fn: () => void): unknown;
  resume(): unknown;
  pause(): unknown;
}
export interface PromptOutput { write(s: string): unknown }

export class PromptCancelled extends Error {
  constructor() { super("cancelled"); this.name = "PromptCancelled"; }
}

export function createPrompter(input: PromptInput, output: PromptOutput) {
  let pending = ""; // characters read past the end of the last answer
  let ended = false;
  input.setEncoding?.("utf8");
  const raw = input.isTTY === true && typeof input.setRawMode === "function";

  function ask(prompt: string, o: { hidden?: boolean } = {}): Promise<string> {
    output.write(prompt);
    if (raw) input.setRawMode!(true);
    let line = "";
    return new Promise<string>((resolve, reject) => {
      const finish = (err?: Error) => {
        input.off("data", onData);
        input.off("end", onEnd);
        if (raw) input.setRawMode!(false);
        input.pause();
        output.write("\n");
        if (err) reject(err); else resolve(line);
      };
      const take = (): boolean => {
        while (pending.length > 0) {
          const ch = pending[0]!;
          pending = pending.slice(1);
          if (ch === "\r" || ch === "\n") {
            if (ch === "\r" && pending[0] === "\n") pending = pending.slice(1);
            finish();
            return true;
          }
          if (ch === "\u0003") { finish(new PromptCancelled()); return true; } // Ctrl-C
          if (ch === "\u0004" && line === "") { finish(new PromptCancelled()); return true; } // Ctrl-D on an empty line
          if (ch === "\u007f" || ch === "\b") {
            if (line.length > 0) {
              line = [...line].slice(0, -1).join("");
              if (raw && !o.hidden) output.write("\b \b");
            }
            continue;
          }
          if (ch === "\u001b") { pending = pending.replace(/^\[[0-9;]*[A-Za-z~]|^[A-Za-z]/, ""); continue; } // arrow keys and the like
          if (ch < " ") continue;
          line += ch;
          if (raw && !o.hidden) output.write(ch);
        }
        return false;
      };
      const onData = (chunk: string | Uint8Array) => {
        pending += typeof chunk === "string" ? chunk : new TextDecoder().decode(chunk);
        take();
      };
      const onEnd = () => { ended = true; finish(); };
      if (take()) return;
      if (ended) { finish(); return; }
      input.on("data", onData);
      input.on("end", onEnd);
      input.resume();
    });
  }
  return { ask };
}

// Username and password, each asked again (up to `tries` times) while empty, so an empty value
// never reaches Garmin.
export async function askCredentials(ask: (prompt: string, o?: { hidden?: boolean }) => Promise<string>, say: (s: string) => void, tries = 3): Promise<{ username: string; password: string } | null> {
  const nonEmpty = async (prompt: string, what: string, hidden: boolean, trim: boolean): Promise<string | null> => {
    for (let i = 0; i < tries; i += 1) {
      const answer = await ask(prompt, { hidden });
      const value = trim ? answer.trim() : answer;
      if (value) return value;
      say(`The ${what} is empty. Type it and press Enter.`);
    }
    return null;
  };
  const username = await nonEmpty("Garmin username (email): ", "username", false, true);
  if (username === null) return null;
  const password = await nonEmpty("Garmin password (typing is hidden): ", "password", true, false);
  return password === null ? null : { username, password };
}
