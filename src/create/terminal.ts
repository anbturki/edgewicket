import { createInterface } from "node:readline/promises";
import { UsageError } from "../usage-error.js";

export function print(text: string): void {
  process.stdout.write(`${text}\n`);
}

export interface Choice<Value> {
  readonly value: Value;
  readonly label: string;
}

export interface Terminal {
  /** Asks again until `parse` takes the answer. An empty answer means `fallback`. */
  ask<Value>(
    question: string,
    parse: (text: string) => Value,
    fallback?: string,
  ): Promise<Value>;
  choose<Value>(
    question: string,
    choices: readonly Choice<Value>[],
  ): Promise<Value>;
  confirm(question: string): Promise<boolean>;
  close(): void;
}

export function openTerminal(): Terminal {
  const lines = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  const ended = new AbortController();
  lines.once("close", () => ended.abort());

  async function read(question: string): Promise<string> {
    try {
      const { signal } = ended;
      return (await lines.question(question, { signal })).trim();
    } catch {
      throw new UsageError("\nStopped. No project was made.");
    }
  }

  const ask: Terminal["ask"] = async (question, parse, fallback = "") => {
    const hint = fallback === "" ? "" : ` [${fallback}]`;
    while (true) {
      const answer = await read(`${question}${hint}: `);
      try {
        return parse(answer || fallback);
      } catch (error) {
        if (!(error instanceof UsageError)) throw error;
        print(error.message);
      }
    }
  };

  const choose: Terminal["choose"] = (question, choices) => {
    print(question);
    choices.forEach(({ label }, index) => {
      print(`  ${index + 1}. ${label}`);
    });
    const parse = (text: string) => {
      const choice = choices.find((_, index) => String(index + 1) === text);
      if (choice !== undefined) return choice.value;
      throw new UsageError(`Type a number from 1 to ${choices.length}.`);
    };
    return ask("Number", parse, "1");
  };

  const confirm: Terminal["confirm"] = (question) =>
    choose(question, [
      { value: false, label: "No" },
      { value: true, label: "Yes" },
    ]);

  return { ask, choose, confirm, close: () => lines.close() };
}
