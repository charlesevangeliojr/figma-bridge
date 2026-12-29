import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkNodeVersion, checkPlugin, checkToken } from "../src/setup/doctor.js";

const dirs: string[] = [];
function makeTempDir() {
  const dir = mkdtempSync(join(tmpdir(), "figma-bridge-doctor-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe("doctor checks", () => {
  it("validates Node.js major version", () => {
    expect(checkNodeVersion("22.1.0").status).toBe("ok");
    expect(checkNodeVersion("24.0.0").status).toBe("ok");
    expect(checkNodeVersion("20.11.0").status).toBe("error");
  });

  it("reports missing, incomplete, and complete plugin directories", () => {
    const empty = makeTempDir();
    expect(checkPlugin(empty).status).toBe("warn");

    const partial = makeTempDir();
    writeFileSync(join(partial, "manifest.json"), "{}");
    expect(checkPlugin(partial).status).toBe("error");

    const full = makeTempDir();
    writeFileSync(join(full, "manifest.json"), "{}");
    writeFileSync(join(full, "code.js"), "");
    writeFileSync(join(full, "ui.html"), "");
    expect(checkPlugin(full).status).toBe("ok");
  });

  it("checks pairing token from env or saved file", () => {
    const dir = makeTempDir();
    expect(checkToken({}, dir).status).toBe("warn");
    expect(checkToken({ FIGMA_BRIDGE_TOKEN: "abc" }, dir).status).toBe("ok");

    writeFileSync(join(dir, "token"), "   \n");
    expect(checkToken({}, dir).status).toBe("warn");

    writeFileSync(join(dir, "token"), "saved-token\n");
    expect(checkToken({}, dir).status).toBe("ok");
  });
});
