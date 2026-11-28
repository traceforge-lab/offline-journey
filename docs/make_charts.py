"""Rebuild the README figure from the notes-app example: python docs/make_charts.py (needs Node and Playwright)."""

import json
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "docs"))
import svgchart  # noqa: E402


def run(journey):
    out = tempfile.mkdtemp()
    subprocess.run(["node", "bin/offline-journey.mjs", f"examples/notes-app/{journey}", "--out", out],
                   cwd=ROOT, capture_output=True)
    return json.loads((Path(out) / "report.json").read_text())


good, buggy = run("journey.json"), run("journey-buggy.json")
steps = [step["step"] for step in good["steps"]]


def stored(report):
    counts, last = [], 0
    for step in report["steps"]:
        if step["status"] == "skipped":
            break
        notes = step.get("state", {}).get("server", {}).get("/api/notes")
        last = len(notes) if isinstance(notes, list) else last
        counts.append(last)
    return counts


svgchart.lines(
    ROOT / "docs/server-notes.svg",
    "Notes stored on the server at each step of the journey",
    "One note is written offline. From step 9 the server stores it but every reply is lost, then the network returns.",
    steps,
    [("Client with retry ids", "s1", stored(good)), ("Client without ids", "s2", stored(buggy))],
    "Journey step", "Notes on the server",
    note=f"Buggy client: journey fails at step {buggy['firstFailure']['step']} "
         f"({buggy['firstFailure']['problems'][0]}); the remaining steps are skipped.",
)
print("wrote docs/server-notes.svg")
