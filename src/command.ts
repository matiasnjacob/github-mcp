import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type CommandResult = {
  command: string;
  args: string[];
  cwd: string;
  stdout: string;
  stderr: string;
};

export async function run(command: string, args: string[], cwd: string): Promise<CommandResult> {
  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      cwd,
      env: process.env,
      maxBuffer: 10 * 1024 * 1024,
    });

    return {
      command,
      args,
      cwd,
      stdout: stdout.trim(),
      stderr: stderr.trim(),
    };
  } catch (error) {
    const detail = error as NodeJS.ErrnoException & { stdout?: string; stderr?: string };
    const stderr = typeof detail.stderr === "string" ? detail.stderr.trim() : "";
    const stdout = typeof detail.stdout === "string" ? detail.stdout.trim() : "";
    const message = stderr || stdout || detail.message || "Command failed";
    throw new Error(`${command} ${args.join(" ")} failed: ${message}`);
  }
}
