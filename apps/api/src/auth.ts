import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import type { NextFunction, RequestHandler, Response } from "express";
import jwt, { type JwtPayload, type SignOptions } from "jsonwebtoken";
import type { AppConfig } from "./config.js";
import type { Database, DbQueryable } from "./database.js";
import { ApiError } from "./errors.js";
import type { AuthenticatedRequest, AuthUser, Role } from "./types.js";

interface FieldmarkClaims extends JwtPayload {
  sub: string;
  role: Role;
  sid: string;
}

const REFRESH_TOKEN_PATTERN =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\.([A-Za-z0-9_-]{64,128})$/i;
type AuthSessionState = {
  session_id: string;
  user_id: string;
  current_token_hash: string;
  revoked_at: string | Date | null;
};
type AuthUserRow = AuthUser & Record<string, unknown>;

export interface IssuedAuthSession {
  sessionId: string;
  refreshToken: string;
}

export type RefreshResult =
  | {
      kind: "ok";
      sessionId: string;
      refreshToken: string;
      user: AuthUser;
    }
  | { kind: "invalid" }
  | { kind: "inactive" };

function hashRefreshToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function parseRefreshToken(
  token: string,
): { sessionId: string; tokenHash: string } | null {
  const match = REFRESH_TOKEN_PATTERN.exec(token);
  if (!match) return null;
  return { sessionId: match[1]!, tokenHash: hashRefreshToken(token) };
}

function tokenHashesMatch(actual: string, expected: string | null): boolean {
  if (
    !expected ||
    !/^[0-9a-f]{64}$/.test(actual) ||
    !/^[0-9a-f]{64}$/.test(expected)
  ) {
    return false;
  }
  return timingSafeEqual(
    Buffer.from(actual, "hex"),
    Buffer.from(expected, "hex"),
  );
}

function generateRefreshToken(sessionId: string): {
  refreshToken: string;
  tokenHash: string;
} {
  const refreshToken = `${sessionId}.${randomBytes(64).toString("base64url")}`;
  return { refreshToken, tokenHash: hashRefreshToken(refreshToken) };
}

export async function issueAuthSession(
  tx: DbQueryable,
  userId: string,
): Promise<IssuedAuthSession> {
  const sessionId = randomUUID();
  const token = generateRefreshToken(sessionId);
  await tx.query(
    `INSERT INTO auth_sessions(id, user_id, current_token_hash)
     VALUES ($1, $2, $3)`,
    [sessionId, userId, token.tokenHash],
  );
  return { sessionId, refreshToken: token.refreshToken };
}

export async function refreshAuthSession(
  database: Database,
  refreshToken: string,
): Promise<RefreshResult> {
  const parsed = parseRefreshToken(refreshToken);
  if (!parsed) return { kind: "invalid" };

  return database.transaction(async (tx) => {
    const ownerResult = await tx.query<{ user_id: string }>(
      "SELECT user_id FROM auth_sessions WHERE id = $1",
      [parsed.sessionId],
    );
    const owner = ownerResult.rows[0];
    if (!owner) return { kind: "invalid" } as const;

    // Account mutations lock users before sessions, so use the same order here.
    const userResult = await tx.query<AuthUserRow>(
      `SELECT id, name, email, role, status
       FROM users WHERE id = $1 FOR UPDATE`,
      [owner.user_id],
    );
    const sessionResult = await tx.query<AuthSessionState>(
      `SELECT id AS session_id, user_id, current_token_hash, revoked_at
       FROM auth_sessions
       WHERE id = $1 AND user_id = $2
       FOR UPDATE`,
      [parsed.sessionId, owner.user_id],
    );
    const user = userResult.rows[0];
    const session = sessionResult.rows[0];
    if (!user || !session) return { kind: "invalid" } as const;

    if (
      !tokenHashesMatch(parsed.tokenHash, session.current_token_hash) ||
      session.revoked_at
    ) {
      return { kind: "invalid" } as const;
    }

    if (user.status !== "active") {
      await tx.query(
        `UPDATE auth_sessions
         SET revoked_at = COALESCE(revoked_at, now()),
             revoke_reason = COALESCE(revoke_reason, 'account_inactive')
         WHERE id = $1`,
        [session.session_id],
      );
      return { kind: "inactive" } as const;
    }

    await tx.query(
      `UPDATE auth_sessions
       SET last_refreshed_at = now()
       WHERE id = $1`,
      [session.session_id],
    );

    return {
      kind: "ok",
      sessionId: session.session_id,
      // A stable, revocable token makes refresh retries idempotent. If a
      // response or secure-storage write is lost, the client can safely retry.
      refreshToken,
      user,
    } as const;
  });
}

