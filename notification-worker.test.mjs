import assert from "node:assert/strict";
import test from "node:test";
import { startNotificationWorker } from "./notification-worker.js";

function createQueuePool(delivery) {
  return {
    async connect() {
      return {
        async query(sql) {
          if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") return { rows: [] };
          if (sql.includes("FROM notification_deliveries d")) {
            return { rows: delivery.status === "PENDING" ? [{ ...delivery }] : [] };
          }
          if (sql.includes("SET status = 'PROCESSING'")) {
            delivery.status = "PROCESSING";
            delivery.attempt_count += 1;
            return { rows: [{ attempt_count: delivery.attempt_count }] };
          }
          throw new Error(`Unexpected query: ${sql}`);
        },
        release() {}
      };
    },
    async query(sql, values) {
      if (sql.includes("SET status = 'SENT'")) {
        delivery.status = "SENT";
        delivery.provider_message_id = values[1];
        return { rows: [] };
      }
      if (sql.includes("SET status = CASE")) {
        delivery.status = delivery.attempt_count >= delivery.max_attempts ? "FAILED" : "RETRY";
        delivery.last_error_code = values[2];
        return { rows: [] };
      }
      throw new Error(`Unexpected query: ${sql}`);
    }
  };
}

function makeDelivery(attemptCount = 0) {
  return {
    delivery_id: "delivery-1",
    recipient_email: "admin@example.test",
    attempt_count: attemptCount,
    max_attempts: 5,
    notification_type: "EMAIL_ADMIN",
    status: "PENDING"
  };
}

test("worker records a successful provider delivery", async () => {
  const delivery = makeDelivery();
  const pool = createQueuePool(delivery);
  let resolveSent;
  const sent = new Promise((resolve) => { resolveSent = resolve; });
  const worker = startNotificationWorker({
    pool,
    pollIntervalMs: 10,
    sendNotification: async () => {
      resolveSent();
      return { messageId: "provider-id" };
    }
  });

  await sent;
  await worker.stop();
  assert.equal(delivery.status, "SENT");
  assert.equal(delivery.provider_message_id, "provider-id");
  assert.equal(delivery.attempt_count, 1);
});

test("worker records retryable mail failures without leaking error text", async () => {
  const delivery = makeDelivery();
  const pool = createQueuePool(delivery);
  let resolveFailed;
  const failed = new Promise((resolve) => { resolveFailed = resolve; });
  const worker = startNotificationWorker({
    pool,
    pollIntervalMs: 10,
    sendNotification: async () => {
      const error = new Error("private SMTP response text");
      error.code = "EAUTH";
      throw error;
    }
  });
  const poll = setInterval(() => {
    if (delivery.status === "RETRY") {
      clearInterval(poll);
      resolveFailed();
    }
  }, 5);

  await failed;
  await worker.stop();
  assert.equal(delivery.status, "RETRY");
  assert.equal(delivery.last_error_code, "EAUTH");
});

test("worker marks a delivery failed after its configured attempts", async () => {
  const delivery = makeDelivery(4);
  const pool = createQueuePool(delivery);
  let resolveFailed;
  const failed = new Promise((resolve) => { resolveFailed = resolve; });
  const worker = startNotificationWorker({
    pool,
    pollIntervalMs: 10,
    sendNotification: async () => {
      const error = new Error("SMTP authentication failed");
      error.code = "EAUTH";
      throw error;
    }
  });
  const poll = setInterval(() => {
    if (delivery.status === "FAILED") {
      clearInterval(poll);
      resolveFailed();
    }
  }, 5);

  await failed;
  await worker.stop();
  assert.equal(delivery.status, "FAILED");
  assert.equal(delivery.attempt_count, 5);
});
