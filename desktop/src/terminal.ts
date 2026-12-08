import { spawn } from "node:child_process";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";

export type TerminalEvents = {
  data: (chunk: string) => void;
  exit: (code: number | null) => void;
};

export type TerminalStart = {
  ok: true;
  cwd: string;
  shell: string;
};

export class TerminalHost {
  private child: ChildProcessWithoutNullStreams | undefined;

  start(cwd: string, events: TerminalEvents): TerminalStart {
    this.stop();
    const target = resolve(cwd);
    const dir = existsSync(target) && statSync(target).isDirectory() ? target : process.cwd();
    const shell = process.platform === "win32" ? "powershell.exe" : process.env["SHELL"] ?? "bash";
    const args = process.platform === "win32" ? ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", "-"] : [];
    const child = spawn(shell, args, { cwd: dir, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    this.child = child;
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdin.on("error", () => undefined);
    child.stdout.on("data", (chunk: string) => events.data(chunk));
    child.stderr.on("data", (chunk: string) => events.data(chunk));
    child.on("error", (error) => events.data(`${error.message}\n`));
    child.on("close", (code) => {
      if (this.child !== child) return;
      this.child = undefined;
      events.exit(code);
    });
    if (process.platform === "win32") {
      child.stdin.write("[Console]::OutputEncoding=[Text.Encoding]::UTF8;$OutputEncoding=[Text.Encoding]::UTF8\n");
    }
    return { ok: true, cwd: dir, shell };
  }

  write(line: string): boolean {
    const child = this.child;
    if (child === undefined) return false;
    if (process.platform === "win32") {
      // PowerShell decodes piped stdin with the system code page, so send the
      // command as ascii base64 and let the shell decode it as UTF-8.
      const encoded = Buffer.from(line, "utf8").toString("base64");
      child.stdin.write(`Invoke-Expression ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encoded}')))\n`);
    } else {
      child.stdin.write(`${line}\n`);
    }
    return true;
  }

  stop(): void {
    const child = this.child;
    this.child = undefined;
    if (child === undefined) return;
    child.stdout.removeAllListeners();
    child.stderr.removeAllListeners();
    child.removeAllListeners("close");
    child.removeAllListeners("error");
    child.stdin.end();
    child.kill();
  }
}