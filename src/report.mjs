// Render a self-contained HTML report next to the screenshots.
const escape = (value) =>
  String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

export function renderHtml(report) {
  const rows = report.steps
    .map(
      (step) => `<tr class="${step.status}">
  <td>${step.step}</td>
  <td><code>${escape(step.action)}</code>${step.note ? `<div class="note">${escape(step.note)}</div>` : ""}</td>
  <td>${escape(step.network)}</td>
  <td class="status">${escape(step.status)}${(step.problems ?? []).map((problem) => `<div>${escape(problem)}</div>`).join("")}</td>
  <td><pre>${escape(JSON.stringify(step.state ?? {}, null, 1))}</pre></td>
  <td>${step.screenshot ? `<a href="${escape(step.screenshot)}"><img src="${escape(step.screenshot)}" alt="Step ${step.step}"></a>` : ""}</td>
</tr>`,
    )
    .join("\n");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escape(report.journey)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
:root { color-scheme: light dark; --fail: #c62828; --pass: #2e7d32; }
body { font: 14px/1.4 system-ui, sans-serif; margin: 16px; }
table { border-collapse: collapse; width: 100%; }
td, th { border-bottom: 1px solid #8884; padding: 6px; vertical-align: top; text-align: left; }
tr.fail .status { color: var(--fail); font-weight: 600; }
tr.pass .status { color: var(--pass); }
tr.skipped { opacity: .5; }
pre { margin: 0; font-size: 12px; white-space: pre-wrap; max-width: 420px; }
img { width: 220px; border: 1px solid #8886; }
.note { color: #888; }
</style></head><body>
<h1>${escape(report.journey)}: ${escape(report.status)}</h1>
<p>${report.summary.passed} passed, ${report.summary.failed} failed, ${report.summary.skipped} skipped · ${escape(report.baseURL)}</p>
<table><thead><tr><th>#</th><th>Step</th><th>Network</th><th>Result</th><th>State after step</th><th>Screen</th></tr></thead>
<tbody>
${rows}
</tbody></table></body></html>
`;
}
