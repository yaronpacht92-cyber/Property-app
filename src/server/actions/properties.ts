"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requirePermission, assertPropertyAccess } from "@/lib/session";
import { PERMISSIONS } from "@/lib/permissions";
import { writeAuditLog } from "@/lib/audit";
import { hasPermission } from "@/lib/auth";
import { parseAdditionalIncomeJson } from "@/lib/accounting/property-income";
import { syncPropertyProfileToWorksheet } from "@/services/ledger";
import { encryptSecret } from "@/lib/crypto";
import { isValidEin, normalizeEin } from "@/lib/ein";
import {
  isRoofAgeBandValue,
  isRoofSystemKey,
  isStandardHomeSystemKey,
  parseHomeSystemsJson,
} from "@/lib/home-systems";
import { ensurePropertyHomeSystemTable } from "@/lib/home-systems-db";
import { REMINDER_LEAD_DAYS } from "@/lib/reminders/lead-time";
import {
  syncInsuranceRenewalReminder,
  syncLeaseExpirationReminder,
} from "@/services/date-reminders";

const ownerSchema = z.object({
  name: z.string().min(1).max(120),
  email: z.string().email().optional().or(z.literal("")),
  phone: z.string().optional(),
  ownershipPercent: z.string().optional(),
});

const basicSchema = z.object({
  nickname: z.string().min(2).max(120),
  streetAddress: z.string().min(3).max(200),
  city: z.string().min(2).max(100),
  state: z.string().min(2).max(2),
  zipCode: z.string().min(5).max(10),
  propertyType: z.enum(["RESIDENTIAL", "COMMERCIAL", "VACANT_LAND", "OTHER"]),
  ownershipMode: z.enum(["existing", "new", "none"]).optional(),
  ownershipEntityId: z.string().uuid().optional().or(z.literal("")),
  newEntityName: z.string().optional(),
  newEntityType: z.string().optional(),
  entityEin: z.string().optional(),
  dateAcquired: z.string().optional(),
  purchasePrice: z.string().optional(),
  monthlyRent: z.string().optional(),
  leaseLengthMonths: z.string().optional(),
  leaseExpiresAt: z.string().optional(),
  monthlyManagementFee: z.string().optional(),
  otherMonthlyExpenses: z.string().optional(),
  estimatedValue: z.string().optional(),
  assessedValue: z.string().optional(),
  annualTaxes: z.string().optional(),
  bedrooms: z.string().optional(),
  bathrooms: z.string().optional(),
  squareFootage: z.string().optional(),
  lotSizeSqFt: z.string().optional(),
  yearBuilt: z.string().optional(),
  managerName: z.string().optional(),
  managerCompany: z.string().optional(),
  managerPhone: z.string().optional(),
  managerEmail: z.string().email().optional().or(z.literal("")),
  tenantName: z.string().optional(),
  tenantPhone: z.string().optional(),
  tenantEmail: z.string().email().optional().or(z.literal("")),
  tenantNotes: z.string().optional(),
  insuranceCarrier: z.string().optional(),
  insurancePolicyNumber: z.string().optional(),
  insuranceRenewalDate: z.string().optional(),
  insurancePremium: z.string().optional(),
  ownersJson: z.string().optional(),
  additionalIncomeJson: z.string().optional(),
});

function money(value?: string) {
  if (!value) return null;
  const n = Number(value.replace(/[$,]/g, ""));
  return Number.isFinite(n) ? n : null;
}

