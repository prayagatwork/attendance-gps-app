import { Router } from "express";
import { compare } from "bcryptjs";
import { z } from "zod";
import type { AppConfig } from "../config.js";
import type { Database } from "../database.js";
import { ApiError } from "../errors.js";
import {
  authenticatedUser,
  issueAuthSession,
  revokeRefreshSession,
  refreshAuthSession,
  signAccessToken,
} from "../auth.js";
import { mapUser } from "../mappers.js";
import type { AuthenticatedRequest, AuthUser } from "../types.js";

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(320),
  password: z.string().min(8).max(200),
});

const refreshTokenSchema = z.object({
  refreshToken: z.string().min(1).max(512),
});

async function userSummary(database: Database, userId: string) {
  const result = await database.query(
    `SELECT u.id, u.name, u.email, u.phone, u.role, u.status, u.created_at,
            u.monthly_salary, u.salary_currency,
            COALESCE(array_agg(a.location_id) FILTER (WHERE a.location_id IS NOT NULL), ARRAY[]::uuid[]) AS location_ids
     FROM users u LEFT JOIN employee_location_assignments a ON a.user_id = u.id
     WHERE u.id = $1 GROUP BY u.id`,
    [userId],
  );
  if (!result.rows[0])
    throw new ApiError(404, "USER_NOT_FOUND", "User was not found");
  return mapUser(result.rows[0]);
}

export function createAuthRouter(
  database: Database,
  config: AppConfig,
  authenticate: import("express").RequestHandler,
): Router {
  const router = Router();

  router.post("/login", async (request, response) => {
    const input = loginSchema.parse(request.body);
    const result = await database.query<{
      id: string;
      name: string;
      email: string;
      role: AuthUser["role"];
      status: AuthUser["status"];
      password_hash: string;
    }>(
      "SELECT id, name, email, role, status, password_hash FROM users WHERE lower(email) = lower($1)",
      [input.email],
    );
    const user = result.rows[0];
    if (!user || !(await compare(input.password, user.password_hash))) {
      throw new ApiError(
        401,
        "INVALID_CREDENTIALS",
        "Email or password is incorrect",
      );
    }
    if (user.status !== "active")
      throw new ApiError(403, "ACCOUNT_INACTIVE", "This account is not active");
    const issued = await database.transaction(async (tx) => {
      const current = await tx.query<{
        id: string;
        name: string;
        email: string;
        role: AuthUser["role"];
        status: AuthUser["status"];
        password_hash: string;
      }>(
        `SELECT id, name, email, role, status, password_hash
         FROM users WHERE id = $1 FOR UPDATE`,
        [user.id],
      );
      const lockedUser = current.rows[0];
      if (!lockedUser || lockedUser.password_hash !== user.password_hash) {
        throw new ApiError(
          401,
          "INVALID_CREDENTIALS",
          "Email or password is incorrect",
        );
      }
      if (lockedUser.status !== "active") {
        throw new ApiError(
          403,
          "ACCOUNT_INACTIVE",
          "This account is not active",
        );
      }
      return {
        user: lockedUser,
        session: await issueAuthSession(tx, lockedUser.id),
      };
    });
    const summary = await userSummary(database, issued.user.id);
    response.json({
      token: signAccessToken(issued.user, issued.session.sessionId, config),
      refreshToken: issued.session.refreshToken,
      user: summary,
    });
  });

  router.post("/refresh", async (request, response) => {
    const { refreshToken } = refreshTokenSchema.parse(request.body);
    const refreshed = await refreshAuthSession(database, refreshToken);
    if (refreshed.kind === "invalid") {
      throw new ApiError(
        401,
        "INVALID_REFRESH_TOKEN",
        "The refresh token is invalid or has been revoked",
      );
    }
    if (refreshed.kind === "inactive") {
      throw new ApiError(403, "ACCOUNT_INACTIVE", "This account is not active");
    }
    response.json({
      token: signAccessToken(refreshed.user, refreshed.sessionId, config),
      refreshToken: refreshed.refreshToken,
      user: await userSummary(database, refreshed.user.id),
    });
  });

  router.post("/logout", async (request, response) => {
    const { refreshToken } = refreshTokenSchema.parse(request.body);
    await revokeRefreshSession(database, refreshToken);
    response.status(204).end();
  });

  router.get(
    "/me",
    authenticate,
    async (request: AuthenticatedRequest, response) => {
      const user = authenticatedUser(request);
      response.json(await userSummary(database, user.id));
    },
  );

  return router;
}
