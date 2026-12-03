// Local test harness: each session owns a separate Chromium process and profile.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

export { sleep };

export function createBrowserSession(profile, {
  flags = [], timeout = 30_000, interval = 100, checkServer = () => {}, onEvent = () => {},
} = {}) {
  let chrome, socket, failure;
  let id = 0;
  let closing = false;
  const pending = new Map();
  const errors = [], consoleMessages = [], browserLogs = [];
  const connected = () => socket?.readyState === WebSocket.OPEN;

  function disconnect(error) {
    if (!closing) failure ??= error;
    for (const { reject, timer } of pending.values()) {
      clearTimeout(timer);
      reject(error);
    }
    pending.clear();
  }

  async function waitFor(check, label, limit = timeout) {
    const deadline = Date.now() + limit;
    while (Date.now() < deadline) {
      if (failure) throw failure;
      checkServer();
      try {
        if (await check()) return;
      } catch (error) {
        // A read-only probe can race a navigation; other errors must surface.
        if (error.code !== -32000 || error.message !== "Inspected target navigated or closed") throw error;
      }
      await sleep(interval);
    }
    throw new Error(`Timed out: ${label}`);
  }

  function send(method, params = {}, limit = 10_000) {
    if (!connected()) return Promise.reject(failure ?? new Error(`CDP disconnected: ${method}`));
    const key = ++id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(key); reject(new Error(`CDP timeout: ${method}`)); }, limit);
      pending.set(key, { resolve, reject, timer });
      try { socket.send(JSON.stringify({ id: key, method, params })); }
      catch (error) { clearTimeout(timer); pending.delete(key); reject(error); }
    });
  }

  async function evaluate(expression) {
    const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  }

  function receive({ data }) {
    const message = JSON.parse(data);
    if (!message.id) {
      if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails);
      else if (message.method === "Runtime.consoleAPICalled") consoleMessages.push(message.params);
      else if (message.method === "Log.entryAdded") browserLogs.push(message.params.entry);
      else onEvent(message.method, message.params);
      return;
    }
    const task = pending.get(message.id);
    if (!task) return;
    clearTimeout(task.timer);
    pending.delete(message.id);
    if (message.error) task.reject(Object.assign(new Error(message.error.message), { code: message.error.code }));
    else task.resolve(message.result);
  }

  async function open() {
    const chromePath = process.env.CHROME_PATH || [
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
      "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
      "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    ].find(existsSync);
    assert.ok(chromePath, "Set CHROME_PATH to a Chrome/Chromium executable.");
    assert.equal(typeof WebSocket, "function", "Browser checks require Node 22+.");
    chrome = spawn(chromePath, ["--headless=new", "--remote-debugging-port=0", "--no-first-run",
      "--no-default-browser-check", "--disable-background-networking", ...flags,
      `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
    chrome.on("error", disconnect);
    chrome.on("exit", (code, signal) => disconnect(new Error(`Chromium exited: ${code ?? signal}`)));

    const portFile = join(profile, "DevToolsActivePort");
    let port;
    await waitFor(async () => {
      try {
        const [candidate] = (await readFile(portFile, "utf8")).split(/\r?\n/);
        if (!/^\d+$/.test(candidate)) return false;
        port = candidate;
        return true;
      } catch (error) {
        // On Windows the file can exist while Chromium is still writing it.
        if (!["ENOENT", "EBUSY", "EPERM"].includes(error.code)) throw error;
        return false;
      }
    }, "Chrome DevTools port");
    const response = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, {
      method: "PUT", signal: AbortSignal.timeout(timeout),
    });
    assert.ok(response.ok, `Chrome returned HTTP ${response.status} while opening a test page`);
    socket = new WebSocket((await response.json()).webSocketDebuggerUrl);
    socket.addEventListener("message", receive);
    socket.addEventListener("error", () => disconnect(new Error("CDP WebSocket error")));
    socket.addEventListener("close", () => disconnect(new Error("CDP WebSocket closed")));
    await waitFor(connected, "CDP connection");
  }

  async function close() {
    closing = true;
    if (connected()) {
      // Browser.close can terminate the socket before it sends a response.
      try { await send("Browser.close", {}, 1000); } catch { /* already closed */ }
    }
    socket?.close();
    chrome?.kill();
    disconnect(new Error("Browser test closing"));
  }

  return { open, close, connected, waitFor, send, evaluate, errors, consoleMessages, browserLogs };
}