function months(value?: string) {
  if (!value) return null;
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function intOrNull(value?: string) {
  if (!value?.trim()) return null;
  const n = Number.parseInt(value.replace(/,/g, ""), 10);
  return Number.isFinite(n) ? n : null;
}

function decimalOrNull(value?: string) {
  if (!value?.trim()) return null;
  const n = Number(value.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

function parseOwners(raw?: string) {
  if (!raw) return [] as z.infer<typeof ownerSchema>[];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => ownerSchema.safeParse(item))
      .filter((result) => result.success)
      .map((result) => result.data);
  } catch {
    return [];
  }
}

/** Encrypt EIN digits for storage. Empty input stores null (no EIN). */
function encryptEinOrNull(raw: string | undefined): string | null {
  const digits = normalizeEin(raw);
  if (!digits) return null;
  return encryptSecret(digits);
}

async function resolveOwnershipEntityId(input: {
  organizationId: string;
  ownershipMode?: string;
  ownershipEntityId?: string;
  newEntityName?: string;
  newEntityType?: string;
  /** When provided (including empty), persist EIN on the entity. Omit to leave unchanged. */
  entityEin?: string;
  updateEin?: boolean;
}) {
  if (input.ownershipMode === "none") return null;

  if (input.ownershipMode === "new" && input.newEntityName?.trim()) {
    const entity = await prisma.ownershipEntity.create({
      data: {
        organizationId: input.organizationId,
        name: input.newEntityName.trim(),
        entityType: input.newEntityType?.trim() || null,
        taxIdEnc: input.updateEin ? encryptEinOrNull(input.entityEin) : null,
      },
    });
    return entity.id;
  }

  if (input.ownershipEntityId) {
    const entity = await prisma.ownershipEntity.findFirst({
      where: {
        id: input.ownershipEntityId,
        organizationId: input.organizationId,
        deletedAt: null,
      },
    });
    if (!entity) return null;

    // Allow setting/updating EIN for the selected LLC from the property profile.
    if (input.updateEin) {
      await prisma.ownershipEntity.update({
        where: { id: entity.id },
        data: { taxIdEnc: encryptEinOrNull(input.entityEin) },
      });
    }
    return entity.id;
  }

  return null;
}

async function replaceOwners(
  propertyId: string,
  owners: z.infer<typeof ownerSchema>[],
) {
  await prisma.propertyOwner.deleteMany({ where: { propertyId } });
  if (!owners.length) return;

  await prisma.propertyOwner.createMany({
    data: owners.map((owner) => ({
      propertyId,
      name: owner.name.trim(),
      email: owner.email || null,
      phone: owner.phone || null,
      ownershipPercent: money(owner.ownershipPercent),
    })),
  });
}

export async function createPropertyAction(formData: FormData) {
  const session = await requirePermission(PERMISSIONS.PROPERTIES_WRITE);
  const raw = Object.fromEntries(formData.entries());
  const parsed = basicSchema.safeParse(raw);
  if (!parsed.success) {
    return { error: "Please check the property details and try again." };
  }

  const data = parsed.data;
  const organizationId = session.user.organizationId;
  if (!organizationId) {
    return {
      error: "Your sign-in session is missing family access. Please sign out and sign in again.",
    };
  }

  const organization = await prisma.organization.findFirst({
    where: { id: organizationId },
    select: { id: true },
  });
  if (!organization) {
    return {
      error: "Your sign-in session is out of date. Please sign out and sign in again, then save.",
    };
  }

  try {
    if (data.entityEin && !isValidEin(data.entityEin)) {
      return { error: "EIN must be 9 digits (for example 12-3456789)." };
    }

    const ownershipEntityId = await resolveOwnershipEntityId({
      organizationId,
      ownershipMode: data.ownershipMode,
      ownershipEntityId: data.ownershipEntityId,
      newEntityName: data.newEntityName,
      newEntityType: data.newEntityType,
      entityEin: data.entityEin,
      updateEin: data.ownershipMode === "new" || data.ownershipMode === "existing",
    });

    const property = await prisma.property.create({
      data: {
        organizationId,
        nickname: data.nickname,
        streetAddress: data.streetAddress,
        city: data.city,
        state: data.state.toUpperCase(),
        zipCode: data.zipCode,
        propertyType: data.propertyType,
        ownershipEntityId,
        dateAcquired: data.dateAcquired ? new Date(data.dateAcquired) : null,
        purchasePrice: money(data.purchasePrice),
        monthlyRent: money(data.monthlyRent),
        leaseLengthMonths: months(data.leaseLengthMonths),
        leaseExpiresAt: data.leaseExpiresAt ? new Date(data.leaseExpiresAt) : null,
        monthlyManagementFee: money(data.monthlyManagementFee),
        otherMonthlyExpenses: money(data.otherMonthlyExpenses),
        bedrooms: intOrNull(data.bedrooms),
        bathrooms: decimalOrNull(data.bathrooms),
        squareFootage: intOrNull(data.squareFootage),
        lotSizeSqFt: intOrNull(data.lotSizeSqFt),
        yearBuilt: intOrNull(data.yearBuilt),
        createdById: session.user.id,
        updatedById: session.user.id,
      },
    });

    if (ownershipEntityId) {
      await prisma.propertyOwnership.create({
        data: {
          propertyId: property.id,
          ownershipEntityId,
          ownershipPercent: 100,
          startDate: data.dateAcquired ? new Date(data.dateAcquired) : new Date(),
        },
      });
    }

    await replaceOwners(property.id, parseOwners(data.ownersJson));

    await syncLeaseExpirationReminder({
      organizationId,
      propertyId: property.id,
      propertyNickname: property.nickname,
      leaseExpiresAt: data.leaseExpiresAt ? new Date(data.leaseExpiresAt) : null,
      assignedToId: session.user.id,
    });

    if (data.estimatedValue) {
      await prisma.propertyValuation.create({
        data: {
          propertyId: property.id,
          estimatedValue: money(data.estimatedValue) ?? 0,
          source: "Manual entry",
          sourceUpdatedAt: new Date(),
          isEstimated: true,
          isManualOverride: true,
          createdById: session.user.id,
        },
      });
    }

    if (data.assessedValue || data.annualTaxes) {
      await prisma.propertyTaxRecord.create({
        data: {
          propertyId: property.id,
          assessedValue: money(data.assessedValue),
          annualTax: money(data.annualTaxes),
          source: "manual",
          isManualOverride: true,
          sourceUpdatedAt: new Date(),
        },
      });
    }

    if (data.managerName) {
      const contact = await prisma.contact.create({
        data: {
          organizationId,
          name: data.managerName,
          company: data.managerCompany || null,
          phone: data.managerPhone || null,
          email: data.managerEmail || null,
        },
      });
      await prisma.propertyContact.create({
        data: {
          propertyId: property.id,
          contactId: contact.id,
          role: "PROPERTY_MANAGER",
          isEmergency: true,
        },
      });
    }

    if (data.tenantName?.trim()) {
      const tenantContact = await prisma.contact.create({
        data: {
          organizationId,
          name: data.tenantName.trim(),
          phone: data.tenantPhone?.trim() || null,
          email: data.tenantEmail?.trim() || null,
          notes: data.tenantNotes?.trim() || null,
        },
      });
      await prisma.propertyContact.create({
        data: {
          propertyId: property.id,
          contactId: tenantContact.id,
          role: "TENANT",
          isEmergency: false,
        },
      });
    }

    if (
      data.insuranceCarrier ||
      data.insurancePolicyNumber ||
      data.insuranceRenewalDate ||
      data.insurancePremium
    ) {
      const renewal = data.insuranceRenewalDate ? new Date(data.insuranceRenewalDate) : null;
      const premium = money(data.insurancePremium);
      await prisma.insurancePolicy.create({
        data: {
          propertyId: property.id,
          carrier: data.insuranceCarrier || null,
          policyNumber: data.insurancePolicyNumber || null,
          premium,
          renewalDate: renewal,
          status: renewal
            ? renewal < new Date()
              ? "EXPIRED"
              : renewal.getTime() - Date.now() < 1000 * 60 * 60 * 24 * REMINDER_LEAD_DAYS
                ? "RENEWAL_COMING_UP"
                : "ACTIVE"
            : premium || data.insuranceCarrier || data.insurancePolicyNumber
              ? "ACTIVE"
              : "MISSING_INFORMATION",
        },
      });

      await syncInsuranceRenewalReminder({
        organizationId,
        propertyId: property.id,
        propertyNickname: property.nickname,
        renewalDate: renewal,
        assignedToId: session.user.id,
      });
    }

    const additionalIncome = parseAdditionalIncomeJson(data.additionalIncomeJson).filter(
      (row) => row.name.trim() && row.monthlyAmount.trim(),
    );
    await syncPropertyProfileToWorksheet({
      organizationId,
      propertyId: property.id,
      year: new Date().getUTCFullYear(),
      userId: session.user.id,
      additionalIncome,
    });

    await writeAuditLog({
      organizationId,
      actorUserId: session.user.id,
      action: "property.created",
      entityType: "Property",
      entityId: property.id,
      summary: `Added property ${property.nickname}`,
    });

    revalidatePath("/home");
    revalidatePath("/properties");
    revalidatePath("/financials");
    redirect(`/properties/${property.id}?created=1`);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2003") {
        return {
          error:
            "We could not save this property because your session or ownership choice is out of date. Sign out, sign in again, reopen Add Property, and try once more.",
        };
      }
      console.error("property_create_failed", { code: error.code });
      return { error: "We could not save that property. Please check the details and try again." };
    }
    // Auth.js / Next.js redirect throws — rethrow so navigation still works.
    throw error;
  }
}

