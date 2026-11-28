// Run a journey that cuts and restores the network, recording state after every step.
import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { loadPlaywright } from "./playwright.mjs";
import { renderHtml } from "./report.mjs";

export class JourneyError extends Error {}

const ACTIONS = ["goto", "reload", "fill", "click", "press", "wait", "waitFor", "network", "expect"];
const NETWORK_MODES = ["online", "offline", "server-down", "lose-responses"];

export async function loadJourney(path) {
  let journey;
  try {
    journey = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    throw new JourneyError(`${path}: ${error.message}`);
  }
  if (!Array.isArray(journey.steps) || journey.steps.length === 0) {
    throw new JourneyError(`${path}: 'steps' must be a nonempty list`);
  }
  journey.steps.forEach((step, index) => {
    const action = ACTIONS.find((name) => name in step);
    if (!action) throw new JourneyError(`step ${index + 1}: expected one of ${ACTIONS.join(", ")}`);
    if (action === "network" && !NETWORK_MODES.includes(step.network)) {
      throw new JourneyError(`step ${index + 1}: network must be one of ${NETWORK_MODES.join(", ")}`);
    }
    if (["server-down", "lose-responses"].includes(step.network) && !step.url) {
      throw new JourneyError(`step ${index + 1}: '${step.network}' needs a 'url' glob`);
    }
  });
  if (!journey.baseURL && !journey.server) {
    throw new JourneyError(`${path}: set 'baseURL' or a 'server' to start`);
  }
  return journey;
}

