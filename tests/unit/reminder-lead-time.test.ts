import { describe, expect, it } from "vitest";
import {
  REMINDER_LEAD_DAYS,
  REMINDER_SCHEDULE_OFFSETS,
  formatReminderEventDate,
  reminderNotifyDate,
  reminderStatusForDueDate,
} from "@/lib/reminders/lead-time";

describe("reminder lead time", () => {
  it("uses a single 30-day offset", () => {
    expect(REMINDER_LEAD_DAYS).toBe(30);
    expect([...REMINDER_SCHEDULE_OFFSETS]).toEqual([30]);
  });

  it("schedules the notification 30 days before the event date", () => {
    const event = new Date("2026-06-15T12:00:00.000Z");
    const due = reminderNotifyDate(event);
    expect(due.toISOString()).toBe("2026-05-16T12:00:00.000Z");
  });

  it("formats the event date for reminder titles", () => {
    expect(formatReminderEventDate(new Date("2026-06-15T12:00:00.000Z"))).toBe("2026-06-15");
  });

  it("marks status from the notify date, not a stale offset label", () => {
    const now = new Date("2026-04-01T12:00:00.000Z");
    expect(reminderStatusForDueDate(new Date("2026-03-01T12:00:00.000Z"), now)).toBe("OVERDUE");
    expect(reminderStatusForDueDate(new Date("2026-04-15T12:00:00.000Z"), now)).toBe("DUE_SOON");
    expect(reminderStatusForDueDate(new Date("2026-06-01T12:00:00.000Z"), now)).toBe("UPCOMING");
  });
});