export async function archivePropertyAction(propertyId: string) {
  const session = await requirePermission(PERMISSIONS.PROPERTIES_DELETE);
  const property = await assertPropertyAccess(
    propertyId,
    session.user.organizationId,
    session.user.id,
    session.user.roleKey,
  );
  if (!property) {
    return { error: "We could not find that property." };
  }

  await prisma.property.update({
    where: { id: propertyId },
    data: {
      deletedAt: new Date(),
      status: "ARCHIVED",
      updatedById: session.user.id,
    },
  });

  await writeAuditLog({
    organizationId: session.user.organizationId,
    actorUserId: session.user.id,
    action: "property.archived",
    entityType: "Property",
    entityId: propertyId,
    summary: `Archived property ${property.nickname}`,
  });

  revalidatePath("/properties");
  revalidatePath("/home");
  revalidatePath("/financials");
  redirect("/properties?archived=1");
}

export async function updatePropertyBasicsAction(propertyId: string, formData: FormData) {
  const session = await requirePermission(PERMISSIONS.PROPERTIES_WRITE);
  const property = await assertPropertyAccess(
    propertyId,
    session.user.organizationId,
    session.user.id,
    session.user.roleKey,
  );
  if (!property) return { error: "We could not find that property." };

  const nickname = String(formData.get("nickname") ?? "").trim();
  const streetAddress = String(formData.get("streetAddress") ?? "").trim();
  const city = String(formData.get("city") ?? "").trim();
  const state = String(formData.get("state") ?? "").trim().toUpperCase();
  const zipCode = String(formData.get("zipCode") ?? "").trim();
  const propertyTypeRaw = String(formData.get("propertyType") ?? "").trim();
  const propertyType =
    propertyTypeRaw === "RESIDENTIAL" ||
    propertyTypeRaw === "COMMERCIAL" ||
    propertyTypeRaw === "VACANT_LAND" ||
    propertyTypeRaw === "OTHER"
      ? propertyTypeRaw
      : property.propertyType;
  const dateAcquiredRaw = String(formData.get("dateAcquired") ?? "").trim();
  const purchasePrice = money(String(formData.get("purchasePrice") ?? ""));
  const ownershipMode = String(formData.get("ownershipMode") ?? "existing");
  const ownershipEntityIdRaw = String(formData.get("ownershipEntityId") ?? "");
  const newEntityName = String(formData.get("newEntityName") ?? "");
  const newEntityType = String(formData.get("newEntityType") ?? "");
  const entityEin = String(formData.get("entityEin") ?? "");
  const monthlyRent = money(String(formData.get("monthlyRent") ?? ""));
  const leaseLengthMonths = months(String(formData.get("leaseLengthMonths") ?? ""));
  const leaseExpiresAtRaw = String(formData.get("leaseExpiresAt") ?? "");
  const monthlyManagementFee = money(String(formData.get("monthlyManagementFee") ?? ""));
  const otherMonthlyExpenses = money(String(formData.get("otherMonthlyExpenses") ?? ""));
  const estimatedValue = money(String(formData.get("estimatedValue") ?? ""));
  const assessedValue = money(String(formData.get("assessedValue") ?? ""));
  const annualTaxes = money(String(formData.get("annualTaxes") ?? ""));
  const bedrooms = intOrNull(String(formData.get("bedrooms") ?? ""));
  const bathrooms = decimalOrNull(String(formData.get("bathrooms") ?? ""));
  const squareFootage = intOrNull(String(formData.get("squareFootage") ?? ""));
  const lotSizeSqFt = intOrNull(String(formData.get("lotSizeSqFt") ?? ""));
  const yearBuilt = intOrNull(String(formData.get("yearBuilt") ?? ""));
  const ownersJson = String(formData.get("ownersJson") ?? "[]");
  const additionalIncomeJson = String(formData.get("additionalIncomeJson") ?? "[]");
  const tenantName = String(formData.get("tenantName") ?? "");
  const tenantPhone = String(formData.get("tenantPhone") ?? "");
  const tenantEmail = String(formData.get("tenantEmail") ?? "");
  const tenantNotes = String(formData.get("tenantNotes") ?? "");
  const managerName = String(formData.get("managerName") ?? "");
  const managerCompany = String(formData.get("managerCompany") ?? "");
  const managerPhone = String(formData.get("managerPhone") ?? "");
  const managerEmail = String(formData.get("managerEmail") ?? "");
  const insurancePolicyId = String(formData.get("insurancePolicyId") ?? "").trim();
  const insuranceCarrier = String(formData.get("insuranceCarrier") ?? "").trim();
  const insurancePolicyNumber = String(formData.get("insurancePolicyNumber") ?? "").trim();
  const insurancePremium = money(String(formData.get("insurancePremium") ?? ""));
  const insuranceRenewalRaw = String(formData.get("insuranceRenewalDate") ?? "").trim();

  if (!nickname || !streetAddress || !city || !state || !zipCode) {
    return { error: "Please fill in the required address fields." };
  }
  if (entityEin && !isValidEin(entityEin)) {
    return { error: "EIN must be 9 digits (for example 12-3456789)." };
  }

  const ownershipEntityId = await resolveOwnershipEntityId({
    organizationId: session.user.organizationId,
    ownershipMode,
    ownershipEntityId: ownershipEntityIdRaw,
    newEntityName,
    newEntityType,
    entityEin,
    updateEin: ownershipMode === "new" || ownershipMode === "existing",
  });

  await prisma.property.update({
    where: { id: propertyId },
    data: {
      nickname,
      streetAddress,
      city,
      state,
      zipCode,
      propertyType,
      dateAcquired: dateAcquiredRaw ? new Date(dateAcquiredRaw) : null,
      purchasePrice,
      ownershipEntityId,
      monthlyRent,
      leaseLengthMonths,
      leaseExpiresAt: leaseExpiresAtRaw ? new Date(leaseExpiresAtRaw) : null,
      monthlyManagementFee,
      otherMonthlyExpenses,
      bedrooms,
      bathrooms,
      squareFootage,
      lotSizeSqFt,
      yearBuilt,
      updatedById: session.user.id,
    },
  });

  await replaceOwners(propertyId, parseOwners(ownersJson));

  const tenantSave = await upsertPropertyTenantContact({
    organizationId: session.user.organizationId,
    propertyId,
    name: tenantName,
    phone: tenantPhone,
    email: tenantEmail,
    notes: tenantNotes,
  });
  if (tenantSave?.error) return { error: tenantSave.error };

  const managerSave = await upsertPropertyManagerContact({
    organizationId: session.user.organizationId,
    propertyId,
    name: managerName,
    company: managerCompany,
    phone: managerPhone,
    email: managerEmail,
  });
  if (managerSave?.error) return { error: managerSave.error };

  if (estimatedValue != null) {
    const latestValuation = await prisma.propertyValuation.findFirst({
      where: { propertyId },
      orderBy: { createdAt: "desc" },
      select: { estimatedValue: true },
    });
    const previous =
      latestValuation?.estimatedValue == null
        ? null
        : Number(latestValuation.estimatedValue.toString());
    if (previous == null || previous !== estimatedValue) {
      await prisma.propertyValuation.create({
        data: {
          propertyId,
          estimatedValue,
          source: "Manual entry",
          sourceUpdatedAt: new Date(),
          isEstimated: true,
          isManualOverride: true,
          createdById: session.user.id,
        },
      });
    }
  }

  if (assessedValue != null || annualTaxes != null) {
    const latestTax = await prisma.propertyTaxRecord.findFirst({
      where: { propertyId },
      orderBy: { createdAt: "desc" },
    });
    if (latestTax) {
      await prisma.propertyTaxRecord.update({
        where: { id: latestTax.id },
        data: {
          assessedValue: assessedValue ?? latestTax.assessedValue,
          annualTax: annualTaxes ?? latestTax.annualTax,
          source: "manual",
          isManualOverride: true,
          sourceUpdatedAt: new Date(),
        },
      });
    } else {
      await prisma.propertyTaxRecord.create({
        data: {
          propertyId,
          assessedValue,
          annualTax: annualTaxes,
          source: "manual",
          isManualOverride: true,
          sourceUpdatedAt: new Date(),
        },
      });
    }
  }

  const insuranceRenewalDate = insuranceRenewalRaw ? new Date(insuranceRenewalRaw) : null;
  const hasInsuranceInput =
    Boolean(insuranceCarrier) ||
    Boolean(insurancePolicyNumber) ||
    insurancePremium != null ||
    Boolean(insuranceRenewalDate);
  if (hasInsuranceInput) {
    const status = insuranceStatusFor(insuranceRenewalDate);
    const payload = {
      carrier: insuranceCarrier || null,
      policyNumber: insurancePolicyNumber || null,
      premium: insurancePremium,
      renewalDate: insuranceRenewalDate,
      status,
      deletedAt: null as Date | null,
    };
    if (insurancePolicyId) {
      const existing = await prisma.insurancePolicy.findFirst({
        where: {
          id: insurancePolicyId,
          propertyId,
          deletedAt: null,
        },
      });
      if (existing) {
        await prisma.insurancePolicy.update({
          where: { id: existing.id },
          data: payload,
        });
      } else {
        await prisma.insurancePolicy.create({
          data: { propertyId, ...payload },
        });
      }
    } else {
      await prisma.insurancePolicy.create({
        data: { propertyId, ...payload },
      });
    }
    await syncInsuranceRenewalReminder({
      organizationId: session.user.organizationId,
      propertyId,
      propertyNickname: nickname,
      renewalDate: insuranceRenewalDate,
      assignedToId: session.user.id,
    });
  }

  await syncLeaseExpirationReminder({
    organizationId: session.user.organizationId,
    propertyId,
    propertyNickname: nickname,
    leaseExpiresAt: leaseExpiresAtRaw ? new Date(leaseExpiresAtRaw) : null,
    assignedToId: session.user.id,
  });

  const additionalIncome = parseAdditionalIncomeJson(additionalIncomeJson).filter(
    (row) => row.name.trim() && row.monthlyAmount.trim(),
  );
  await syncPropertyProfileToWorksheet({
    organizationId: session.user.organizationId,
    propertyId,
    year: new Date().getUTCFullYear(),
    userId: session.user.id,
    additionalIncome,
  });

  await writeAuditLog({
    organizationId: session.user.organizationId,
    actorUserId: session.user.id,
    action: "property.updated",
    entityType: "Property",
    entityId: propertyId,
    summary: `Updated property ${nickname}`,
  });

  revalidatePath(`/properties/${propertyId}`);
  revalidatePath(`/properties/${propertyId}/edit`);
  revalidatePath("/reminders");
  revalidatePath("/financials");
  revalidatePath("/home");
  redirect(`/properties/${propertyId}?saved=1`);
}

