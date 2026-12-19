// Optional dev helper — serves the extension files over http so you can
// preview the new-tab page in a normal browser tab without loading the
// unpacked extension. (ES module imports don't work over file://.)
//
// Usage:  node tools/serve.mjs   then open  http://localhost:8123/src/newtab/newtab.html
//
// Uses only Node built-ins — no dependencies, no build step. This is a
// development convenience only; it is not part of the shipped extension.

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, normalize, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PORT = Number(process.env.PORT) || 8123;

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

const server = createServer(async (req, res) => {
  try {
    let path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    // Redirect root to the real page path so the page's relative URLs
    // (newtab.css, newtab.js, ../core/...) resolve exactly as they do when
    // the extension loads it from /src/newtab/newtab.html.
    if (path === "/") {
      res.writeHead(302, { location: "/src/newtab/newtab.html" }).end();
      return;
    }
    // Keep requests inside ROOT.
    const filePath = join(ROOT, normalize(path).replace(/^(\.\.[/\\])+/, ""));
    if (!filePath.startsWith(ROOT)) {
      res.writeHead(403).end("Forbidden");
      return;
    }
    const body = await readFile(filePath);
    res.writeHead(200, { "content-type": TYPES[extname(filePath)] || "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404).end("Not found");
  }
});

server.listen(PORT, () => {
  console.log(`Forest dev server: http://localhost:${PORT}/src/newtab/newtab.html`);
});
