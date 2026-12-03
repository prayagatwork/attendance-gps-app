import { mkdir, readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { hash } from "bcryptjs";
import pg from "pg";
import type { AppConfig } from "./config.js";

export type DbRow = Record<string, unknown>;

export interface DbResult<T extends DbRow = DbRow> {
  rows: T[];
  rowCount: number;
}

export interface DbQueryable {
  query<T extends DbRow = DbRow>(
    sql: string,
    params?: readonly unknown[],
  ): Promise<DbResult<T>>;
  exec(sql: string): Promise<void>;
}

export interface Database extends DbQueryable {
  readonly kind: "pglite" | "postgres";
  transaction<T>(callback: (tx: DbQueryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

class PGliteQueryable implements DbQueryable {
  constructor(protected readonly client: Pick<PGlite, "query" | "exec">) {}

  async query<T extends DbRow>(
    sql: string,
    params: readonly unknown[] = [],
  ): Promise<DbResult<T>> {
    const result = await this.client.query<T>(sql, [...params]);
    return {
      rows: result.rows,
      rowCount:
        result.rows.length > 0
          ? result.rows.length
          : (result.affectedRows ?? 0),
    };
  }

  async exec(sql: string): Promise<void> {
    await this.client.exec(sql);
  }
}

class PGliteDatabase extends PGliteQueryable implements Database {
  readonly kind = "pglite" as const;

  constructor(private readonly db: PGlite) {
    super(db);
  }

  async transaction<T>(callback: (tx: DbQueryable) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => callback(new PGliteQueryable(tx)));
  }

  async close(): Promise<void> {
    await this.db.close();
  }
}

class PgQueryable implements DbQueryable {
  constructor(protected readonly client: pg.Pool | pg.PoolClient) {}

  async query<T extends DbRow>(
    sql: string,
    params: readonly unknown[] = [],
  ): Promise<DbResult<T>> {
    const result = await this.client.query(sql, [...params]);
    return { rows: result.rows as T[], rowCount: result.rowCount ?? 0 };
  }

  async exec(sql: string): Promise<void> {
    await this.client.query(sql);
  }
}

class PostgresDatabase extends PgQueryable implements Database {
  readonly kind = "postgres" as const;

  constructor(private readonly pool: pg.Pool) {
    super(pool);
  }

  async transaction<T>(callback: (tx: DbQueryable) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const value = await callback(new PgQueryable(client));
      await client.query("COMMIT");
      return value;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export async function createDatabase(
  config: AppConfig,
  inMemory = false,
): Promise<Database> {
  if (config.databaseUrl && !inMemory) {
    return new PostgresDatabase(
      new pg.Pool({
        connectionString: config.databaseUrl,
        connectionTimeoutMillis: 10_000,
        idleTimeoutMillis: 10_000,
        keepAlive: true,
        max: config.nodeEnv === "production" ? 3 : 10,
      }),
    );
  }
  if (!inMemory) await mkdir(config.pgliteDataDir, { recursive: true });
  const pglite = inMemory
    ? await PGlite.create()
    : await PGlite.create(config.pgliteDataDir);
  return new PGliteDatabase(pglite);
}

export async function runMigrations(database: Database): Promise<void> {
  const migrationsDirectory = fileURLToPath(
    new URL("./migrations/", import.meta.url),
  );
  const files = (await readdir(migrationsDirectory))
    .filter((file) => file.endsWith(".sql"))
    .sort();
  const migrations = await Promise.all(
    files.map(async (file) => ({
      file,
      sql: await readFile(
        new URL(`./migrations/${file}`, import.meta.url),
        "utf8",
      ),
    })),
  );

  await database.transaction(async (tx) => {
    if (database.kind === "postgres") {
      await tx.query("SELECT pg_advisory_xact_lock($1)", [1_180_131_771]);
    }
    await tx.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version text PRIMARY KEY,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);

    for (const migration of migrations) {
      const existing = await tx.query<{ version: string }>(
        "SELECT version FROM schema_migrations WHERE version = $1",
        [migration.file],
      );
      if (existing.rowCount > 0) continue;

      await tx.exec(migration.sql);
      await tx.query("INSERT INTO schema_migrations(version) VALUES ($1)", [
        migration.file,
      ]);
    }
  });
}

const DEMO_IDS = {
  admin: "00000000-0000-4000-8000-000000000001",
  employee1: "00000000-0000-4000-8000-000000000002",
  employee2: "00000000-0000-4000-8000-000000000003",
  hq: "10000000-0000-4000-8000-000000000001",
  site: "10000000-0000-4000-8000-000000000002",
} as const;

export async function seedDemoData(
  database: Database,
  config: AppConfig,
): Promise<void> {
  if (!config.seedDemo) return;
  const countResult = await database.query<{ count: string }>(
    "SELECT count(*)::text AS count FROM users",
  );
  if (Number(countResult.rows[0]?.count ?? 0) > 0) return;

  const [adminHash, employeeHash] = await Promise.all([
    hash(config.demoAdminPassword, 12),
    hash(config.demoEmployeePassword, 12),
  ]);

  await database.transaction(async (tx) => {
    await tx.query(
      `INSERT INTO users(
         id, name, email, phone, password_hash, role, status,
         monthly_salary, salary_currency
       ) VALUES
       ($1, 'Demo Administrator', 'admin@fieldmark.local', '+91 90000 00001', $2, 'admin', 'active', 0, 'INR'),
       ($3, 'Aisha Mehta', 'aisha@fieldmark.local', '+91 90000 00002', $4, 'employee', 'active', 65000, 'INR'),
       ($5, 'Rahul Nair', 'rahul@fieldmark.local', '+91 90000 00003', $4, 'employee', 'active', 52000, 'INR')`,
      [
        DEMO_IDS.admin,
        adminHash,
        DEMO_IDS.employee1,
        employeeHash,
        DEMO_IDS.employee2,
      ],
    );
    await tx.query(
      `INSERT INTO locations(id, name, address, latitude, longitude, radius_m, is_active, break_start, break_end, created_by)
       VALUES
       ($1, 'Fieldmark HQ', 'MG Road, Bengaluru, Karnataka', 12.9756, 77.6064, 120, true, '13:00', '14:00', $3),
       ($2, 'Whitefield Project Site', 'ITPL Main Road, Whitefield, Bengaluru', 12.9850, 77.7374, 150, true, '13:00', '14:00', $3)`,
      [DEMO_IDS.hq, DEMO_IDS.site, DEMO_IDS.admin],
    );
    await tx.query(
      `INSERT INTO employee_location_assignments(id, user_id, location_id) VALUES
       ($1, $2, $3), ($4, $2, $5), ($6, $7, $5)`,
      [
        randomUUID(),
        DEMO_IDS.employee1,
        DEMO_IDS.hq,
        randomUUID(),
        DEMO_IDS.site,
        randomUUID(),
        DEMO_IDS.employee2,
      ],
    );
    await tx.query(
      `INSERT INTO attendance_policy(
        singleton, company_name, timezone, shift_start, shift_end, break_start, break_end,
        dwell_seconds, auto_close_mode, default_radius_m, min_radius_m,
        overtime_cap_percent, work_days, trackability_stale_minutes, updated_by
      ) VALUES (true, 'Fieldmark Demo Company', 'Asia/Kolkata', '09:00', '18:00', '13:00', '14:00',
        60, 'shift_end', 120, 50, 100, ARRAY[1,2,3,4,5], 30, $1)`,
      [DEMO_IDS.admin],
    );
    await tx.query(
      `INSERT INTO device_trackability(user_id, state, platform, permission, services_enabled, last_heartbeat_at, last_sync_at)
       VALUES ($1, 'trackable', 'ios', 'always', true, now(), now()),
              ($2, 'permission_denied', 'android', 'denied', true, now(), now())`,
      [DEMO_IDS.employee1, DEMO_IDS.employee2],
    );
    await tx.query(
      `INSERT INTO audit_logs(id, actor_id, actor_name, action, target_type, target_id, metadata_json)
       VALUES ($1, $2, 'System seed', 'demo.seeded', 'system', 'demo', $3::jsonb)`,
      [
        randomUUID(),
        DEMO_IDS.admin,
        JSON.stringify({ accounts: 3, locations: 2 }),
      ],
    );
  });
}