export async function overrideValuationAction(propertyId: string, formData: FormData) {
  const session = await requirePermission(PERMISSIONS.PROPERTIES_WRITE);
  if (!hasPermission(session.user.permissions, PERMISSIONS.PROPERTIES_WRITE)) {
    return { error: "You do not have permission to change property values." };
  }

  const property = await assertPropertyAccess(
    propertyId,
    session.user.organizationId,
    session.user.id,
    session.user.roleKey,
  );
  if (!property) return { error: "We could not find that property." };

  const value = money(String(formData.get("estimatedValue") ?? ""));
  if (value === null) return { error: "Please enter a valid estimated value." };

  await prisma.propertyValuation.create({
    data: {
      propertyId,
      estimatedValue: value,
      source: "Manual entry",
      sourceUpdatedAt: new Date(),
      isEstimated: true,
      isManualOverride: true,
      notes: String(formData.get("notes") ?? "") || null,
      createdById: session.user.id,
    },
  });

  await writeAuditLog({
    organizationId: session.user.organizationId,
    actorUserId: session.user.id,
    action: "valuation.overridden",
    entityType: "PropertyValuation",
    entityId: propertyId,
    summary: `Manually updated estimated value for ${property.nickname}`,
  });

  revalidatePath(`/properties/${propertyId}`);
  return { success: "Estimated value updated. This is still an estimate, not a guaranteed appraisal." };
}

