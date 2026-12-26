import assert from "node:assert/strict";
import test from "node:test";
import { createAppServer } from "./server.mjs";

const validEnquiry = {
  name: "Local Test",
  phone: "+91 98765 43210",
  eventType: "Wedding",
  eventDate: "2027-01-10",
  eventLocation: "Ranchi",
  email: "test@example.com",
  message: "Testing local enquiry persistence.",
  consent: true,
  website: ""
};

async function startTestServer(t, options) {
  const server = createAppServer(options);
  server.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });
  return `http://127.0.0.1:${server.address().port}`;
}

test("serves the site and persists a validated enquiry before confirming", async (t) => {
  const persisted = [];
  const baseUrl = await startTestServer(t, {
    saveEnquiry: async (enquiry) => {
      persisted.push({ ...enquiry, status: "NEW" });
    },
    checkDatabase: async () => {}
  });

  const page = await fetch(baseUrl);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /3Boyz Production/);
  const health = await fetch(`${baseUrl}/api/health`);
  assert.deepEqual(await health.json(), { status: "ok" });

  const response = await fetch(`${baseUrl}/api/enquiries`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(validEnquiry)
  });
  assert.equal(response.status, 201);
  assert.match((await response.json()).message, /received/);
  assert.equal(persisted.length, 1);
  assert.equal(persisted[0].name, validEnquiry.name);
  assert.equal(persisted[0].status, "NEW");
});

test("rejects unconsented, honeypot, and invalid enquiries without persistence", async (t) => {
  let saveCalls = 0;
  const baseUrl = await startTestServer(t, {
    saveEnquiry: async () => { saveCalls += 1; }
  });

  for (const input of [
    { ...validEnquiry, consent: false },
    { ...validEnquiry, website: "spam bot" },
    { ...validEnquiry, eventType: "not a real event" }
  ]) {
    const response = await fetch(`${baseUrl}/api/enquiries`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input)
    });
    assert.equal(response.status, 400);
  }
  assert.equal(saveCalls, 0);
});

test("does not return success when PostgreSQL persistence fails", async (t) => {
  const baseUrl = await startTestServer(t, {
    saveEnquiry: async () => {
      throw Object.assign(new Error("database unavailable"), { code: "ECONNREFUSED" });
    }
  });
  const response = await fetch(`${baseUrl}/api/enquiries`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(validEnquiry)
  });
  assert.equal(response.status, 500);
  assert.match((await response.json()).error, /couldn't save/i);
});

test("does not expose backend source through static file routes", async (t) => {
  const baseUrl = await startTestServer(t, { saveEnquiry: async () => {} });
  const response = await fetch(`${baseUrl}/server.mjs`);
  assert.equal(response.status, 404);
});
