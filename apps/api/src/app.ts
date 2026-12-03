import express, { type Express, type RequestHandler } from "express";
import cors from "cors";
import helmet from "helmet";
import type { AppConfig } from "./config.js";
import type { Database } from "./database.js";
import { createAuthenticate, requireRole } from "./auth.js";
import { errorHandler, notFoundHandler } from "./errors.js";
import { AttendanceService } from "./attendance-service.js";
import { GeofenceService } from "./geofence-service.js";
import { createAuthRouter } from "./routes/auth-routes.js";
import { createMeRouter, createMobileRouter } from "./routes/mobile-routes.js";
import { createAdminCrudRouter } from "./routes/admin-crud-routes.js";
import { createAdminReportRouter } from "./routes/admin-report-routes.js";
import { getMobileRelease } from "./mobile-release.js";

export interface AppServices {
  attendance: AttendanceService;
  geofence: GeofenceService;
}

export function createApp(
  database: Database,
  config: AppConfig,
  services?: AppServices,
): Express {
  const attendance = services?.attendance ?? new AttendanceService(database);
  const geofence =
    services?.geofence ?? new GeofenceService(database, attendance);
  const authenticate = createAuthenticate(database, config);
  const app = express();
  const createHelmet = helmet as unknown as () => RequestHandler;

  app.disable("x-powered-by");
  app.use(createHelmet());
  app.use(
    cors({
      credentials: true,
      origin(origin, callback) {
        if (!origin || config.corsOrigins.includes(origin))
          return callback(null, true);
        return callback(null, false);
      },
    }),
  );
  app.use(express.json({ limit: "1mb" }));

  if (config.nodeEnv === "production") {
    let lastAutoCloseAt = 0;
    let autoClose: Promise<number> | null = null;
    app.use("/api", async (_request, _response, next) => {
      try {
        const now = Date.now();
        if (!autoClose && now - lastAutoCloseAt >= 60_000) {
          lastAutoCloseAt = now;
          autoClose = attendance.autoCloseDue().finally(() => {
            autoClose = null;
          });
        }
        if (autoClose) await autoClose;
        next();
      } catch (error) {
        next(error);
      }
    });
  }

  app.get("/api/health", async (_request, response) => {
    await database.query("SELECT 1");
    response.json({
      status: "ok",
      database: database.kind,
      timestamp: new Date().toISOString(),
    });
  });
  app.get("/api/mobile-release", async (_request, response) => {
    response.json(await getMobileRelease(database));
  });
  app.use("/api/auth", createAuthRouter(database, config, authenticate));
  app.use(
    "/api/mobile",
    authenticate,
    requireRole("employee"),
    createMobileRouter(database, geofence, attendance),
  );
  app.use("/api", authenticate, createMeRouter(database, attendance));
  app.use(
    "/api/admin",
    authenticate,
    requireRole("admin"),
    createAdminCrudRouter(database, attendance),
  );
  app.use(
    "/api/admin",
    authenticate,
    requireRole("admin"),
    createAdminReportRouter(database, attendance),
  );

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