/** Create, update, or clear the primary TENANT contact for a property. */
async function upsertPropertyTenantContact(input: {
  organizationId: string;
  propertyId: string;
  name: string;
  phone?: string;
  email?: string;
  notes?: string;
}): Promise<{ error?: string } | void> {
  const name = input.name.trim();
  const phone = input.phone?.trim() || null;
  const notes = input.notes?.trim() || null;
  const emailRaw = input.email?.trim() || "";

  let email: string | null = null;
  if (emailRaw) {
    const emailCheck = z.string().email().safeParse(emailRaw);
    if (!emailCheck.success) {
      return { error: "Please enter a valid tenant email address, or leave email blank." };
    }
    email = emailCheck.data;
  }

  const existing = await prisma.propertyContact.findFirst({
    where: { propertyId: input.propertyId, role: "TENANT" },
  });

  if (!name) {
    if (existing) {
      await prisma.propertyContact.delete({ where: { id: existing.id } });
      const remaining = await prisma.propertyContact.count({
        where: { contactId: existing.contactId },
      });
      if (remaining === 0) {
        await prisma.contact.delete({ where: { id: existing.contactId } }).catch(() => undefined);
      }
    }
    return;
  }

  if (existing) {
    await prisma.contact.update({
      where: { id: existing.contactId },
      data: { name, phone, email, notes },
    });
    return;
  }

  const contact = await prisma.contact.create({
    data: {
      organizationId: input.organizationId,
      name,
      phone,
      email,
      notes,
    },
  });
  await prisma.propertyContact.create({
    data: {
      propertyId: input.propertyId,
      contactId: contact.id,
      role: "TENANT",
      isEmergency: false,
    },
  });
}

