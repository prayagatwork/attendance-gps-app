import { resolve } from "node:path";

export interface AppConfig {
  nodeEnv: "development" | "test" | "production";
  port: number;
  jwtSecret: string;
  jwtExpiresIn: string;
  databaseUrl: string | null;
  pgliteDataDir: string;
  corsOrigins: string[];
  seedDemo: boolean;
  demoAdminPassword: string;
  demoEmployeePassword: string;
}

function envBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return value.toLowerCase() === "true";
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const nodeEnv = (process.env.NODE_ENV ??
    "development") as AppConfig["nodeEnv"];
  const jwtSecret =
    process.env.JWT_SECRET ?? "fieldmark-local-development-secret-change-me";
  const databaseUrl = process.env.DATABASE_URL || null;

  const config: AppConfig = {
    nodeEnv,
    port: Number(process.env.PORT ?? 4000),
    jwtSecret,
    jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? "12h",
    databaseUrl,
    pgliteDataDir: resolve(
      process.cwd(),
      process.env.PGLITE_DATA_DIR ?? ".data/fieldmark",
    ),
    corsOrigins: (
      process.env.CORS_ORIGINS ?? "http://localhost:5173,http://localhost:8081"
    )
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
    seedDemo: envBoolean(process.env.SEED_DEMO, nodeEnv !== "production"),
    demoAdminPassword: process.env.DEMO_ADMIN_PASSWORD ?? "Admin@123",
    demoEmployeePassword: process.env.DEMO_EMPLOYEE_PASSWORD ?? "Employee@123",
    ...overrides,
  };

  if (config.nodeEnv === "production" && !config.databaseUrl) {
    throw new Error("DATABASE_URL must be set to PostgreSQL in production");
  }
  if (
    config.nodeEnv === "production" &&
    (config.jwtSecret.includes("change-me") || config.jwtSecret.length < 32)
  ) {
    throw new Error(
      "JWT_SECRET must be a strong, unique value of at least 32 characters in production",
    );
  }
  return config;
}
