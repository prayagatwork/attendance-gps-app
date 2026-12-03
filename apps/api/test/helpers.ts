import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { loadConfig, type AppConfig } from "../src/config.js";
import {
  createDatabase,
  runMigrations,
  type Database,
} from "../src/database.js";

export const FIXTURE = {
  adminId: "20000000-0000-4000-8000-000000000001",
  employeeId: "20000000-0000-4000-8000-000000000002",
  employee2Id: "20000000-0000-4000-8000-000000000003",
  hqId: "30000000-0000-4000-8000-000000000001",
  siteId: "30000000-0000-4000-8000-000000000002",
  password: "Testing@123",
} as const;

export interface TestContext {
  database: Database;
  config: AppConfig;
}

export async function createTestContext(): Promise<TestContext> {
  const config = loadConfig({
    nodeEnv: "test",
    jwtSecret: "test-secret-with-sufficient-length-for-unit-tests",
    databaseUrl: null,
    seedDemo: false,
    pgliteDataDir: "unused",
  });
  const database = await createDatabase(config, true);
  await runMigrations(database);
  const passwordHash = await hash(FIXTURE.password, 4);
  await database.transaction(async (tx) => {
    await tx.query(
      `INSERT INTO users(id, name, email, phone, password_hash, role, status) VALUES
       ($1, 'Test Admin', 'admin@test.local', NULL, $4, 'admin', 'active'),
       ($2, 'Test Employee', 'employee@test.local', NULL, $4, 'employee', 'active'),
       ($3, 'Other Employee', 'other@test.local', NULL, $4, 'employee', 'active')`,
      [FIXTURE.adminId, FIXTURE.employeeId, FIXTURE.employee2Id, passwordHash],
    );
    await tx.query(
      `INSERT INTO locations(id, name, address, latitude, longitude, radius_m, is_active, break_start, break_end, created_by) VALUES
       ($1, 'HQ', '1 Test Street', 12.9756, 77.6064, 120, true, '13:00', '14:00', $3),
       ($2, 'Site', '2 Test Street', 12.9850, 77.7374, 150, true, NULL, NULL, $3)`,
      [FIXTURE.hqId, FIXTURE.siteId, FIXTURE.adminId],
    );
    await tx.query(
      `INSERT INTO employee_location_assignments(id, user_id, location_id) VALUES
       ($1, $2, $3), ($4, $2, $5), ($6, $7, $3)`,
      [
        randomUUID(),
        FIXTURE.employeeId,
        FIXTURE.hqId,
        randomUUID(),
        FIXTURE.siteId,
        randomUUID(),
        FIXTURE.employee2Id,
      ],
    );
    await tx.query(
      `INSERT INTO attendance_policy(
        singleton, company_name, timezone, shift_start, shift_end, break_start, break_end,
        dwell_seconds, auto_close_mode, default_radius_m, min_radius_m, overtime_cap_percent,
        work_days, trackability_stale_minutes, updated_by
      ) VALUES (true, 'Test Company', 'Asia/Kolkata', '09:00', '18:00', '13:00', '14:00',
        60, 'shift_end', 120, 50, 100, ARRAY[1,2,3,4,5,6,7], 30, $1)`,
      [FIXTURE.adminId],
    );
  });
  return { database, config };
}
