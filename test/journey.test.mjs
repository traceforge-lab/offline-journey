import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { globToRegExp, JourneyError, loadJourney, match, runJourney } from "../src/journey.mjs";
import { loadPlaywright } from "../src/playwright.mjs";

const examples = new URL("../examples/notes-app/", import.meta.url).pathname;
const hasBrowser = await loadPlaywright().then((pw) => Boolean(pw.chromium), () => false);

test("globs follow Playwright's ** and * rules", () => {
  assert.ok(globToRegExp("**/api/notes").test("http://127.0.0.1:3000/api/notes"));
  assert.ok(!globToRegExp("**/api/*").test("http://x/api/notes/1"));
  assert.ok(globToRegExp("**/api/**").test("http://x/api/notes/1"));
});

test("matchers report every mismatch", () => {
  assert.deepEqual(match([1, 2], { length: 2 }), []);
  assert.deepEqual(match("1 por enviar", { contains: "enviar", matches: "^\\d" }), []);
  assert.match(match({ sent: 2, failed: 0 }, { sent: 1 })[0], /sent = 1, got 2/);
  assert.match(match([], { equals: [1] })[0], /expected \[1\], got \[\]/);
});

test("invalid journeys are rejected before a browser starts", async () => {
  const dir = await mkdtemp(join(tmpdir(), "oj-"));
  const bad = join(dir, "bad.json");
  await writeFile(bad, JSON.stringify({ baseURL: "http://x", steps: [{ network: "lose-responses" }] }));
  await assert.rejects(loadJourney(bad), JourneyError);
  await writeFile(bad, JSON.stringify({ baseURL: "http://x", steps: [{ jump: 1 }] }));
  await assert.rejects(loadJourney(bad), /expected one of/);
});

test("the correct client syncs the offline note exactly once", { skip: !hasBrowser && "Playwright is not installed" }, async () => {
  const out = await mkdtemp(join(tmpdir(), "oj-"));
  const report = await runJourney(join(examples, "journey.json"), { outDir: out });
  assert.equal(report.status, "pass", JSON.stringify(report.firstFailure));
  const last = report.steps.at(-1);
  assert.deepEqual(last.state.server["/api/notes"].length, 1);
  assert.ok(last.screenshot);
});

test("the buggy client is caught storing duplicates", { skip: !hasBrowser && "Playwright is not installed" }, async () => {
  const out = await mkdtemp(join(tmpdir(), "oj-"));
  const report = await runJourney(join(examples, "journey-buggy.json"), { outDir: out });
  assert.equal(report.status, "fail");
  assert.equal(report.firstFailure.action, 'expect {"server":"/api/notes","length":1}');
  assert.equal(report.steps.at(-1).status, "skipped");
});

test("reloading offline without a cached shell is reported as a failed step", { skip: !hasBrowser && "Playwright is not installed" }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "oj-"));
  const journey = join(dir, "j.json");
  await writeFile(journey, JSON.stringify({
    server: { command: ["node", join(examples, "server.mjs")], readyURL: "http://127.0.0.1:{port}/api/notes" },
    baseURL: "http://127.0.0.1:{port}",
    steps: [{ goto: "/api/notes" }, { network: "offline" }, { reload: true }],
  }));
  const report = await runJourney(journey, { outDir: dir });
  assert.equal(report.firstFailure.step, 3);
  assert.match(report.firstFailure.problems[0], /ERR_INTERNET_DISCONNECTED/);
});
