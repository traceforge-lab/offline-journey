// Minimal notes API with an offline-capable front end. Start with PORT=4317 node server.mjs.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";

const root = join(import.meta.dirname, "public");
const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json" };
const notes = [];

function send(res, status, body, type = "application/json") {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
  res.end(typeof body === "string" ? body : JSON.stringify(body));
}

createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/api/notes" && req.method === "GET") return send(res, 200, notes);
  if (url.pathname === "/api/notes" && req.method === "POST") {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const note = JSON.parse(raw || "{}");
    const existing = note.id && notes.find((item) => item.id === note.id);
    if (existing) return send(res, 200, existing);
    const stored = { id: note.id ?? `server-${notes.length + 1}`, text: String(note.text ?? "") };
    notes.push(stored);
    return send(res, 201, stored);
  }
  const file = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
  try {
    send(res, 200, await readFile(join(root, file), "utf8"), types[extname(file)] ?? "text/plain");
  } catch {
    send(res, 404, { error: "not found" });
  }
}).listen(Number(process.env.PORT ?? 4317), "127.0.0.1");
