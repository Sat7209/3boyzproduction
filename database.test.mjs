import assert from "node:assert/strict";
import test from "node:test";
import { persistEnquiry } from "./database.js";

const enquiry = {
  name: "Local Test",
  phone: "+91 98765 43210",
  eventType: "Wedding",
  eventDate: "2027-01-10",
  eventLocation: "Ranchi",
  email: "customer@example.test",
  message: "Testing database queue creation.",
  consent: true
};

function createTransactionPool({ failOnNotificationEvent = false } = {}) {
  const queries = [];
  const client = {
    async query(sql) {
      queries.push(sql.trim());
      if (sql.includes("INSERT INTO enquiries")) {
        return { rows: [{ id: "enquiry-1", status: "NEW", created_at: "2026-12-26T00:00:00Z" }] };
      }
      if (failOnNotificationEvent && sql.includes("INSERT INTO notification_events")) {
        throw new Error("queue insert failed");
      }
      return { rows: [] };
    },
    release() {
      queries.push("RELEASE");
    }
  };
  return {
    queries,
    async connect() { return client; }
  };
}

test("commits enquiry and admin/customer notification rows in the same transaction", async () => {
  const pool = createTransactionPool();
  const result = await persistEnquiry(pool, enquiry, ["admin@example.test", "owner@example.test"]);
  const sql = pool.queries.join("\n");

  assert.equal(result.status, "NEW");
  assert.ok(sql.indexOf("BEGIN") < sql.indexOf("INSERT INTO enquiries"));
  assert.equal(pool.queries.filter((query) => query.includes("INSERT INTO notification_events")).length, 2);
  assert.equal(pool.queries.filter((query) => query.includes("INSERT INTO notification_deliveries")).length, 3);
  assert.ok(sql.lastIndexOf("COMMIT") > sql.lastIndexOf("INSERT INTO notification_deliveries"));
  assert.ok(sql.includes("RELEASE"));
});

test("rolls back an enquiry if notification events cannot be persisted", async () => {
  const pool = createTransactionPool({ failOnNotificationEvent: true });
  await assert.rejects(
    persistEnquiry(pool, enquiry, ["admin@example.test"]),
    /queue insert failed/
  );
  assert.ok(pool.queries.includes("ROLLBACK"));
  assert.ok(pool.queries.includes("RELEASE"));
  assert.ok(!pool.queries.includes("COMMIT"));
});
