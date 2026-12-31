import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const host = "127.0.0.1";
const port = Number(process.env.PREVIEW_PORT || 8081);
const files = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/styles.css", ["styles.css", "text/css; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/assets/3boyz-production-logo.png", ["assets/3boyz-production-logo.png", "image/png"]],
  ["/assets/hero-cover-1.jpeg", ["assets/hero-cover-1.jpeg", "image/jpeg"]],
  ["/assets/hero-cover-2.jpeg", ["assets/hero-cover-2.jpeg", "image/jpeg"]],
  ["/assets/hero-cover-3.jpeg", ["assets/hero-cover-3.jpeg", "image/jpeg"]],
  ["/assets/hero-cover-4.jpeg", ["assets/hero-cover-4.jpeg", "image/jpeg"]]
]);

const server = createServer(async (request, response) => {
  if (request.method === "POST" && request.url === "/api/enquiries") {
    const body = JSON.stringify({
      error: "This visual preview does not save enquiries. Start the PostgreSQL-backed app to enable submissions."
    });
    response.writeHead(503, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    });
    response.end(body);
    return;
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405);
    response.end();
    return;
  }

  const asset = files.get(new URL(request.url, `http://${host}:${port}`).pathname);
  if (!asset) {
    response.writeHead(404);
    response.end("Not found");
    return;
  }

  try {
    let body = await readFile(path.join(root, asset[0]));
    if (asset[0] === "index.html") {
      body = Buffer.from(
        body.toString("utf8").replace(
          "Your enquiry is saved on this local server. Email notifications are not configured.",
          "Visual-only preview: submissions are not saved."
        )
      );
    }
    response.writeHead(200, {
      "Content-Type": asset[1],
      "Content-Length": body.length,
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff"
    });
    response.end(request.method === "HEAD" ? undefined : body);
  } catch (error) {
    console.error(`Could not serve preview file (${error.code || error.name}).`);
    response.writeHead(500);
    response.end("Preview server error");
  }
});

server.listen(port, host, () => {
  console.log(`Visual-only preview: http://${host}:${port}/`);
  console.log("Enquiry submissions are disabled in preview mode.");
});
