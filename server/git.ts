import { execFile } from "node:child_process";
import { promisify } from "node:util";

const runFile = promisify(execFile);
const GIT_TIMEOUT_MS = 1_500;

export class GitError extends Error {
  constructor(
    message: string,
    readonly exitCode: number | null,
    readonly stderr: string,
  ) {
    super(message);
  }
}

// A git blocked on a hung mount can ignore the kill from execFile's own timeout, and Paseo fails
// agent creation when a hook takes 30 s, so every call also races a deadline of its own.
// Every call also refuses what a repository's own config could make git do on the daemon: run an
// fsmonitor command, or take optional locks that rewrite another repository's index through a link.
// (Content filters are refused where content is hashed: `hash-object --no-filters`.)
const SAFE_GIT_OPTIONS = ["--no-optional-locks", "-c", "core.fsmonitor=false"] as const;
export async function git(cwd: string, args: readonly string[], timeoutMs = GIT_TIMEOUT_MS): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new GitError(`git ${args[0]} gave no answer in ${timeoutMs} ms`, null, "")), timeoutMs);
  });
  try {
    const { stdout } = await Promise.race([
      runFile("git", [...SAFE_GIT_OPTIONS, "-C", cwd, ...args], { timeout: timeoutMs, env: { ...process.env, LC_ALL: "C" }, maxBuffer: 64 * 1024 * 1024 }),
      deadline,
    ]);
    return stdout.trimEnd();
  } catch (error) {
    if (error instanceof GitError) throw error;
    const exitCode: unknown = Reflect.get(Object(error), "code");
    const stderr: unknown = Reflect.get(Object(error), "stderr");
    throw new GitError(
      `git ${args.join(" ")} failed: ${typeof stderr === "string" && stderr.trim() !== "" ? stderr.trim() : String(error)}`,
      typeof exitCode === "number" ? exitCode : null,
      typeof stderr === "string" ? stderr : "",
    );
  } finally {
    clearTimeout(timer);
  }
}
