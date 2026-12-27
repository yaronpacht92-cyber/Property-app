import { prisma } from "@/lib/db";
import {
  REMINDER_LEAD_DAYS,
  REMINDER_SCHEDULE_OFFSETS,
  formatReminderEventDate,
  reminderNotifyDate,
  reminderStatusForDueDate,
} from "@/lib/reminders/lead-time";

type SyncBase = {
  organizationId: string;
  propertyId: string;
  propertyNickname: string;
  assignedToId?: string | null;
};

type DateReminderType = "INSURANCE_RENEWAL" | "LEASE_EXPIRATION";

/** Soft-delete open auto reminders of a type for a property (keep completed/dismissed history). */
async function clearOpenReminders(propertyId: string, type: DateReminderType) {
  await prisma.reminder.updateMany({
    where: {
      propertyId,
      type,
      deletedAt: null,
      status: { in: ["UPCOMING", "DUE_SOON", "OVERDUE"] },
    },
    data: { deletedAt: new Date() },
  });
}

async function upsertOpenDateReminder(input: {
  type: DateReminderType;
  organizationId: string;
  propertyId: string;
  propertyNickname: string;
  eventDate: Date;
  assignedToId?: string | null;
  title: string;
  description: string;
}) {
  const dueDate = reminderNotifyDate(input.eventDate);
  const status = reminderStatusForDueDate(dueDate);
  const scheduleOffsets = [...REMINDER_SCHEDULE_OFFSETS];

  const existing = await prisma.reminder.findMany({
    where: {
      propertyId: input.propertyId,
      type: input.type,
      deletedAt: null,
      status: { in: ["UPCOMING", "DUE_SOON", "OVERDUE"] },
    },
    orderBy: { updatedAt: "desc" },
  });

  const keep = existing[0];
  if (keep) {
    if (existing.length > 1) {
      await prisma.reminder.updateMany({
        where: {
          id: { in: existing.slice(1).map((row) => row.id) },
        },
        data: { deletedAt: new Date() },
      });
    }

    return prisma.reminder.update({
      where: { id: keep.id },
      data: {
        title: input.title,
        description: input.description,
        dueDate,
        status,
        scheduleOffsets,
        assignedToId: input.assignedToId ?? keep.assignedToId,
      },
    });
  }

  return prisma.reminder.create({
    data: {
      organizationId: input.organizationId,
      propertyId: input.propertyId,
      type: input.type,
      title: input.title,
      description: input.description,
      dueDate,
      status,
      assignedToId: input.assignedToId || null,
      scheduleOffsets,
    },
  });
}

/**
 * One insurance renewal reminder, due 30 days before the entered renewal date.
 * Clears prior open insurance reminders for the property so labels stay accurate.
 */
export async function syncInsuranceRenewalReminder(
  input: SyncBase & { renewalDate: Date | null | undefined },
) {
  if (!input.renewalDate) {
    await clearOpenReminders(input.propertyId, "INSURANCE_RENEWAL");
    return null;
  }

  const eventDate = new Date(input.renewalDate);
  if (Number.isNaN(eventDate.getTime())) {
    await clearOpenReminders(input.propertyId, "INSURANCE_RENEWAL");
    return null;
  }

  // No reminder after the policy has already renewed/expired.
  if (eventDate.getTime() < Date.now()) {
    await clearOpenReminders(input.propertyId, "INSURANCE_RENEWAL");
    return null;
  }

  const eventLabel = formatReminderEventDate(eventDate);
  return upsertOpenDateReminder({
    type: "INSURANCE_RENEWAL",
    organizationId: input.organizationId,
    propertyId: input.propertyId,
    propertyNickname: input.propertyNickname,
    eventDate,
    assignedToId: input.assignedToId,
    title: `Insurance renews ${eventLabel} — ${input.propertyNickname}`,
    description: `Reminder set for ${REMINDER_LEAD_DAYS} days before the policy renewal date.`,
  });
}

/**
 * One lease expiration reminder, due 30 days before the entered lease end date.
 */
export async function syncLeaseExpirationReminder(
  input: SyncBase & { leaseExpiresAt: Date | null | undefined },
) {
  if (!input.leaseExpiresAt) {
    await clearOpenReminders(input.propertyId, "LEASE_EXPIRATION");
    return null;
  }

  const eventDate = new Date(input.leaseExpiresAt);
  if (Number.isNaN(eventDate.getTime())) {
    await clearOpenReminders(input.propertyId, "LEASE_EXPIRATION");
    return null;
  }
  if (eventDate.getTime() < Date.now()) {
    await clearOpenReminders(input.propertyId, "LEASE_EXPIRATION");
    return null;
  }

  const eventLabel = formatReminderEventDate(eventDate);
  return upsertOpenDateReminder({
    type: "LEASE_EXPIRATION",
    organizationId: input.organizationId,
    propertyId: input.propertyId,
    propertyNickname: input.propertyNickname,
    eventDate,
    assignedToId: input.assignedToId,
    title: `Lease ends ${eventLabel} — ${input.propertyNickname}`,
    description: `Reminder set for ${REMINDER_LEAD_DAYS} days before the lease expiration date.`,
  });
}

/** Rebuild open insurance + lease reminders for every property in the organization. */
export async function resyncOrganizationDateReminders(organizationId: string) {
  const organization = await prisma.organization.findUnique({
    where: { id: organizationId },
    select: { settings: true },
  });
  const settings =
    organization?.settings && typeof organization.settings === "object"
      ? ({ ...(organization.settings as Record<string, unknown>) } as Record<string, unknown>)
      : {};
  const reminderDefaults =
    settings.reminderDefaults && typeof settings.reminderDefaults === "object"
      ? ({ ...(settings.reminderDefaults as Record<string, unknown>) } as Record<string, unknown>)
      : {};
  const currentDays = Array.isArray(reminderDefaults.insuranceRenewalDays)
    ? (reminderDefaults.insuranceRenewalDays as unknown[])
    : null;
  const needsDefaultUpdate =
    !currentDays ||
    currentDays.length !== 1 ||
    currentDays[0] !== REMINDER_LEAD_DAYS;
  if (needsDefaultUpdate) {
    await prisma.organization.update({
      where: { id: organizationId },
      data: {
        settings: {
          ...settings,
          reminderDefaults: {
            ...reminderDefaults,
            insuranceRenewalDays: [...REMINDER_SCHEDULE_OFFSETS],
          },
        },
      },
    });
  }

  const properties = await prisma.property.findMany({
    where: { organizationId, deletedAt: null },
    select: {
      id: true,
      nickname: true,
      leaseExpiresAt: true,
      insurancePolicies: {
        where: { deletedAt: null },
        orderBy: { updatedAt: "desc" },
        take: 1,
        select: { renewalDate: true },
      },
    },
  });

  let synced = 0;
  for (const property of properties) {
    await syncLeaseExpirationReminder({
      organizationId,
      propertyId: property.id,
      propertyNickname: property.nickname,
      leaseExpiresAt: property.leaseExpiresAt,
    });
    await syncInsuranceRenewalReminder({
      organizationId,
      propertyId: property.id,
      propertyNickname: property.nickname,
      renewalDate: property.insurancePolicies[0]?.renewalDate,
    });
    synced += 1;
  }
  return { properties: synced };
}
