import type { Request } from "express";

export type Role = "admin" | "employee";
export type SessionStatus =
  "open" | "closed" | "auto_closed" | "corrected" | "disputed";
export type SessionSource = "auto" | "manual" | "admin_override";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: "active" | "inactive" | "invited";
}

export interface AuthenticatedRequest extends Request {
  auth?: AuthUser;
}

export interface Policy {
  companyName: string;
  timezone: string;
  shiftStart: string;
  shiftEnd: string;
  breakStart: string;
  breakEnd: string;
  dwellSeconds: number;
  autoCloseMode: "shift_end" | "midnight";
  defaultRadiusM: number;
  minRadiusM: number;
  overtimeCapPercent: number | null;
  workDays: number[];
  holidayDates: string[];
  trackabilityStaleMinutes: number;
}

export interface AttendanceRow {
  [key: string]: unknown;
  id: string;
  user_id: string;
  employee_name: string;
  employee_email: string;
  location_id: string;
  location_name: string;
  in_time: string | Date;
  out_time: string | Date | null;
  status: SessionStatus;
  source: SessionSource;
  close_reason:
    "exit" | "transfer" | "cutoff" | "correction" | "tracking_lost" | null;
  efficient_seconds: number;
  excluded_seconds: number;
  scheduled_shift_seconds: number;
  efficiency_percent: number;
  timezone: string;
  transferred_to_session_id: string | null;
  needs_review: boolean;
  created_at: string | Date;
  updated_at: string | Date;
}
