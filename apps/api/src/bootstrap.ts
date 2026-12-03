import type { Express } from "express";
import { AttendanceService } from "./attendance-service.js";
import { createApp } from "./app.js";
import { loadConfig, type AppConfig } from "./config.js";
import {
  createDatabase,
  runMigrations,
  seedDemoData,
  type Database,
} from "./database.js";
import { seedDemoAttendance } from "./demo-seed.js";
import { GeofenceService } from "./geofence-service.js";

export interface BootstrappedApi {
  app: Express;
  attendance: AttendanceService;
  config: AppConfig;
  database: Database;
}

export async function bootstrapApi(
  config = loadConfig(),
): Promise<BootstrappedApi> {
  const database = await createDatabase(config);
  await runMigrations(database);
  await seedDemoData(database, config);
  const attendance = new AttendanceService(database);
  await seedDemoAttendance(database, attendance, config);
  const geofence = new GeofenceService(database, attendance);
  const app = createApp(database, config, { attendance, geofence });
  return { app, attendance, config, database };
}
