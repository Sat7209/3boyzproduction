import { createServer as createHttpServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./config.js";
import {
  createDatabasePool,
  initializeDatabase,
  persistEnquiry
} from "./database.js";
import { createZohoMailer } from "./email.js";
import { startNotificationWorker } from "./notification-worker.js";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));
const maxBodyBytes = 16 * 1024;
const rateLimitWindowMs = 15 * 60 * 1000;
const rateLimitMaxRequests = 5;
const allowedEventTypes = new Set([
  "Wedding",
  "Engagement",
  "Pre-wedding",
  "Birthday",
  "Private Event",
  "Other"
]);
const contentTypes = new Map([
  [".html", "text/html; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".webp", "image/webp"],
  [".ico", "image/x-icon"]
]);
const publicFiles = new Set(["index.html", "styles.css", "app.js"]);
const publicAssets = new Set([
  "assets/3boyz-production-logo.png",
  "assets/hero-cover-1.jpeg",
  "assets/hero-cover-2.jpeg",
  "assets/hero-cover-3.jpeg",
  "assets/hero-cover-4.jpeg"
]);
const rateLimitEntries = new Map();

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(response, status, value) {
  const body = JSON.stringify(value);
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(body);
}

async function readJsonBody(request) {
  const contentType = request.headers["content-type"] || "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    throw new HttpError(415, "Send the enquiry as JSON.");
  }

  const contentLength = Number(request.headers["content-length"] || 0);
  if (contentLength > maxBodyBytes) {
    throw new HttpError(413, "The enquiry is too large.");
  }

  const chunks = [];
  let receivedBytes = 0;
  for await (const chunk of request) {
    receivedBytes += chunk.length;
    if (receivedBytes > maxBodyBytes) {
      throw new HttpError(413, "The enquiry is too large.");
    }
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "The enquiry data is not valid JSON.");
  }
}

function cleanText(value) {
  return typeof value === "string" ? value.trim() : "";
}

export function validateEnquiry(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new HttpError(400, "Please check the enquiry fields and try again.");
  }
  if (cleanText(input.website)) {
    throw new HttpError(400, "Please check the enquiry fields and try again.");
  }

  const enquiry = {
    name: cleanText(input.name),
    phone: cleanText(input.phone),
    eventType: cleanText(input.eventType),
    eventDate: cleanText(input.eventDate),
    eventLocation: cleanText(input.eventLocation),
    email: cleanText(input.email),
    message: cleanText(input.message),
    consent: input.consent === true
  };
  const date = new Date(`${enquiry.eventDate}T00:00:00.000Z`);
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  if (
    enquiry.name.length < 2 || enquiry.name.length > 100 ||
    !/^[0-9+().\-\s]{7,20}$/.test(enquiry.phone) ||
    !allowedEventTypes.has(enquiry.eventType) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(enquiry.eventDate) ||
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== enquiry.eventDate ||
    date < today ||
    enquiry.eventLocation.length < 2 || enquiry.eventLocation.length > 120 ||
    (enquiry.email && (enquiry.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(enquiry.email))) ||
    enquiry.message.length < 2 || enquiry.message.length > 1500 ||
    !enquiry.consent
  ) {
    throw new HttpError(400, "Please check the required fields and consent before sending.");
  }

  return enquiry;
}

function checkRateLimit(request) {
  const now = Date.now();
  const address = request.socket.remoteAddress || "unknown";
  for (const [key, entry] of rateLimitEntries) {
    if (now - entry.startedAt >= rateLimitWindowMs) rateLimitEntries.delete(key);
  }
  const previous = rateLimitEntries.get(address);
  if (!previous || now - previous.startedAt >= rateLimitWindowMs) {
    rateLimitEntries.set(address, { startedAt: now, count: 1 });
    return;
  }

  if (previous.count >= rateLimitMaxRequests) {
    throw new HttpError(429, "Too many enquiries from this connection. Please try again later.");
  }
  previous.count += 1;
}

function applySecurityHeaders(response) {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  response.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; img-src 'self' https://images.unsplash.com data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; frame-src https://www.google.com https://www.openstreetmap.org; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
  );
}

export function createAppServer({ saveEnquiry, checkDatabase = async () => {} }) {
  if (typeof saveEnquiry !== "function") {
    throw new TypeError("createAppServer requires a persistent saveEnquiry function.");
  }

  return createHttpServer(async (request, response) => {
    applySecurityHeaders(response);
    const requestUrl = new URL(request.url || "/", "http://localhost");

    if (request.method === "GET" && requestUrl.pathname === "/api/health") {
      try {
        await checkDatabase();
        sendJson(response, 200, { status: "ok" });
      } catch {
        sendJson(response, 503, { status: "unavailable" });
      }
      return;
    }

    if (request.method === "POST" && requestUrl.pathname === "/api/enquiries") {
      try {
        checkRateLimit(request);
        const input = validateEnquiry(await readJsonBody(request));
        await saveEnquiry(input);
        sendJson(response, 201, {
          message: "Thanks for reaching out. Your enquiry has been received."
        });
      } catch (error) {
        const status = error instanceof HttpError ? error.status : 500;
        if (status === 500) {
          console.error("Could not persist website enquiry:", error.code || error.name);
        }
        sendJson(response, status, {
          error: status === 500
            ? "We couldn't save your enquiry. Please try again."
            : error.message
        });
      }
      return;
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      sendJson(response, 405, { error: "Method not allowed." });
      return;
    }

    const requestedPath = requestUrl.pathname === "/" ? "/index.html" : requestUrl.pathname;
    let decodedPath;
    try {
      decodedPath = decodeURIComponent(requestedPath);
    } catch {
      response.writeHead(400);
      response.end("Bad request");
      return;
    }

    const fileName = decodedPath.slice(1);
    if (decodedPath.includes("\\") || (!publicFiles.has(fileName) && !publicAssets.has(fileName))) {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Not found");
      return;
    }

    const filePath = path.join(projectRoot, fileName);
    try {
      const body = await readFile(filePath);
      const type = contentTypes.get(path.extname(filePath).toLowerCase()) || "application/octet-stream";
      response.writeHead(200, {
        "Content-Type": type,
        "Content-Length": body.length,
        "Cache-Control": "no-cache"
      });
      response.end(request.method === "HEAD" ? undefined : body);
    } catch (error) {
      if (error.code === "ENOENT" || error.code === "EISDIR") {
        response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        response.end("Not found");
        return;
      }
      console.error("Could not serve website file:", error.code || error.name);
      response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Internal server error");
    }
  });
}

async function startApplication() {
  const config = loadConfig();
  const pool = createDatabasePool(config);
  await initializeDatabase(pool);

  const server = createAppServer({
    saveEnquiry: (enquiry) => persistEnquiry(pool, enquiry, config.adminEmails),
    checkDatabase: () => pool.query("SELECT 1")
  });
  const worker = startNotificationWorker({
    pool,
    sendNotification: createZohoMailer(config.smtp)
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(config.port, config.host, resolve);
  });
  console.log(`3Boyz Production is running at http://${config.host}:${config.port}/`);
  console.log("PostgreSQL is connected; enquiry notifications are queued for background delivery.");
  if (!config.smtp.host || !config.smtp.user || !config.smtp.password || !config.smtp.from) {
    console.warn("Zoho SMTP is incomplete; email deliveries will remain retryable until configured in .env.");
  }

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    await worker.stop();
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  };
  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startApplication().catch((error) => {
    console.error(`Could not start the website (${error.code || error.name}). Check .env and PostgreSQL availability.`);
    process.exitCode = 1;
  });
}
