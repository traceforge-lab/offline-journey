// The "buggy" variant sends notes without a client id and has no in-flight guard,
// so a retry after a lost response stores the same note twice.
const buggy = new URLSearchParams(location.search).get("variant") === "buggy";
const draft = document.querySelector("#draft");
const status = document.querySelector("#status");
let flushing = false;

const queue = () => JSON.parse(localStorage.getItem("queue") ?? "[]");
const setQueue = (items) => localStorage.setItem("queue", JSON.stringify(items));

function render() {
  const pending = queue().length;
  status.textContent = pending ? `${pending} por enviar` : "Sincronizado";
}

async function flush() {
  if (flushing && !buggy) return;
  flushing = true;
  try {
    for (const item of queue()) {
      const body = buggy ? { text: item.text } : item;
      const response = await fetch("/api/notes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) break;
      setQueue(queue().filter((queued) => queued.id !== item.id));
    }
  } catch {
    // Still offline or the response was lost: keep the queue for the next attempt.
  } finally {
    flushing = false;
    render();
  }
}

draft.value = localStorage.getItem("draft") ?? "";
draft.addEventListener("input", () => localStorage.setItem("draft", draft.value));
document.querySelector("#save").addEventListener("click", () => {
  if (!draft.value.trim()) return;
  setQueue([...queue(), { id: crypto.randomUUID(), text: draft.value }]);
  draft.value = "";
  localStorage.removeItem("draft");
  render();
  flush();
});
addEventListener("online", flush);
setInterval(flush, 1000);
render();
flush();

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
