/** Lead time for date-based reminders (insurance renewal, lease expiration). */
export const REMINDER_LEAD_DAYS = 30;

/** Default schedule stored on reminders / org settings — single 30-day notice. */
export const REMINDER_SCHEDULE_OFFSETS = [REMINDER_LEAD_DAYS] as const;

/** Calendar date for notifying: event date minus lead days. */
export function reminderNotifyDate(
  eventDate: Date,
  leadDays: number = REMINDER_LEAD_DAYS,
): Date {
  const due = new Date(eventDate);
  due.setUTCHours(12, 0, 0, 0);
  due.setUTCDate(due.getUTCDate() - leadDays);
  return due;
}

/** Status from how soon the reminder notify date is (not a stale offset label). */
export function reminderStatusForDueDate(
  dueDate: Date,
  now: Date = new Date(),
): "OVERDUE" | "DUE_SOON" | "UPCOMING" {
  if (dueDate.getTime() < now.getTime()) return "OVERDUE";
  const msUntil = dueDate.getTime() - now.getTime();
  if (msUntil <= 1000 * 60 * 60 * 24 * REMINDER_LEAD_DAYS) return "DUE_SOON";
  return "UPCOMING";
}

/** Format YYYY-MM-DD for reminder copy (UTC calendar day). */
export function formatReminderEventDate(eventDate: Date): string {
  return eventDate.toISOString().slice(0, 10);
}
