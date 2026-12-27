import { spawn } from "node:child_process";

export interface Outcome {
  readonly succeeded: boolean;
  readonly output: string;
  readonly errors: string;
}

interface Options {
  readonly cwd: string;
  readonly timeoutMs: number;
}

/** It gets no input, so a program that would ask or open a browser does neither. */
export function runProgram(
  command: string,
  args: readonly string[],
  { cwd, timeoutMs }: Options,
): Promise<Outcome> {
  return new Promise((resolve) => {
    const program = spawn(command, args, {
      cwd,
      timeout: timeoutMs,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    let errors = "";
    program.stdout.setEncoding("utf8").on("data", (text) => {
      output += text;
    });
    program.stderr.setEncoding("utf8").on("data", (text) => {
      errors += text;
    });
    program.on("error", ({ message }) => {
      resolve({ succeeded: false, output, errors: message });
    });
    program.on("close", (code) => {
      resolve({ succeeded: code === 0, output, errors });
    });
  });
}
