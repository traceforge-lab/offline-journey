// Load Playwright from the project, then from the global npm root.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

export async function loadPlaywright() {
  try {
    return await import("playwright");
  } catch {
    // Fall through to a globally installed copy.
  }
  try {
    const root = execFileSync(process.platform === "win32" ? "npm.cmd" : "npm", ["root", "-g"], {
      encoding: "utf8",
      shell: process.platform === "win32",
    }).trim();
    return createRequire(join(root, "noop.js"))("playwright");
  } catch {
    throw new Error(
      "Playwright is not installed. Run `npm install playwright` and `npx playwright install chromium`.",
    );
  }
}
