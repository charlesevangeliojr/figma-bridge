import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { configDir, jsonClients, pluginDir, type ClientId } from "./paths.js";

const PLUGIN_FILES = ["manifest.json", "code.js", "ui.html"];

export interface CheckResult {
  label: string;
  status: "ok" | "warn" | "error";
  detail: string;
}

export function checkNodeVersion(version = process.versions.node): CheckResult {
  const major = Number.parseInt(version.split(".")[0] ?? "0", 10);
  return {
    label: "Node.js",
    status: major >= 22 ? "ok" : "error",
    detail: major >= 22 ? `v${version}` : `v${version} (Node 22+ is required)`,
  };
}

export function checkPlugin(dir = pluginDir()): CheckResult {
  const missing = PLUGIN_FILES.filter((f) => !existsSync(join(dir, f)));
  if (missing.length === 0) {
    return { label: "Figma plugin", status: "ok", detail: `ready at ${join(dir, "manifest.json")}` };
  }
  if (missing.length === PLUGIN_FILES.length) {
    return { label: "Figma plugin", status: "warn", detail: "not unpacked yet — run: npx figma-bridge-mcp setup" };
  }
  return {
    label: "Figma plugin",
    status: "error",
    detail: `incomplete (${missing.join(", ")} missing) — re-run setup`,
  };
}

export function checkToken(env: NodeJS.ProcessEnv = process.env, dir = configDir()): CheckResult {
  if (env.FIGMA_BRIDGE_TOKEN?.trim()) {
    return { label: "Pairing token", status: "ok", detail: "set via FIGMA_BRIDGE_TOKEN" };
  }
  const file = join(dir, "token");
  if (!existsSync(file)) {
    return { label: "Pairing token", status: "warn", detail: "not created yet (created on first server start)" };
  }
  try {
    const token = readFileSync(file, "utf8").trim();
    return token
      ? { label: "Pairing token", status: "ok", detail: `saved at ${file}` }
      : { label: "Pairing token", status: "warn", detail: `empty file at ${file}` };
  } catch (err) {
    return { label: "Pairing token", status: "error", detail: `unreadable at ${file}: ${(err as Error).message}` };
  }
}

export function checkPort(port: number): Promise<CheckResult> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once("error", (err: NodeJS.ErrnoException) => {
      if (err.code === "EADDRINUSE") {
        resolve({
          label: `Port ${port}`,
          status: "warn",
          detail: "in use (another figma-bridge session may already be running)",
        });
      } else {
        resolve({ label: `Port ${port}`, status: "error", detail: err.message });
      }
    });
    probe.once("listening", () => {
      probe.close(() => resolve({ label: `Port ${port}`, status: "ok", detail: "available" }));
    });
    probe.listen(port, "127.0.0.1");
  });
}

function checkClaudeCode(): CheckResult {
  const run = (args: string[]) => spawnSync("claude", args, { encoding: "utf8", shell: process.platform === "win32" });
  if (run(["--version"]).status !== 0) return { label: "Claude Code", status: "warn", detail: "not found" };
  const list = run(["mcp", "list"]).stdout ?? "";
  const existing = list.split("\n").find((l) => l.includes("figma-bridge"));
  return existing
    ? { label: "Claude Code", status: "ok", detail: `configured (${existing.split(":")[0].trim()})` }
    : { label: "Claude Code", status: "warn", detail: "not configured — run: npx figma-bridge-mcp setup" };
}

function checkJsonClient(id: ClientId): CheckResult {
  const client = jsonClients().find((c) => c.id === id)!;
  if (!existsSync(client.dir)) return { label: client.label, status: "warn", detail: "not found" };
  if (!existsSync(client.file)) {
    return { label: client.label, status: "warn", detail: `not configured (${client.file} missing)` };
  }
  try {
    const text = readFileSync(client.file, "utf8");
    if (!text.trim()) {
      return { label: client.label, status: "warn", detail: "not configured — run: npx figma-bridge-mcp setup" };
    }
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const servers = parsed[client.key];
    if (servers && typeof servers === "object" && !Array.isArray(servers)) {
      const match = Object.entries(servers as Record<string, unknown>).find(([, v]) =>
        JSON.stringify(v).includes("figma-bridge"),
      );
      if (match) return { label: client.label, status: "ok", detail: `configured (${match[0]})` };
    }
    return { label: client.label, status: "warn", detail: "not configured — run: npx figma-bridge-mcp setup" };
  } catch (err) {
    return {
      label: client.label,
      status: "error",
      detail: `invalid JSON in ${client.file}: ${(err as Error).message}`,
    };
  }
}

const ICONS: Record<CheckResult["status"], string> = {
  ok: "[ok]  ",
  warn: "[warn]",
  error: "[fail]",
};

/** `figma-bridge-mcp doctor`: check environment, plugin, token, port and MCP client configs. */
export async function runDoctor(port = 3055): Promise<number> {
  const checks: CheckResult[] = [
    checkNodeVersion(),
    checkPlugin(),
    checkToken(),
    await checkPort(port),
    checkClaudeCode(),
    checkJsonClient("claude-desktop"),
    checkJsonClient("cursor"),
    checkJsonClient("vscode"),
    checkJsonClient("antigravity"),
  ];

  console.log("figma-bridge doctor\n");
  for (const c of checks) {
    console.log(`  ${ICONS[c.status]} ${c.label.padEnd(15)} ${c.detail}`);
  }

  const hasError = checks.some((c) => c.status === "error");
  console.log(
    hasError
      ? "\nFix the [fail] items above, then re-run: npx figma-bridge-mcp doctor"
      : "\nEverything critical looks ready. Run figma-bridge in Figma desktop (Ctrl+K / Cmd+K, type figma-bridge).",
  );
  return hasError ? 1 : 0;
}
