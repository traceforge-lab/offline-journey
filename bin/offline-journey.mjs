#!/usr/bin/env node
import { parseArgs } from "node:util";
import { runJourney } from "../src/journey.mjs";

const usage = `Usage: offline-journey JOURNEY.json [--out DIR] [--headed]

Runs a browser journey that cuts and restores the network and prints a JSON report.
Exit codes: 0 every step passed, 1 a step failed, 2 the journey could not run.`;

let parsed;
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: { out: { type: "string" }, headed: { type: "boolean" }, help: { type: "boolean", short: "h" } },
  });
} catch (error) {
  console.error(`${error.message}\n\n${usage}`);
  process.exit(2);
}
if (parsed.values.help || parsed.positionals.length !== 1) {
  console.log(usage);
  process.exit(parsed.values.help ? 0 : 2);
}

try {
  const report = await runJourney(parsed.positionals[0], { outDir: parsed.values.out, headed: parsed.values.headed });
  const { steps, ...summary } = report;
  console.log(JSON.stringify({ ...summary, steps: steps.map(({ state, ...step }) => step) }, null, 2));
  process.exit(report.status === "pass" ? 0 : 1);
} catch (error) {
  console.log(JSON.stringify({ status: "error", error: error.message }, null, 2));
  process.exit(2);
}
