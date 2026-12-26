import { randomUUID } from "node:crypto";
import { Pool } from "pg";

export function createDatabasePool(config) {
  if (!config.databaseUrl) {
    throw new Error("DATABASE_URL is missing. Copy .env.example to .env and configure PostgreSQL.");
  }

  return new Pool({
    connectionString: config.databaseUrl,
    ssl: config.databaseSsl ? { rejectUnauthorized: true } : undefined,
    max: 10,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000
  });
}

export async function initializeDatabase(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS enquiries (
      id UUID PRIMARY KEY,
      name VARCHAR(100) NOT NULL,
      phone VARCHAR(20) NOT NULL,
      event_type VARCHAR(40) NOT NULL,
      event_date DATE NOT NULL,
      event_location VARCHAR(120) NOT NULL,
      email VARCHAR(254),
      message VARCHAR(1500) NOT NULL,
      consent BOOLEAN NOT NULL CHECK (consent = TRUE),
      status VARCHAR(20) NOT NULL DEFAULT 'NEW'
        CHECK (status IN ('NEW', 'CONTACTED', 'QUALIFIED', 'BOOKED', 'CLOSED', 'SPAM')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS notification_events (
      id UUID PRIMARY KEY,
      enquiry_id UUID NOT NULL REFERENCES enquiries(id) ON DELETE RESTRICT,
      event_type VARCHAR(40) NOT NULL
        CHECK (event_type IN ('EMAIL_ADMIN', 'EMAIL_CUSTOMER')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS notification_deliveries (
      id UUID PRIMARY KEY,
      event_id UUID NOT NULL REFERENCES notification_events(id) ON DELETE RESTRICT,
      channel VARCHAR(20) NOT NULL DEFAULT 'EMAIL' CHECK (channel = 'EMAIL'),
      recipient_email VARCHAR(254),
      status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (status IN ('PENDING', 'PROCESSING', 'RETRY', 'SENT', 'FAILED')),
      provider_message_id VARCHAR(500),
      attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
      max_attempts INTEGER NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
      next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_attempt_at TIMESTAMPTZ,
      locked_until TIMESTAMPTZ,
      delivered_at TIMESTAMPTZ,
      last_error_code VARCHAR(64),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS notification_deliveries_queue_idx
    ON notification_deliveries (status, next_attempt_at, created_at)
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS notification_events_enquiry_idx
    ON notification_events (enquiry_id, created_at)
  `);
}

export async function persistEnquiry(pool, enquiry, adminEmails) {
  const client = await pool.connect();
  const id = randomUUID();

  try {
    await client.query("BEGIN");
    const result = await client.query(`
      INSERT INTO enquiries (
        id, name, phone, event_type, event_date, event_location, email, message, consent, status
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE, 'NEW')
      RETURNING id, status, created_at
    `, [
      id,
      enquiry.name,
      enquiry.phone,
      enquiry.eventType,
      enquiry.eventDate,
      enquiry.eventLocation,
      enquiry.email || null,
      enquiry.message
    ]);

    const notificationEvents = [
      {
        type: "EMAIL_ADMIN",
        recipients: adminEmails.length ? adminEmails : [null]
      }
    ];
    if (enquiry.email) {
      notificationEvents.push({ type: "EMAIL_CUSTOMER", recipients: [enquiry.email] });
    }

    for (const notification of notificationEvents) {
      const eventId = randomUUID();
      await client.query(
        "INSERT INTO notification_events (id, enquiry_id, event_type) VALUES ($1, $2, $3)",
        [eventId, id, notification.type]
      );
      for (const recipient of notification.recipients) {
        await client.query(`
          INSERT INTO notification_deliveries (id, event_id, recipient_email, status)
          VALUES ($1, $2, $3, 'PENDING')
        `, [randomUUID(), eventId, recipient]);
      }
    }

    await client.query("COMMIT");
    return result.rows[0];
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function claimNextDelivery(pool) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query(`
      SELECT
        d.id AS delivery_id,
        d.event_id,
        d.recipient_email,
        d.attempt_count,
        d.max_attempts,
        e.event_type AS notification_type,
        q.name,
        q.phone,
        q.event_type,
        q.event_date,
        q.event_location,
        q.email,
        q.message
      FROM notification_deliveries d
      JOIN notification_events e ON e.id = d.event_id
      JOIN enquiries q ON q.id = e.enquiry_id
      WHERE d.attempt_count < d.max_attempts
        AND (
          (d.status IN ('PENDING', 'RETRY') AND d.next_attempt_at <= NOW())
          OR (d.status = 'PROCESSING' AND d.locked_until < NOW())
        )
      ORDER BY d.created_at
      LIMIT 1
      FOR UPDATE OF d SKIP LOCKED
    `);
    if (!result.rows.length) {
      await client.query("COMMIT");
      return null;
    }

    const delivery = result.rows[0];
    const claimed = await client.query(`
      UPDATE notification_deliveries
      SET status = 'PROCESSING',
          attempt_count = attempt_count + 1,
          last_attempt_at = NOW(),
          locked_until = NOW() + INTERVAL '2 minutes',
          last_error_code = NULL,
          updated_at = NOW()
      WHERE id = $1
      RETURNING attempt_count
    `, [delivery.delivery_id]);
    await client.query("COMMIT");
    return { ...delivery, attempt_count: claimed.rows[0].attempt_count };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function markDeliverySent(pool, deliveryId, providerMessageId) {
  await pool.query(`
    UPDATE notification_deliveries
    SET status = 'SENT',
        provider_message_id = $2,
        delivered_at = NOW(),
        locked_until = NULL,
        last_error_code = NULL,
        updated_at = NOW()
    WHERE id = $1 AND status = 'PROCESSING'
  `, [deliveryId, providerMessageId || null]);
}

export async function markDeliveryFailed(pool, delivery) {
  const code = /^[A-Za-z0-9_-]{1,64}$/.test(delivery.errorCode || "")
    ? delivery.errorCode
    : "SMTP_SEND_FAILED";
  const backoffSeconds = Math.min(900, 30 * (2 ** Math.min(delivery.attempt_count - 1, 5)));
  await pool.query(`
    UPDATE notification_deliveries
    SET status = CASE WHEN attempt_count >= max_attempts THEN 'FAILED' ELSE 'RETRY' END,
        next_attempt_at = CASE
          WHEN attempt_count >= max_attempts THEN NOW()
          ELSE NOW() + ($2 * INTERVAL '1 second')
        END,
        locked_until = NULL,
        last_error_code = $3,
        updated_at = NOW()
    WHERE id = $1 AND status = 'PROCESSING'
  `, [delivery.delivery_id, backoffSeconds, code]);
  return delivery.attempt_count >= delivery.max_attempts ? "FAILED" : "RETRY";
}