export function globToRegExp(glob) {
  let pattern = "";
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index];
    if (char === "*" && glob[index + 1] === "*") {
      pattern += ".*";
      index += 1;
    } else if (char === "*") pattern += "[^/]*";
    else if (char === "?") pattern += ".";
    else pattern += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${pattern}$`);
}

async function freePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolvePort(port));
    });
  });
}

async function startServer(spec, baseDir) {
  if (!Array.isArray(spec.command) || spec.command.length === 0) {
    throw new JourneyError("server.command must be a nonempty argument list");
  }
  const port = spec.port ?? (await freePort());
  const fill = (text) => String(text).replaceAll("{port}", port);
  const child = spawn(spec.command[0], spec.command.slice(1), {
    cwd: resolve(baseDir, spec.cwd ?? "."),
    env: { ...process.env, PORT: String(port), ...(spec.env ?? {}) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));
  const readyURL = fill(spec.readyURL ?? "http://127.0.0.1:{port}/");
  const deadline = Date.now() + (spec.timeoutMs ?? 15000);
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new JourneyError(`server exited with ${child.exitCode}: ${output.slice(-800)}`);
    }
    try {
      await fetch(readyURL);
      return { port, fill, stop: () => child.kill() };
    } catch {
      await new Promise((done) => setTimeout(done, 150));
    }
  }
  child.kill();
  throw new JourneyError(`server did not answer ${readyURL}: ${output.slice(-800)}`);
}

function describe(step) {
  const action = ACTIONS.find((name) => name in step);
  const value = step[action];
  if (action === "network") return `network ${value}${step.url ? ` ${step.url}` : ""}`;
  if (action === "expect") return `expect ${JSON.stringify(value)}`;
  if (action === "fill") return `fill ${value} = ${JSON.stringify(step.value)}`;
  if (action === "reload") return "reload";
  return `${action} ${typeof value === "string" ? value : JSON.stringify(value)}`;
}

function readPath(value, path) {
  if (!path) return value;
  return String(path).split(".").reduce((current, key) => (current == null ? undefined : current[key]), value);
}

export function match(actual, check) {
  const problems = [];
  if ("equals" in check && !isDeepStrictEqual(actual, check.equals)) {
    problems.push(`expected ${JSON.stringify(check.equals)}, got ${JSON.stringify(actual)}`);
  }
  if ("contains" in check && !String(actual ?? "").includes(check.contains)) {
    problems.push(`expected to contain ${JSON.stringify(check.contains)}, got ${JSON.stringify(actual)}`);
  }
  if ("matches" in check && !new RegExp(check.matches).test(String(actual ?? ""))) {
    problems.push(`expected to match /${check.matches}/, got ${JSON.stringify(actual)}`);
  }
  if ("length" in check) {
    const length = Array.isArray(actual) || typeof actual === "string" ? actual.length : undefined;
    if (length !== check.length) {
      problems.push(`expected length ${check.length}, got ${length ?? JSON.stringify(actual)}`);
    }
  }
  for (const field of ["sent", "finished", "failed"]) {
    if (field in check && actual?.[field] !== check[field]) {
      problems.push(`expected ${field} = ${check[field]}, got ${actual?.[field]}`);
    }
  }
  return problems;
}

export async function runJourney(journeyPath, options = {}) {
  const journeyFile = resolve(journeyPath);
  const journey = await loadJourney(journeyFile);
  const baseDir = dirname(journeyFile);
  const outDir = resolve(options.outDir ?? join(process.cwd(), "offline-journey-report"));
  await mkdir(outDir, { recursive: true });

  const server = journey.server ? await startServer(journey.server, baseDir) : null;
  const fill = server ? server.fill : (text) => text;
  const baseURL = fill(journey.baseURL ?? "http://127.0.0.1:{port}");
  const { chromium } = await loadPlaywright();
  const browser = await chromium.launch({ headless: !options.headed });
  const context = await browser.newContext({ baseURL, serviceWorkers: "allow" });
  const page = await context.newPage();

  const tracks = (journey.track ?? []).map((spec) => ({
    ...spec,
    regex: globToRegExp(spec.url),
    method: spec.method?.toUpperCase(),
    counts: { sent: 0, finished: 0, failed: 0 },
  }));
  const tracked = (request) =>
    tracks.filter((track) => track.regex.test(request.url()) && (!track.method || track.method === request.method()));
  context.on("request", (request) => tracked(request).forEach((track) => (track.counts.sent += 1)));
  context.on("requestfinished", (request) => tracked(request).forEach((track) => (track.counts.finished += 1)));
  context.on("requestfailed", (request) => tracked(request).forEach((track) => (track.counts.failed += 1)));

  let network = "online";
  const observe = journey.observe ?? {};

  async function serverState(path) {
    const response = await fetch(new URL(path, baseURL));
    const text = await response.text();
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  async function snapshot() {
    const state = { network };
    if (observe.storage) {
      state.storage = await page
        .evaluate((keys) => {
          const names = keys === "*" ? Object.keys(localStorage) : keys;
          return Object.fromEntries(names.map((key) => [key, localStorage.getItem(key)]));
        }, observe.storage)
        .catch(() => "unavailable: page not loaded");
    }
    if (tracks.length) state.requests = Object.fromEntries(tracks.map((track) => [track.name, { ...track.counts }]));
    if (observe.server) {
      state.server = {};
      for (const path of [].concat(observe.server)) {
        state.server[path] = await serverState(path).catch((error) => `unavailable: ${error.message}`);
      }
    }
    return state;
  }

  async function setNetwork(mode, url) {
    // Install the new routes before going back online so the app's "online" handler cannot race them.
    await context.unrouteAll({ behavior: "wait" });
    if (mode === "server-down") await context.route(url, (route) => route.abort("connectionrefused"));
    if (mode === "lose-responses") {
      await context.route(url, async (route) => {
        await route.fetch().catch(() => undefined);
        await route.abort("connectionreset");
      });
    }
    await context.setOffline(mode === "offline");
    network = mode === "online" || mode === "offline" ? mode : `${mode} ${url}`;
  }

  async function actual(check) {
    if ("text" in check) return page.locator(check.text).first().textContent({ timeout: 1000 });
    if ("value" in check) return page.locator(check.value).first().inputValue({ timeout: 1000 });
    if ("visible" in check) return page.locator(check.visible).first().isVisible();
    if ("url" in check) return page.url();
    if ("storage" in check) {
      const raw = await page.evaluate((key) => localStorage.getItem(key), check.storage);
      return check.json ? JSON.parse(raw ?? "null") : raw;
    }
    if ("server" in check) return readPath(await serverState(check.server), check.path);
    if ("requests" in check) {
      const track = tracks.find((item) => item.name === check.requests);
      if (!track) throw new JourneyError(`no tracked request named '${check.requests}'`);
      return { ...track.counts };
    }
    throw new JourneyError(`unknown expectation ${JSON.stringify(check)}`);
  }

  async function expectation(check) {
    const deadline = Date.now() + (check.timeoutMs ?? journey.expectTimeoutMs ?? 3000);
    let problems;
    let value;
    do {
      try {
        value = await actual(check);
        problems = match(value, check);
      } catch (error) {
        if (error instanceof JourneyError) throw error;
        problems = [error.message.split("\n")[0]];
      }
      if (problems.length === 0) return { problems, value };
      await new Promise((done) => setTimeout(done, 200));
    } while (Date.now() < deadline);
    return { problems, value };
  }

  async function perform(step) {
    const timeout = step.timeoutMs ?? 10000;
    if ("goto" in step) await page.goto(step.goto, { waitUntil: "load", timeout });
    else if ("reload" in step) await page.reload({ waitUntil: "load", timeout });
    else if ("fill" in step) await page.fill(step.fill, String(step.value ?? ""), { timeout });
    else if ("click" in step) await page.click(step.click, { timeout });
    else if ("press" in step) await page.press(step.selector ?? "body", step.press, { timeout });
    else if ("wait" in step) await page.waitForTimeout(step.wait);
    else if ("waitFor" in step) {
      const target = step.waitFor;
      if (typeof target === "string") await page.waitForSelector(target, { timeout });
      else if (target.js) await page.waitForFunction(target.js, null, { timeout });
      else if (target.text) await page.getByText(target.text).first().waitFor({ timeout });
    } else if ("network" in step) await setNetwork(step.network, step.url);
    else if ("expect" in step) return expectation(step.expect);
    return { problems: [] };
  }

  const results = [];
  let stopped = false;
  try {
    for (const [index, step] of journey.steps.entries()) {
      const number = index + 1;
      const entry = { step: number, action: describe(step), network };
      if (step.note) entry.note = step.note;
      if (stopped) {
        results.push({ ...entry, status: "skipped" });
        continue;
      }
      const started = Date.now();
      try {
        const outcome = await perform(step);
        entry.status = outcome.problems.length ? "fail" : "pass";
        if (outcome.problems.length) entry.problems = outcome.problems;
        if ("value" in outcome) entry.actual = outcome.value;
      } catch (error) {
        if (error instanceof JourneyError) throw error;
        entry.status = "fail";
        entry.problems = [error.message.split("\n")[0]];
      }
      entry.ms = Date.now() - started;
      entry.network = network;
      entry.state = await snapshot();
      const shot = `step-${String(number).padStart(2, "0")}.png`;
      if (await page.screenshot({ path: join(outDir, shot) }).then(() => true, () => false)) {
        entry.screenshot = shot;
      }
      results.push(entry);
      if (entry.status === "fail" && !journey.continueOnFailure) stopped = true;
    }
  } finally {
    await browser.close();
    server?.stop();
  }

  const failed = results.filter((entry) => entry.status === "fail");
  const report = {
    journey: journey.name ?? journeyPath,
    baseURL,
    status: failed.length ? "fail" : "pass",
    summary: {
      steps: results.length,
      passed: results.filter((entry) => entry.status === "pass").length,
      failed: failed.length,
      skipped: results.filter((entry) => entry.status === "skipped").length,
    },
    firstFailure: failed[0] ? { step: failed[0].step, action: failed[0].action, problems: failed[0].problems } : null,
    steps: results,
    reportDir: outDir,
  };
  await writeFile(join(outDir, "report.json"), JSON.stringify(report, null, 2));
  await writeFile(join(outDir, "report.html"), renderHtml(report));
  return report;
}