export async function revokeRefreshSession(
  database: Database,
  refreshToken: string,
): Promise<void> {
  const parsed = parseRefreshToken(refreshToken);
  if (!parsed) return;

  await database.transaction(async (tx) => {
    const result = await tx.query<{ current_token_hash: string }>(
      `SELECT current_token_hash FROM auth_sessions WHERE id = $1 FOR UPDATE`,
      [parsed.sessionId],
    );
    const row = result.rows[0];
    if (!row || !tokenHashesMatch(parsed.tokenHash, row.current_token_hash)) {
      return;
    }
    await tx.query(
      `UPDATE auth_sessions
       SET revoked_at = COALESCE(revoked_at, now()),
           revoke_reason = COALESCE(revoke_reason, 'logout')
       WHERE id = $1`,
      [parsed.sessionId],
    );
  });
}

export async function revokeUserSessions(
  tx: DbQueryable,
  userId: string,
  reason: "account_inactive" | "credentials_reset",
): Promise<void> {
  await tx.query(
    `UPDATE auth_sessions
     SET revoked_at = COALESCE(revoked_at, now()),
         revoke_reason = COALESCE(revoke_reason, $2)
     WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId, reason],
  );
}

export function signAccessToken(
  user: AuthUser,
  sessionId: string,
  config: AppConfig,
): string {
  return jwt.sign({ role: user.role, sid: sessionId }, config.jwtSecret, {
    subject: user.id,
    issuer: "fieldmark-api",
    audience: "fieldmark-clients",
    expiresIn: config.jwtExpiresIn as SignOptions["expiresIn"],
  });
}

export function createAuthenticate(
  database: Database,
  config: AppConfig,
): RequestHandler {
  return async (
    request: AuthenticatedRequest,
    _response: Response,
    next: NextFunction,
  ) => {
    try {
      const authorization = request.header("authorization");
      if (!authorization?.startsWith("Bearer ")) {
        throw new ApiError(
          401,
          "AUTH_REQUIRED",
          "A valid bearer token is required",
        );
      }
      const claims = jwt.verify(authorization.slice(7), config.jwtSecret, {
        issuer: "fieldmark-api",
        audience: "fieldmark-clients",
      }) as FieldmarkClaims;
      if (
        typeof claims.sub !== "string" ||
        typeof claims.sid !== "string" ||
        (claims.role !== "admin" && claims.role !== "employee")
      ) {
        throw new ApiError(401, "INVALID_TOKEN", "The bearer token is invalid");
      }
      const result = await database.query<{
        id: string;
        name: string;
        email: string;
        role: Role;
        status: AuthUser["status"];
      }>(
        `SELECT u.id, u.name, u.email, u.role, u.status
         FROM users u
         JOIN auth_sessions s ON s.user_id = u.id
         WHERE u.id = $1 AND s.id = $2 AND s.revoked_at IS NULL`,
        [claims.sub, claims.sid],
      );
      const user = result.rows[0];
      if (!user || user.status !== "active" || user.role !== claims.role) {
        throw new ApiError(
          401,
          "ACCOUNT_UNAVAILABLE",
          "This account is not active",
        );
      }
      request.auth = user;
      next();
    } catch (error) {
      if (error instanceof ApiError) return next(error);
      return next(
        new ApiError(
          401,
          "INVALID_TOKEN",
          "The bearer token is invalid or expired",
        ),
      );
    }
  };
}

export function requireRole(role: Role): RequestHandler {
  return (request: AuthenticatedRequest, _response, next) => {
    if (!request.auth)
      return next(
        new ApiError(401, "AUTH_REQUIRED", "Authentication is required"),
      );
    if (request.auth.role !== role)
      return next(
        new ApiError(
          403,
          "FORBIDDEN",
          "You do not have permission for this action",
        ),
      );
    return next();
  };
}

export function authenticatedUser(request: AuthenticatedRequest): AuthUser {
  if (!request.auth)
    throw new ApiError(401, "AUTH_REQUIRED", "Authentication is required");
  return request.auth;
}