/** Create, update, or clear the primary PROPERTY_MANAGER contact for a property. */
async function upsertPropertyManagerContact(input: {
  organizationId: string;
  propertyId: string;
  name: string;
  company?: string;
  phone?: string;
  email?: string;
}): Promise<{ error?: string } | void> {
  const name = input.name.trim();
  const company = input.company?.trim() || null;
  const phone = input.phone?.trim() || null;
  const emailRaw = input.email?.trim() || "";

  let email: string | null = null;
  if (emailRaw) {
    const emailCheck = z.string().email().safeParse(emailRaw);
    if (!emailCheck.success) {
      return { error: "Please enter a valid property manager email, or leave email blank." };
    }
    email = emailCheck.data;
  }

  const existing = await prisma.propertyContact.findFirst({
    where: { propertyId: input.propertyId, role: "PROPERTY_MANAGER" },
  });

  if (!name) {
    if (existing) {
      await prisma.propertyContact.delete({ where: { id: existing.id } });
      const remaining = await prisma.propertyContact.count({
        where: { contactId: existing.contactId },
      });
      if (remaining === 0) {
        await prisma.contact.delete({ where: { id: existing.contactId } }).catch(() => undefined);
      }
    }
    return;
  }

  if (existing) {
    await prisma.contact.update({
      where: { id: existing.contactId },
      data: { name, company, phone, email },
    });
    await prisma.propertyContact.update({
      where: { id: existing.id },
      data: { isEmergency: true },
    });
    return;
  }

  const contact = await prisma.contact.create({
    data: {
      organizationId: input.organizationId,
      name,
      company,
      phone,
      email,
    },
  });
  await prisma.propertyContact.create({
    data: {
      propertyId: input.propertyId,
      contactId: contact.id,
      role: "PROPERTY_MANAGER",
      isEmergency: true,
    },
  });
}

