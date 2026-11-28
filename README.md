<!-- traceforge:header:start -->
<p align="center"><img src=".github/assets/banner.svg" alt="OfflineJourney: Replays a web journey that loses and recovers the network, and checks drafts, queues and server state at every step." width="100%"></p>

<p align="center">
  <a href="https://github.com/traceforge-lab/offline-journey/actions/workflows/ci.yml"><img src="https://github.com/traceforge-lab/offline-journey/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/Node.js-20%2B-339933?logo=nodedotjs&logoColor=white" alt="Node.js 20+">
  <a href="#install"><img src="https://img.shields.io/badge/Claude%20Code-plugin-D97757?logo=claude&logoColor=white" alt="Claude Code plugin"></a>
</p>

<p align="center"><a href="#how-it-works">How it works</a> · <a href="#install">Install</a> · <a href="#example">Example</a> · <a href="#journey">Journey</a> · <a href="#support">Support</a></p>
<!-- traceforge:header:end -->

A web app can open offline and still lose a draft, store the same action twice, or hide a stuck queue once the connection comes back. OfflineJourney runs a scripted journey in Chromium, cuts and restores the network at chosen steps, and records the draft, the queue, the requests sent, and what the server actually stored after every step. Each run writes `report.json`, `report.html`, and one screenshot per step.

## Results on the example

![Notes stored on the server per journey step: the client with retry ids stays at 1, the client without ids climbs to 6](docs/server-notes.svg)

In the browser both clients behave the same: the draft survives the offline reload and the page shows one note waiting to be sent. Only what the server stored tells them apart. When replies are lost, the client without ids creates a new note on every retry.

| Client | Notes on the server at the end | Journey |
| --- | --- | --- |
| With retry ids | 1 | 17 of 17 steps pass |
| Without ids | 6 (at step 13) | fails at step 13 |

## How it works

```mermaid
sequenceDiagram
    participant J as Journey file
    participant B as Chromium (Playwright)
    participant A as App server
    J->>A: start with a free PORT
    J->>B: goto, fill, reload, click
    J->>B: network offline / server-down / lose-responses
    B--xA: requests refused, or reply dropped after the server stored it
    J->>B: network online
    B->>A: app syncs its queue
    J->>A: read server state from outside the browser
    J-->>J: expect + snapshot (storage, request counts, server) + screenshot per step
```

Routes are installed before the browser comes back online, so the app's `online` handler cannot slip past them. Server state is read with a direct request, never through the browser being tested.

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

`python docs/make_charts.py` reruns the example and rebuilds the figure in `docs/`. Run `npm test`. Browser tests are skipped when Playwright is not installed. Use `claude plugin validate .` to check the marketplace metadata.

<!-- traceforge:footer:start -->

## Project layout

| Path | Contents |
| --- | --- |
| [`.claude-plugin/`](.claude-plugin) | Claude Code marketplace manifest |
| [`.github/`](.github) | CI workflows, issue and pull request templates |
| [`bin/`](bin) | Command-line entry point |
| [`docs/`](docs) | Guides, README figures and the script that rebuilds them |
| [`examples/`](examples) | Runnable examples and fixtures used in this README |
| [`plugins/offline-journey/`](plugins/offline-journey) | Claude Code plugin: manifest, skills, and its README |
| [`src/`](src) | Library and command-line source |
| [`test/`](test) | Test suite |
| [`package.json`](package.json) | Node.js package metadata |

## Support

Questions, bugs and ideas are welcome in English or Portuguese.

- 🐞 [Report a bug or request a feature](https://github.com/traceforge-lab/offline-journey/issues/new/choose)
- 🤝 [Contributing guide](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md)
- 🔒 [Security policy](SECURITY.md). Report vulnerabilities privately; never in a public issue.

## More from TraceForge Lab

| Project | What it does |
| --- | --- |
| [**KeyboardRoutes**](https://github.com/traceforge-lab/keyboard-routes) | Replays keyboard-only routes through menus, dialogs and forms, and keeps the focus trail that reproduces each regression. |
| [**LocaleFrame**](https://github.com/traceforge-lab/locale-frame) | Finds translated text that is clipped or overflows on screen and traces it back to its translation key. |
| [**ProofGate**](https://github.com/traceforge-lab/proof-gate) | Stops Claude Code from claiming tests pass or a bug is fixed unless a check ran after the last edit and succeeded. |
| [**VerifyStamp**](https://github.com/traceforge-lab/verify-stamp) | Shows which verification results still apply to the code in your Git worktree, and marks the rest stale. |
| [**SourceLedger**](https://github.com/traceforge-lab/source-ledger) | Keeps each claim tied to its source file, page and excerpt, and lists the claims to review when a source changes. |

→ [All TraceForge Lab projects](https://github.com/traceforge-lab)

## License

Released under the [MIT](LICENSE) license.

---

<p align="center"><sub>Maintained by <a href="https://github.com/traceforge-lab">TraceForge Lab</a> · OfflineJourney</sub></p>
<!-- traceforge:footer:end -->
