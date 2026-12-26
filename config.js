import "dotenv/config";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function readBoolean(value, fallback, name) {
  if (value === undefined || value === "") return fallback;
  if (value === "true") return true;
  if (value === "false") return false;
  throw new Error(`${name} must be true or false.`);
}

export function loadConfig(environment = process.env) {
  const port = Number(environment.PORT || 8080);
  const smtpPort = Number(environment.SMTP_PORT || 465);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be a valid TCP port.");
  }
  if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) {
    throw new Error("SMTP_PORT must be a valid TCP port.");
  }

  const adminEmails = (environment.ADMIN_NOTIFICATION_EMAILS || "")
    .split(",")
    .map((address) => address.trim())
    .filter(Boolean);
  if (adminEmails.some((address) => address.length > 254 || !emailPattern.test(address))) {
    throw new Error("ADMIN_NOTIFICATION_EMAILS contains an invalid email address.");
  }

  return {
    host: environment.HOST || "127.0.0.1",
    port,
    databaseUrl: environment.DATABASE_URL || "",
    databaseSsl: readBoolean(environment.DATABASE_SSL, false, "DATABASE_SSL"),
    adminEmails,
    smtp: {
      host: (environment.SMTP_HOST || "").trim(),
      port: smtpPort,
      secure: readBoolean(environment.SMTP_SECURE, smtpPort === 465, "SMTP_SECURE"),
      user: (environment.SMTP_USER || "").trim(),
      password: environment.SMTP_PASS || "",
      from: (environment.SMTP_FROM || "").trim()
    }
  };
}

export function validateSmtpConfig(smtp) {
  if (
    !smtp.host ||
    !smtp.user ||
    !smtp.password ||
    !smtp.from ||
    !emailPattern.test(smtp.user) ||
    !emailPattern.test(smtp.from)
  ) {
    const error = new Error("Zoho SMTP is not fully configured.");
    error.code = "SMTP_CONFIGURATION_MISSING";
    throw error;
  }
}
