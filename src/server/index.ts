import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import pkg from "../../package.json" with { type: "json" };
import { DEFAULT_PORT } from "../shared/protocol.js";
import { Bridge } from "./bridge.js";
import { log } from "./log.js";
import { loadToken } from "./token.js";
import { registerTools } from "./tools.js";

const port = Number(process.env.FIGMA_BRIDGE_PORT ?? DEFAULT_PORT);
const command = process.argv[2];
if (command === "setup") {
  const { runSetup } = await import("../setup/run.js");
  process.exit(await runSetup(process.argv.slice(3)));
}
if (command === "doctor") {
  const { runDoctor } = await import("../setup/doctor.js");
  process.exit(await runDoctor(port));
}
if (command === "--version" || command === "-v") {
  console.log(pkg.version);
  process.exit(0);
}
if (command === "--help" || command === "-h" || command === "help") {
  console.log(
    [
      `figma-bridge-mcp v${pkg.version}`,
      "",
      "Usage:",
      "  figma-bridge-mcp          Start the MCP stdio server and local WebSocket bridge",
      "  figma-bridge-mcp setup    Register the server in AI clients and unpack the Figma plugin",
      "  figma-bridge-mcp doctor   Check Node version, plugin, token, port and AI client configs",
      "  figma-bridge-mcp --help   Show this help message",
      "  figma-bridge-mcp --version Show the version number",
      "",
      "Setup options:",
      "  --dry-run                 Show what would change without modifying any files",
      "  --only=<clients>          Comma-separated: claude-code,claude-desktop,cursor,vscode,antigravity",
      "  --no-clients              Only unpack the Figma plugin",
    ].join("\n"),
  );
  process.exit(0);
}

const bridge = new Bridge({ token: loadToken(), port });

if ((await bridge.start()) === "port-in-use") {
  log.warn(`port ${port} is in use by another figma-bridge; Figma tools will report NOT_CONNECTED in this session`);
} else {
  log.info(`v${pkg.version} listening on ws://127.0.0.1:${port}`);
}

const server = new McpServer(
  { name: "figma-bridge", version: pkg.version },
  {
    instructions:
      "Tools act on the file open in the figma-bridge Figma plugin. If a tool returns NOT_CONNECTED and mentions pairing, " +
      "ask the user for the code shown in the plugin window and call pair_plugin with it. " +
      "If no plugin is connected at all, ask the user to run figma-bridge in Figma desktop: Ctrl+K / Cmd+K, type figma-bridge, Enter.",
  },
);
registerTools(server, bridge);
await server.connect(new StdioServerTransport());

const shutdown = async () => {
  await bridge.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.stdin.on("close", shutdown);
