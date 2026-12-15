import { spawn } from "node:child_process";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const defaultTarget = fileURLToPath(new URL("../../target/", import.meta.url));

export function startBackend({ repo, dataDir, binary, env = process.env, onEvent, onConfirm, onFailure }) {
  const executable = binary ?? join(env.CARGO_TARGET_DIR ?? defaultTarget, "debug", "conclave-studio-electron");
  const child = spawn(executable, repo ? ["--repo", resolve(repo)] : [], {
    env: { ...env, CONCLAVE_ELECTRON_DATA_DIR: dataDir },
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stderr = "";
  let failure;
  let closing = false;
  let closePromise;
  let sequence = 0;
  const pending = new Map();

  function fail(error) {
    if (failure) return;
    failure = error;
    for (const request of pending.values()) request.reject(error);
    pending.clear();
    if (!closing) onFailure(error);
  }

  function write(message) {
    if (failure || child.stdin.destroyed) throw failure ?? new Error("Studio’s Rust backend is closed.");
    child.stdin.write(JSON.stringify(message) + "\n");
  }

  function request(method, args = {}) {
    if (pending.size >= 64) return Promise.reject(new Error("Too many Studio operations are in progress."));
    return new Promise((accept, reject) => {
      const id = sequence++;
      write({ type: "request", id, method, args });
      pending.set(id, { accept, reject });
    });
  }

  async function confirm({ id, title, message, button }) {
    let accepted = false;
    try {
      accepted = !closing && await onConfirm({ title, message, button });
    } finally {
      if (!child.stdin.destroyed && !failure) write({ type: "confirm", id, accepted });
    }
  }

  createInterface({ input: child.stdout }).on("line", (line) => {
    try {
      const message = JSON.parse(line);
      switch (message.type) {
        case "event":
          onEvent(message.event, message.payload);
          break;
        case "confirm":
          void confirm(message).catch(fail);
          break;
        case "response": {
          const request = pending.get(message.id);
          pending.delete(message.id);
          if (message.error !== undefined) request?.reject(new Error(message.error));
          else request?.accept(message.value);
          break;
        }
        default:
          throw new Error("Unknown reply from Studio’s Rust backend.");
      }
    } catch (error) {
      fail(error);
    }
  });
  child.stderr.setEncoding("utf8").on("data", (chunk) => {
    stderr = (stderr + chunk).slice(-4000);
  });
  child.stdin.on("error", fail);
  child.on("error", fail);
  const closed = new Promise((done) => child.once("close", (code) => {
    fail(new Error(stderr.trim() || `Studio’s Rust backend exited (${code}).`));
    done();
  }));

  function close() {
    if (closePromise) return closePromise;
    closing = true;
    child.stdin.end();
    const timer = setTimeout(() => child.kill(), 12_000);
    closePromise = closed.finally(() => clearTimeout(timer));
    return closePromise;
  }
  return { request, close };
}
