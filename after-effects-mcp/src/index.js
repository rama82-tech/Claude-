#!/usr/bin/env node
// After Effects MCP server: lets an AI agent build and animate in After Effects
// through the "AE MCP Bridge" panel (see ae/AE MCP Bridge.jsx).
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { promises as fs, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Bridge } from "./bridge.js";
import { tools } from "./tools.js";
import { prompts } from "./prompts.js";

export function createServer(bridge = new Bridge()) {
  const server = new McpServer(
    { name: "after-effects", version: "1.0.0" },
    {
      instructions:
        "Drives Adobe After Effects. Call bridge_status first. Build with add_layer/add_shapes, animate with set_keyframes and the recipe_* tools (course techniques: smear, overshoot, bounce, squash & stretch, pop-spin, 3D flip, trace path, wiggle controller, roughen edges, venetian blinds, warp, noise), check with comp_info and snapshot_frame, deliver with render. Each call is one undo step.",
    }
  );

  for (const t of tools) {
    server.registerTool(
      t.name,
      { title: t.title, description: t.description, inputSchema: t.schema },
      async (args) => {
        try {
          if (t.special === "snapshot") {
            await bridge.ensureDir();
            const out = path.join(bridge.dir, "snapshots", `frame_${Date.now()}.png`);
            await fs.mkdir(path.dirname(out), { recursive: true });
            const res = await bridge.send(t.command, { ...args, outputPath: out }, { timeoutMs: t.timeoutMs });
            await bridge.waitForFile(out);
            const data = (await fs.readFile(out)).toString("base64");
            return {
              content: [
                { type: "image", data, mimeType: "image/png" },
                { type: "text", text: JSON.stringify(res) },
              ],
            };
          }
          const res = await bridge.send(t.command, args, { timeoutMs: t.timeoutMs });
          return { content: [{ type: "text", text: JSON.stringify(res, null, 1) }] };
        } catch (e) {
          return { isError: true, content: [{ type: "text", text: `${t.name} failed: ${e.message}` }] };
        }
      }
    );
  }

  for (const p of prompts) {
    server.registerPrompt(p.name, { title: p.title, description: p.description, argsSchema: p.args }, (args) => ({
      messages: [{ role: "user", content: { type: "text", text: p.build(args || {}) } }],
    }));
  }

  return server;
}

const isMain = (() => {
  try {
    return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
})();
if (isMain) {
  const server = createServer();
  await server.connect(new StdioServerTransport());
  console.error(`after-effects MCP server ready; bridge folder: ${new Bridge().dir}`);
}
