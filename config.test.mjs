import assert from "node:assert/strict";
import test from "node:test";
import { loadConfig, validateSmtpConfig } from "./config.js";

test("loads local PostgreSQL and Zoho SMTP settings without hard-coded credentials", () => {
  const config = loadConfig({
    DATABASE_URL: "postgresql://user:encoded-password@localhost:5432/3boyz",
    SMTP_HOST: "smtp.zoho.example",
    SMTP_PORT: "465",
    SMTP_USER: "bookings@example.test",
    SMTP_PASS: "app-password",
    SMTP_FROM: "bookings@example.test",
    ADMIN_NOTIFICATION_EMAILS: "owner@example.test, editor@example.test"
  });
  assert.equal(config.databaseUrl.includes("encoded-password"), true);
  assert.equal(config.smtp.secure, true);
  assert.deepEqual(config.adminEmails, ["owner@example.test", "editor@example.test"]);
});

test("requires the verified SMTP settings before attempting mail delivery", () => {
  assert.throws(
    () => validateSmtpConfig({
      host: "",
      user: "",
      password: "",
      from: ""
    }),
    (error) => error.code === "SMTP_CONFIGURATION_MISSING"
  );
});