export async function upsertPropertyManagerAction(propertyId: string, formData: FormData) {
  const session = await requirePermission(PERMISSIONS.PROPERTIES_WRITE);
  const property = await assertPropertyAccess(
    propertyId,
    session.user.organizationId,
    session.user.id,
    session.user.roleKey,
  );
  if (!property) return { error: "We could not find that property." };

  const name = String(formData.get("name") ?? "").trim();
  const company = String(formData.get("company") ?? "").trim();
  const phone = String(formData.get("phone") ?? "").trim();
  const emailRaw = String(formData.get("email") ?? "").trim();
  const notes = String(formData.get("notes") ?? "").trim();

  if (name.length < 2) {
    return { error: "Please enter the property manager’s name." };
  }

  let email: string | null = null;
  if (emailRaw) {
    const emailCheck = z.string().email().safeParse(emailRaw);
    if (!emailCheck.success) {
      return { error: "Please enter a valid email address, or leave email blank." };
    }
    email = emailCheck.data;
  }

  const existing = await prisma.propertyContact.findFirst({
    where: { propertyId, role: "PROPERTY_MANAGER" },
    include: { contact: true },
  });

  if (existing) {
    await prisma.contact.update({
      where: { id: existing.contactId },
      data: {
        name,
        company: company || null,
        phone: phone || null,
        email,
        notes: notes || null,
      },
    });
    await prisma.propertyContact.update({
      where: { id: existing.id },
      data: { isEmergency: true },
    });
  } else {
    const contact = await prisma.contact.create({
      data: {
        organizationId: session.user.organizationId,
        name,
        company: company || null,
        phone: phone || null,
        email,
        notes: notes || null,
      },
    });
    await prisma.propertyContact.create({
      data: {
        propertyId,
        contactId: contact.id,
        role: "PROPERTY_MANAGER",
        isEmergency: true,
      },
    });
  }

  await writeAuditLog({
    organizationId: session.user.organizationId,
    actorUserId: session.user.id,
    action: existing ? "property.manager_updated" : "property.manager_added",
    entityType: "Property",
    entityId: propertyId,
    summary: `${existing ? "Updated" : "Added"} property manager ${name} for ${property.nickname}`,
  });

  revalidatePath(`/properties/${propertyId}`);
  revalidatePath(`/properties/${propertyId}/contact-manager`);
  revalidatePath("/properties");
  revalidatePath("/home");
  return {
    success: existing
      ? "Property manager updated."
      : "Property manager added.",
  };
}

function insuranceStatusFor(renewal: Date | null) {
  if (!renewal) return "ACTIVE" as const;
  if (renewal < new Date()) return "EXPIRED" as const;
  if (renewal.getTime() - Date.now() < 1000 * 60 * 60 * 24 * REMINDER_LEAD_DAYS) {
    return "RENEWAL_COMING_UP" as const;
  }
  return "ACTIVE" as const;
}

export async function saveInsurancePolicyAction(propertyId: string, formData: FormData) {
  const session = await requirePermission(PERMISSIONS.PROPERTIES_WRITE);
  const property = await assertPropertyAccess(
    propertyId,
    session.user.organizationId,
    session.user.id,
    session.user.roleKey,
  );
  if (!property) return { error: "We could not find that property." };

  const policyId = String(formData.get("policyId") ?? "").trim();
  const carrier = String(formData.get("carrier") ?? "").trim();
  const policyNumber = String(formData.get("policyNumber") ?? "").trim();
  const premium = money(String(formData.get("premium") ?? ""));
  const coverageAmount = money(String(formData.get("coverageAmount") ?? ""));
  const renewalRaw = String(formData.get("renewalDate") ?? "").trim();
  const effectiveRaw = String(formData.get("effectiveDate") ?? "").trim();
  const renewalDate = renewalRaw ? new Date(renewalRaw) : null;
  const effectiveDate = effectiveRaw ? new Date(effectiveRaw) : null;

  if (!carrier && !policyNumber && premium == null && !renewalDate) {
    return {
      error: "Enter at least a carrier, policy number, premium, or renewal date.",
    };
  }

  const status = insuranceStatusFor(renewalDate);
  const payload = {
    carrier: carrier || null,
    policyNumber: policyNumber || null,
    premium,
    coverageAmount,
    renewalDate,
    effectiveDate,
    status,
    deletedAt: null,
  };

  if (policyId) {
    const existing = await prisma.insurancePolicy.findFirst({
      where: {
        id: policyId,
        propertyId,
        property: { organizationId: session.user.organizationId },
        deletedAt: null,
      },
    });
    if (!existing) return { error: "We could not find that insurance policy." };
    await prisma.insurancePolicy.update({
      where: { id: policyId },
      data: payload,
    });
  } else {
    await prisma.insurancePolicy.create({
      data: {
        propertyId,
        ...payload,
      },
    });
  }

  await syncInsuranceRenewalReminder({
    organizationId: session.user.organizationId,
    propertyId,
    propertyNickname: property.nickname,
    renewalDate,
    assignedToId: session.user.id,
  });

  await syncPropertyProfileToWorksheet({
    organizationId: session.user.organizationId,
    propertyId,
    year: new Date().getUTCFullYear(),
    userId: session.user.id,
  });

  await writeAuditLog({
    organizationId: session.user.organizationId,
    actorUserId: session.user.id,
    action: policyId ? "insurance.updated" : "insurance.created",
    entityType: "InsurancePolicy",
    entityId: propertyId,
    summary: `${policyId ? "Updated" : "Added"} insurance for ${property.nickname}`,
    metadata: { carrier, premium },
  });

  revalidatePath(`/properties/${propertyId}`);
  revalidatePath("/reminders");
  revalidatePath("/financials");
  revalidatePath("/home");
  return { success: "Insurance details saved." };
}

