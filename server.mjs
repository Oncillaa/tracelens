import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const assets = new Map([
  ["/", "index.html"],
  ["/index.html", "index.html"],
  ["/styles.css", "styles.css"],
  ["/assets/rainline-hero.jpg", "assets/rainline-hero.jpg"],
  ["/assets/rainline-loop.webp", "assets/rainline-loop.webp"],
  ["/mark.svg", "mark.svg"],
  ...["core", "demo", "app"].map((name) => [
    "/src/" + name + ".mjs",
    "src/" + name + ".mjs",
  ]),
]);
const types = {
  jpg: "image/jpeg",
  webp: "image/webp",
  mjs: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  svg: "image/svg+xml",
  html: "text/html; charset=utf-8",
};

export function createLocalServer() {
  return createServer(async (req, res) => {
    const path = assets.get(req.url.split("?")[0]);
    if (!path || !["GET", "HEAD"].includes(req.method)) {
      res.writeHead(404);
      res.end();
      return;
    }
    try {
      const data = await readFile(new URL(path, import.meta.url));
      res.writeHead(200, {
        "Content-Type": types[path.split(".").at(-1)],
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "X-Frame-Options": "DENY",
      });
      res.end(req.method === "HEAD" ? undefined : data);
    } catch {
      res.writeHead(500);
      res.end("Asset unavailable");
    }
  });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const port = Number(process.env.PORT ?? 4173);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("PORT must be 1–65535");
  const server = createLocalServer();
  server.on("error", (e) => {
    console.error("Cannot start local server:", e.message);
    process.exitCode = 1;
  });
  server.listen(port, "127.0.0.1", () =>
    console.log("TraceLens → http://127.0.0.1:" + port + "  (Ctrl+C to stop)"),
  );
}
