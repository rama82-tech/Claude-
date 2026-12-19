// File-queue bridge to the "AE MCP Bridge" panel running inside After Effects.
// The server writes cmd_<id>.json; the panel runs it and writes res_<id>.json.
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";

export function defaultBridgeDir() {
  if (process.env.AE_MCP_BRIDGE_DIR) return process.env.AE_MCP_BRIDGE_DIR;
  // Matches Folder.myDocuments in ExtendScript on macOS and Windows.
  return path.join(os.homedir(), "Documents", "ae-mcp-bridge");
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let counter = 0;

export class Bridge {
  constructor(dir = defaultBridgeDir(), { pollMs = 50 } = {}) {
    this.dir = dir;
    this.pollMs = pollMs;
  }

  async ensureDir() {
    await fs.mkdir(this.dir, { recursive: true });
  }

  newId() {
    counter = (counter + 1) % 100000;
    return `${Date.now()}_${String(counter).padStart(5, "0")}_${process.pid}`;
  }

  async status() {
    try {
      const raw = await fs.readFile(path.join(this.dir, "bridge_alive.json"), "utf8");
      return { dir: this.dir, panelStarted: JSON.parse(raw) };
    } catch {
      return { dir: this.dir, panelStarted: null };
    }
  }

  async send(command, args = {}, { timeoutMs = 60000 } = {}) {
    await this.ensureDir();
    const id = this.newId();
    const cmdFile = path.join(this.dir, `cmd_${id}.json`);
    const resFile = path.join(this.dir, `res_${id}.json`);
    const tmp = cmdFile + ".tmp";
    await fs.writeFile(tmp, JSON.stringify({ id, command, args }), "utf8");
    await fs.rename(tmp, cmdFile); // the panel only picks up complete *.json files

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const raw = await fs.readFile(resFile, "utf8");
        await fs.rm(resFile, { force: true });
        const res = JSON.parse(raw);
        if (!res.ok) {
          const err = new Error(res.error || "After Effects command failed");
          err.aeError = true;
          throw err;
        }
        return res.result;
      } catch (e) {
        if (e.code !== "ENOENT" && !(e instanceof SyntaxError)) throw e;
      }
      await sleep(this.pollMs);
    }
    // Not picked up: remove the command so it does not run later by surprise.
    const pending = await fs.rm(cmdFile).then(() => true, () => false);
    throw new Error(
      pending
        ? `After Effects did not pick up '${command}' within ${timeoutMs / 1000}s. Is After Effects open with Window > "AE MCP Bridge.jsx" showing "Listening on ${this.dir}"?`
        : `After Effects took longer than ${timeoutMs / 1000}s to finish '${command}' (it may still be running; check AE).`
    );
  }

  async waitForFile(file, { timeoutMs = 20000 } = {}) {
    const deadline = Date.now() + timeoutMs;
    let last = -1;
    while (Date.now() < deadline) {
      try {
        const st = await fs.stat(file);
        if (st.size > 0 && st.size === last) return file;
        last = st.size;
      } catch {}
      await sleep(150);
    }
    throw new Error(`File was not written in time: ${file}`);
  }
}
