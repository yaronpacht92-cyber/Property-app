-- Single 30-day lead time for date-based reminders (insurance / lease).
ALTER TABLE "Reminder" ALTER COLUMN "scheduleOffsets" SET DEFAULT '[30]';
