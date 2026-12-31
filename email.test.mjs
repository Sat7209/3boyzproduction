import assert from "node:assert/strict";
import test from "node:test";
import { buildNotificationMessage, createZohoMailer } from "./email.js";

const smtp = {
  host: "smtp.example.test",
  port: 465,
  secure: true,
  user: "bookings@example.test",
  password: "test-only-password",
  from: "bookings@example.test"
};

test("admin email uses the fixed sender and escapes submitted content", () => {
  const message = buildNotificationMessage({
    notification_type: "EMAIL_ADMIN",
    recipient_email: "admin@example.test",
    name: "<script>alert(1)</script>",
    phone: "+91 98765 43210",
    event_type: "Wedding",
    event_date: "2027-01-10",
    event_location: "Ranchi",
    email: "visitor@example.test",
    message: "<img src=x onerror=alert(1)>"
  }, smtp.from);

  assert.equal(message.from, smtp.from);
  assert.equal(message.to, "admin@example.test");
  assert.equal(message.replyTo, "visitor@example.test");
  assert.equal(message.subject, "Lead from website - +91 98765 43210");
  assert.match(message.text, /Phone: \+91 98765 43210/);
  assert.match(message.text, /Email: visitor@example\.test/);
  assert.doesNotMatch(message.html, /<script>|<img/);
  assert.match(message.html, /&lt;script&gt;/);
});

test("Zoho mailer sends only to the queued recipient with the configured sender", async () => {
  let transportOptions;
  let sentMessage;
  const send = createZohoMailer(smtp, (options) => {
    transportOptions = options;
    return {
      async sendMail(message) {
        sentMessage = message;
        return { messageId: "zoho-message-id", accepted: ["customer@example.test"] };
      }
    };
  });

  const result = await send({
    notification_type: "EMAIL_CUSTOMER",
    recipient_email: "customer@example.test",
    name: "Asha",
    event_type: "Wedding",
    event_date: "2027-01-10",
    event_location: "Ranchi"
  });

  assert.equal(transportOptions.host, smtp.host);
  assert.equal(transportOptions.auth.user, smtp.user);
  assert.equal(transportOptions.auth.pass, smtp.password);
  assert.equal(sentMessage.from, smtp.from);
  assert.equal(sentMessage.to, "customer@example.test");
  assert.match(sentMessage.text, /Thank you for getting in touch with 3Boyz Production/);
  assert.match(sentMessage.text, /Someone from our team will contact you soon/);
  assert.equal(sentMessage.disableFileAccess, true);
  assert.equal(sentMessage.disableUrlAccess, true);
  assert.equal(result.messageId, "zoho-message-id");
});
