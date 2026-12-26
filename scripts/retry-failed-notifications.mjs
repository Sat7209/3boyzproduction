import { loadConfig } from "../config.js";
import { createDatabasePool } from "../database.js";

const config = loadConfig();
const pool = createDatabasePool(config);

try {
  const result = await pool.query(`
    UPDATE notification_deliveries
    SET status = 'RETRY',
        max_attempts = max_attempts + 5,
        next_attempt_at = NOW(),
        locked_until = NULL,
        updated_at = NOW()
    WHERE status = 'FAILED'
  `);
  console.log(`Queued ${result.rowCount} failed email deliveries for another retry cycle.`);
} catch (error) {
  console.error(`Could not queue failed email deliveries (${error.code || error.name}).`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
