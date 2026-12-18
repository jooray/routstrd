import type { ChildProcess } from "child_process";

export const DAEMON_COMMAND = "daemon";

type BunRuntime = {
  isStandaloneExecutable?: boolean;
  main: string;
};

/** Bun's global, or undefined when running on Node. */
const bun = (globalThis as { Bun?: BunRuntime }).Bun;

export const isBun = bun !== undefined;

/** The entry script that is running (`Bun.main`, or Node's `argv[1]`). */
export function mainPath(): string {
  return bun?.main ?? process.argv[1] ?? "";
}

export function isStandaloneExecutable(
  runtime: BunRuntime | undefined = bun,
): boolean {
  if (!runtime) return false;
  return (
    runtime.isStandaloneExecutable === true ||
    runtime.main.startsWith("/$bunfs/")
  );
}

/** Exit code of a child process; a failure to start counts as 1. */
export function exited(child: ChildProcess): Promise<number> {
  return new Promise((resolve) => {
    child.once("error", () => resolve(1));
    child.once("exit", (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
}

type RuntimeExecutable = {
  standalone: boolean;
  execPath: string;
  main: string;
};

export function daemonSpawnCommand(
  args: string[],
  runtime: RuntimeExecutable = {
    standalone: isStandaloneExecutable(),
    execPath: process.execPath,
    main: mainPath(),
  },
): string[] {
  return runtime.standalone
    ? [runtime.execPath, DAEMON_COMMAND, ...args]
    : [runtime.execPath, runtime.main, DAEMON_COMMAND, ...args];
}

export function pm2DaemonArgs(
  runtime: RuntimeExecutable = {
    standalone: isStandaloneExecutable(),
    execPath: process.execPath,
    main: mainPath(),
  },
): string[] {
  const entrypoint = runtime.standalone ? runtime.execPath : runtime.main;
  const interpreter = runtime.standalone ? "none" : runtime.execPath;
  return [
    "start",
    entrypoint,
    "--name",
    "routstrd",
    "--interpreter",
    interpreter,
    "--",
    DAEMON_COMMAND,
  ];
}
