import { loadConfig } from "../config.js";
import { createZohoTransport } from "../email.js";

let transport;
try {
  const config = loadConfig();
  transport = createZohoTransport(config.smtp);
  await transport.verify();
  console.log("Zoho SMTP connection and authentication verified.");
} catch (error) {
  console.error(`Zoho SMTP verification failed (${error.code || error.name}). Check .env and Zoho Mail settings.`);
  process.exitCode = 1;
} finally {
  transport?.close();
}
