import { DateTime } from "luxon";
import { z } from "zod";

export const uuid = z.string().uuid();
export const isoTimestamp = z.string().datetime({ offset: true });
export const clock = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/, "Expected HH:mm");

export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export function dateRangeToUtc(
  from: string | undefined,
  to: string | undefined,
  timezone: string,
): { from: string | null; toExclusive: string | null } {
  const boundary = (value: string, end: boolean): DateTime => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      const local = DateTime.fromISO(value, { zone: timezone });
      return end
        ? local.plus({ days: 1 }).startOf("day").toUTC()
        : local.startOf("day").toUTC();
    }
    const parsed = DateTime.fromISO(value, { setZone: true });
    if (!parsed.isValid)
      throw new z.ZodError([
        { code: "custom", path: [], message: "Invalid date range" },
      ]);
    return parsed.toUTC();
  };
  return {
    from: from ? boundary(from, false).toISO() : null,
    toExclusive: to ? boundary(to, true).toISO() : null,
  };
}

export const geofenceEventSchema = z
  .object({
    idempotencyKey: z
      .string()
      .trim()
      .min(8)
      .max(128)
      .regex(/^[A-Za-z0-9_.:-]+$/),
    locationId: uuid,
    transition: z.enum(["enter", "exit"]),
    deviceTimestamp: isoTimestamp,
    latitude: z.number().finite().min(-90).max(90),
    longitude: z.number().finite().min(-180).max(180),
    accuracyM: z.number().finite().min(0).max(5000),
    dwellSeconds: z.number().int().min(0).max(86400),
  })
  .superRefine((event, context) => {
    const timestamp = new Date(event.deviceTimestamp).valueOf();
    if (timestamp > Date.now() + 5 * 60_000) {
      context.addIssue({
        code: "custom",
        path: ["deviceTimestamp"],
        message: "Device timestamp is more than five minutes in the future",
      });
    }
    if (timestamp < Date.now() - 30 * 24 * 60 * 60_000) {
      context.addIssue({
        code: "custom",
        path: ["deviceTimestamp"],
        message: "Offline events older than 30 days are not accepted",
      });
    }
  });

export const correctionInputSchema = z
  .object({
    sessionId: uuid.nullish().transform((value) => value ?? null),
    locationId: uuid,
    reason: z.string().trim().min(10).max(1000),
    requestedInTime: isoTimestamp,
    requestedOutTime: isoTimestamp,
  })
  .refine(
    (value) =>
      new Date(value.requestedOutTime) >= new Date(value.requestedInTime),
    {
      path: ["requestedOutTime"],
      message: "Out time must be after in time",
    },
  );

export const leaveInputSchema = z.object({
  leaveType: z.enum(["planned", "same_day"]),
  duration: z.enum(["full_day", "half_day"]),
  leaveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD"),
  reason: z.string().trim().min(10).max(1000),
  sameDayAcknowledged: z.boolean().default(false),
});
