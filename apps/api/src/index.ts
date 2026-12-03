import "dotenv/config";
import { createServer } from "node:http";
import { bootstrapApi } from "./bootstrap.js";

const { app, attendance, config, database } = await bootstrapApi();
const server = createServer(app);

const autoCloseTimer = setInterval(() => {
  void attendance
    .autoCloseDue()
    .catch((error) => console.error("Auto-close job failed", error));
}, 60_000);
autoCloseTimer.unref();

server.listen(config.port, () => {
  console.log(`Fieldmark API listening on http://localhost:${config.port}/api`);
  console.log(`Database adapter: ${database.kind}`);
  if (config.seedDemo) {
    console.log(
      "Demo admin: admin@fieldmark.local / configured DEMO_ADMIN_PASSWORD",
    );
    console.log(
      "Demo employee: aisha@fieldmark.local / configured DEMO_EMPLOYEE_PASSWORD",
    );
  }
});

async function shutdown(signal: string): Promise<void> {
  console.log(`${signal} received, shutting down`);
  clearInterval(autoCloseTimer);
  server.close(async () => {
    await database.close();
    process.exit(0);
  });
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