function parseInstallYear(raw: string): number | null | "invalid" {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\d{4}$/.test(trimmed)) return "invalid";
  const year = Number(trimmed);
  const maxYear = new Date().getFullYear() + 1;
  if (year < 1800 || year > maxYear) return "invalid";
  return year;
}

export async function saveHomeSystemsAction(propertyId: string, formData: FormData) {
  const session = await requirePermission(PERMISSIONS.PROPERTIES_WRITE);
  const property = await assertPropertyAccess(
    propertyId,
    session.user.organizationId,
    session.user.id,
    session.user.roleKey,
  );
  if (!property) return { error: "We could not find that property." };

  const drafts = parseHomeSystemsJson(String(formData.get("systemsJson") ?? ""));
  if (!drafts.length) {
    return { error: "Please keep the standard home systems on the list." };
  }

  const normalized: Array<{
    systemKey: string;
    name: string;
    installYear: number | null;
    ageSource: string | null;
    inspectionYear: number | null;
    estimatedAgeBand: string | null;
    sortOrder: number;
  }> = [];

  for (const draft of drafts) {
    if (!draft.isStandard && !draft.name.trim()) {
      return { error: "Please name each custom home system, or remove the empty row." };
    }

    const isRoof = isRoofSystemKey(draft.systemKey);
    const ageSource = isRoof && draft.ageSource === "estimated" ? "estimated" : "exact";

    let installYear: number | null = null;
    let inspectionYear: number | null = null;
    let estimatedAgeBand: string | null = null;

    if (isRoof && ageSource === "estimated") {
      const year = parseInstallYear(draft.inspectionYear);
      if (year === "invalid") {
        return {
          error: "Enter a valid four-digit inspection year for the roof, or leave it blank.",
        };
      }
      inspectionYear = year;
      const band = draft.estimatedAgeBand.trim();
      if (band && !isRoofAgeBandValue(band)) {
        return { error: "Choose a valid estimated age range for the roof." };
      }
      estimatedAgeBand = band || null;
      // Keep exact install year cleared while estimated mode is active.
      installYear = null;
    } else {
      const year = parseInstallYear(draft.installYear);
      if (year === "invalid") {
        return {
          error: `Enter a valid four-digit install year for ${draft.name || "each system"}, or leave it blank.`,
        };
      }
      installYear = year;
      if (isRoof) {
        inspectionYear = null;
        estimatedAgeBand = null;
      }
    }

    normalized.push({
      systemKey: draft.systemKey,
      name: draft.name.trim(),
      installYear,
      ageSource: isRoof ? ageSource : null,
      inspectionYear: isRoof ? inspectionYear : null,
      estimatedAgeBand: isRoof ? estimatedAgeBand : null,
      sortOrder: draft.sortOrder,
    });
  }

  await ensurePropertyHomeSystemTable();

  const existing = await prisma.propertyHomeSystem.findMany({
    where: { propertyId },
  });
  const nextKeys = new Set(normalized.map((row) => row.systemKey));

  await prisma.$transaction(async (tx) => {
    for (const row of normalized) {
      await tx.propertyHomeSystem.upsert({
        where: {
          propertyId_systemKey: {
            propertyId,
            systemKey: row.systemKey,
          },
        },
        create: {
          propertyId,
          systemKey: row.systemKey,
          name: row.name,
          installYear: row.installYear,
          ageSource: row.ageSource,
          inspectionYear: row.inspectionYear,
          estimatedAgeBand: row.estimatedAgeBand,
          sortOrder: row.sortOrder,
        },
        update: {
          name: row.name,
          installYear: row.installYear,
          ageSource: row.ageSource,
          inspectionYear: row.inspectionYear,
          estimatedAgeBand: row.estimatedAgeBand,
          sortOrder: row.sortOrder,
        },
      });
    }

    const removable = existing.filter(
      (row) => !nextKeys.has(row.systemKey) && !isStandardHomeSystemKey(row.systemKey),
    );
    if (removable.length) {
      await tx.propertyHomeSystem.deleteMany({
        where: {
          propertyId,
          id: { in: removable.map((row) => row.id) },
        },
      });
    }
  });

  await writeAuditLog({
    organizationId: session.user.organizationId,
    actorUserId: session.user.id,
    action: "home_systems.updated",
    entityType: "PropertyHomeSystem",
    entityId: propertyId,
    summary: `Updated home systems for ${property.nickname}`,
    metadata: {
      systems: normalized.map((row) => ({
        systemKey: row.systemKey,
        installYear: row.installYear,
        ageSource: row.ageSource,
        inspectionYear: row.inspectionYear,
        estimatedAgeBand: row.estimatedAgeBand,
      })),
    },
  });

  revalidatePath(`/properties/${propertyId}`);
  revalidatePath(`/properties/${propertyId}/home-systems`);
  return { success: "Home systems saved." };
}
