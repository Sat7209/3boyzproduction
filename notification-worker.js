import {
  claimNextDelivery,
  markDeliveryFailed,
  markDeliverySent
} from "./database.js";

function safeErrorCode(error) {
  return /^[A-Za-z0-9_-]{1,64}$/.test(error?.code || "")
    ? error.code
    : "SMTP_SEND_FAILED";
}

export function startNotificationWorker({
  pool,
  sendNotification,
  pollIntervalMs = 2000,
  batchSize = 10
}) {
  let stopped = false;
  let running = false;
  let currentRun = Promise.resolve();

  const run = () => {
    if (stopped || running) return currentRun;
    running = true;
    currentRun = (async () => {
      for (let index = 0; index < batchSize && !stopped; index += 1) {
        let delivery;
        try {
          delivery = await claimNextDelivery(pool);
        } catch (error) {
          console.error("Notification queue read failed:", safeErrorCode(error));
          break;
        }
        if (!delivery) break;

        try {
          const result = await sendNotification(delivery);
          await markDeliverySent(pool, delivery.delivery_id, result.messageId);
        } catch (error) {
          try {
            const status = await markDeliveryFailed(pool, {
              ...delivery,
              errorCode: safeErrorCode(error)
            });
            console.warn(
              `Notification delivery ${delivery.delivery_id} ${status.toLowerCase()} (${safeErrorCode(error)}).`
            );
          } catch (recordError) {
            console.error(
              `Could not record notification delivery ${delivery.delivery_id} failure:`,
              safeErrorCode(recordError)
            );
          }
        }
      }
    })().finally(() => {
      running = false;
    });
    return currentRun;
  };

  const timer = setInterval(() => {
    void run();
  }, pollIntervalMs);
  timer.unref();
  void run();

  return {
    async stop() {
      stopped = true;
      clearInterval(timer);
      await currentRun;
    }
  };
}
