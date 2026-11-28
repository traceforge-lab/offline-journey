# OfflineJourney

A web app can open offline and still lose a draft, store the same action twice, or hide a stuck queue once the connection comes back. OfflineJourney runs a scripted journey in Chromium, cuts and restores the network at chosen steps, and records the draft, the queue, the requests sent, and what the server actually stored after every step. Each run writes `report.json`, `report.html`, and one screenshot per step.

## Install

Use Node.js 20 or newer and Playwright with Chromium.

```sh
git clone https://github.com/traceforge-lab/offline-journey.git
cd offline-journey
npm install --no-save playwright
npx playwright install chromium
npm link
```

`offline-journey` uses the project's Playwright if there is one and a global installation otherwise.

In Claude Code:

```text
/plugin marketplace add traceforge-lab/offline-journey
/plugin install offline-journey@traceforge-offline-journey
/reload-plugins
```

Run `/offline-journey:run path/to/journey.json`, or `/offline-journey:run` to draft a journey for your app.

## Example

`examples/notes-app` is a small notes app with a service worker and an offline queue. The journey writes a draft offline, reloads, saves, then lets the server store the note while every reply is lost, and finally comes back online.

```sh
offline-journey examples/notes-app/journey.json        # passes: one note on the server
offline-journey examples/notes-app/journey-buggy.json  # fails at step 13: expected length 1, got 6
```

The buggy client retries without a client id, so each retry after a lost reply creates a new note.

## Journey

```json
{
  "name": "Offline draft syncs exactly once",
  "server": {"command": ["node", "server.mjs"], "readyURL": "http://127.0.0.1:{port}/api/notes"},
  "baseURL": "http://127.0.0.1:{port}",
  "track": [{"name": "note_posts", "method": "POST", "url": "**/api/notes"}],
  "observe": {"storage": ["draft", "queue"], "server": "/api/notes"},
  "steps": [
    {"goto": "/"},
    {"network": "offline"},
    {"fill": "#draft", "value": "Comprar fita-cola"},
    {"reload": true},
    {"expect": {"value": "#draft", "equals": "Comprar fita-cola"}},
    {"network": "lose-responses", "url": "**/api/notes"},
    {"network": "online"},
    {"expect": {"server": "/api/notes", "length": 1}}
  ]
}
```

| Field | Meaning |
| --- | --- |
| `server` | Optional. `command` (argument list), `cwd`, `env`, `readyURL`, `timeoutMs`. The command gets a free port in `PORT`; `{port}` is replaced in URLs. |
| `baseURL` | Where relative `goto` paths and `server` expectations resolve. |
| `track` | Requests to count by `name`, `url` glob, and optional `method`: `sent`, `finished` (a response arrived), and `failed`. |
| `observe` | Snapshot after each step: `storage` (a list of localStorage keys, or `"*"`) and `server` (paths fetched from outside the browser). |
| `continueOnFailure` | Keep running after a failed step. By default the remaining steps are skipped. |
| `expectTimeoutMs` | Default polling time for expectations (3000). |

Steps: `goto`, `reload`, `fill` + `value`, `click`, `press` (+ optional `selector`), `wait` (ms), `waitFor` (selector, `{"js": "..."}`, or `{"text": "..."}`), `network`, and `expect`. Any step can carry a `note` and a `timeoutMs`.

Network modes: `online`, `offline`, `server-down` (matching requests are refused, other requests load), and `lose-responses` (matching requests reach the server and the reply is dropped). Routes are installed before the browser comes back online, so the app's `online` handler cannot slip past them.

Expectations take one subject (`text`, `value`, `visible`, `url`, `storage` with optional `"json": true`, `server` with optional dotted `path`, or `requests`) and any of `equals`, `contains`, `matches`, `length`, `sent`, `finished`, `failed`. They poll until they hold or the timeout ends.

The command prints a JSON summary and returns 0 when every step passes, 1 when a step fails, and 2 when the journey cannot run.

## Contribute

Run `npm test`. Browser tests are skipped when Playwright is not installed. Use `claude plugin validate .` to check the marketplace metadata.

MIT licensed.
