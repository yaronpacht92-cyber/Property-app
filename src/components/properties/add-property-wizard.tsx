"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { HelpTip } from "@/components/ui/help-tip";
import { createPropertyAction } from "@/server/actions/properties";
import { PropertyDocumentImport } from "@/components/properties/property-document-import";
import type { ExtractedPropertyFields } from "@/lib/document-property-extract";
import {
  ADDITIONAL_INCOME_PRESETS,
  type AdditionalIncomeDraft,
} from "@/lib/accounting/property-income";
import { formatEin, isValidEin } from "@/lib/ein";
import { OWNERSHIP_ENTITY_TYPES } from "@/lib/ownership-entity-types";

const STEPS = [
  "Basic Information",
  "Ownership",
  "Property Contacts",
  "Rent, Financial, and Tax",
  "Insurance",
  "Review",
];

const TYPES = [
  { value: "RESIDENTIAL", label: "Residential" },
  { value: "COMMERCIAL", label: "Commercial" },
  { value: "VACANT_LAND", label: "Vacant Land" },
  { value: "OTHER", label: "Other" },
];

type OwnerDraft = {
  name: string;
  email: string;
  phone: string;
  ownershipPercent: string;
};

type OwnershipEntityOption = {
  id: string;
  name: string;
  entityType: string | null;
  ein: string;
};

type Props = {
  ownershipEntities: OwnershipEntityOption[];
};

export function AddPropertyWizard({ ownershipEntities }: Props) {
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [ownershipMode, setOwnershipMode] = useState<"existing" | "new" | "none">(
    ownershipEntities.length ? "existing" : "new",
  );
  const [owners, setOwners] = useState<OwnerDraft[]>([
    { name: "", email: "", phone: "", ownershipPercent: "" },
  ]);
  const [additionalIncome, setAdditionalIncome] = useState<AdditionalIncomeDraft[]>(
    ADDITIONAL_INCOME_PRESETS.map((preset) => ({ name: preset.name, monthlyAmount: "" })),
  );
  const [form, setForm] = useState({
    nickname: "",
    streetAddress: "",
    city: "",
    state: "",
    zipCode: "",
    propertyType: "RESIDENTIAL",
    ownershipEntityId: ownershipEntities[0]?.id || "",
    newEntityName: "",
    newEntityType: "LLC",
    entityEin: ownershipEntities[0]?.ein || "",
    dateAcquired: "",
    purchasePrice: "",
    monthlyRent: "",
    leaseLengthMonths: "",
    leaseExpiresAt: "",
    monthlyManagementFee: "",
    otherMonthlyExpenses: "",
    managerName: "",
    managerCompany: "",
    managerPhone: "",
    managerEmail: "",
    tenantName: "",
    tenantPhone: "",
    tenantEmail: "",
    tenantNotes: "",
    estimatedValue: "",
    assessedValue: "",
    annualTaxes: "",
    bedrooms: "",
    bathrooms: "",
    squareFootage: "",
    lotSizeSqFt: "",
    yearBuilt: "",
    insuranceCarrier: "",
    insurancePolicyNumber: "",
    insuranceRenewalDate: "",
    insurancePremium: "",
  });

  function update(key: keyof typeof form, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function applyExtractedFields(fields: ExtractedPropertyFields) {
    setForm((prev) => {
      const next = { ...prev };
      (Object.keys(fields) as (keyof ExtractedPropertyFields)[]).forEach((key) => {
        const value = fields[key];
        if (value && key in next) {
          // Prefer document values for empty fields; overwrite only when still blank
          // except nickname/address/core financial fields which users expect to fill from the doc.
          const current = next[key as keyof typeof next];
          const preferOverwrite = [
            "streetAddress",
            "city",
            "state",
            "zipCode",
            "nickname",
            "purchasePrice",
            "estimatedValue",
            "assessedValue",
            "annualTaxes",
            "monthlyRent",
            "bedrooms",
            "bathrooms",
            "squareFootage",
            "lotSizeSqFt",
            "yearBuilt",
            "dateAcquired",
            "propertyType",
            "insuranceCarrier",
            "insurancePolicyNumber",
            "insuranceRenewalDate",
            "insurancePremium",
            "managerName",
            "leaseExpiresAt",
            "leaseLengthMonths",
            "monthlyManagementFee",
          ].includes(key);
          if (preferOverwrite || !current) {
            (next as Record<string, string>)[key] = value;
          }
        }
      });
      return next;
    });
    setError(null);
  }

  function updateOwner(index: number, key: keyof OwnerDraft, value: string) {
    setOwners((prev) => prev.map((owner, i) => (i === index ? { ...owner, [key]: value } : owner)));
  }

  function next() {
    if (step === 0) {
      if (!form.nickname || !form.streetAddress || !form.city || !form.state || !form.zipCode) {
        setError("Please fill in the property nickname and full address to continue.");
        return;
      }
    }
    if (step === 1) {
      if (ownershipMode === "new" && !form.newEntityName.trim()) {
        setError("Please enter a name for the new ownership entity, or choose an existing one.");
        return;
      }
      if (ownershipMode === "existing" && !form.ownershipEntityId) {
        setError("Please choose an ownership entity, add a new one, or select no entity.");
        return;
      }
      if (ownershipMode !== "none" && form.entityEin && !isValidEin(form.entityEin)) {
        setError("EIN must be 9 digits (for example 12-3456789).");
        return;
      }
    }
    setError(null);
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
  }

  function back() {
    setError(null);
    setStep((s) => Math.max(s - 1, 0));
  }

  function updateAdditionalIncome(
    index: number,
    key: keyof AdditionalIncomeDraft,
    value: string,
  ) {
    setAdditionalIncome((prev) =>
      prev.map((row, i) => (i === index ? { ...row, [key]: value } : row)),
    );
  }

  function submit() {
    const data = new FormData();
    Object.entries(form).forEach(([key, value]) => data.set(key, value));
    data.set("ownershipMode", ownershipMode);
    data.set(
      "ownersJson",
      JSON.stringify(owners.filter((owner) => owner.name.trim().length > 0)),
    );
    data.set(
      "additionalIncomeJson",
      JSON.stringify(
        additionalIncome.filter((row) => row.name.trim() && row.monthlyAmount.trim()),
      ),
    );
    startTransition(async () => {
      const result = await createPropertyAction(data);
      if (result?.error) setError(result.error);
    });
  }

  const selectedEntityName =
    ownershipMode === "none"
      ? "No ownership entity"
      : ownershipMode === "new"
        ? form.newEntityName || "New entity"
        : ownershipEntities.find((e) => e.id === form.ownershipEntityId)?.name || "Not chosen";

  return (
    <div className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6 md:p-8">
      <p className="text-lg font-semibold text-[var(--primary)]">
        Step {step + 1} of {STEPS.length} — {STEPS[step]}
      </p>
      <div className="mt-4 flex flex-wrap gap-2" aria-hidden="true">
        {STEPS.map((label, index) => (
          <span
            key={label}
            className={`h-2 w-12 rounded-full ${index <= step ? "bg-[var(--primary)]" : "bg-[var(--border)]"}`}
          />
        ))}
      </div>

      {error ? (
        <p className="mt-4 rounded-xl border-2 border-[var(--danger)] bg-[var(--danger-soft)] px-4 py-3 text-lg" role="alert">
          {error}
        </p>
      ) : null}

      <div className="mt-8 space-y-5">
        {step === 0 ? (
          <>
            <PropertyDocumentImport onApply={applyExtractedFields} />
            <Field label="Property nickname" tip="A short name your family uses, like Oak Street Rental.">
              <Input value={form.nickname} onChange={(e) => update("nickname", e.target.value)} />
            </Field>
            <Field label="Street address">
              <Input value={form.streetAddress} onChange={(e) => update("streetAddress", e.target.value)} />
            </Field>
            <div className="grid gap-4 md:grid-cols-3">
              <Field label="City">
                <Input value={form.city} onChange={(e) => update("city", e.target.value)} />
              </Field>
              <Field label="State">
                <Input
                  value={form.state}
                  maxLength={2}
                  onChange={(e) => update("state", e.target.value.toUpperCase())}
                />
              </Field>
              <Field label="ZIP code">
                <Input value={form.zipCode} onChange={(e) => update("zipCode", e.target.value)} />
              </Field>
            </div>
            <fieldset>
              <legend className="mb-2 text-lg font-semibold">Property type</legend>
              <div className="flex flex-wrap gap-2">
                {TYPES.map((type) => (
                  <button
                    key={type.value}
                    type="button"
                    onClick={() => update("propertyType", type.value)}
                    className={`min-h-14 rounded-xl px-4 text-lg font-semibold ${
                      form.propertyType === type.value
                        ? "bg-[var(--primary)] text-white"
                        : "bg-[var(--muted)]"
                    }`}
                  >
                    {type.label}
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Date acquired">
                <Input
                  type="date"
                  value={form.dateAcquired}
                  onChange={(e) => update("dateAcquired", e.target.value)}
                />
              </Field>
              <Field label="Purchase price">
                <Input
                  value={form.purchasePrice}
                  onChange={(e) => update("purchasePrice", e.target.value)}
                  placeholder="Optional"
                />
              </Field>
            </div>
          </>
        ) : null}

        {step === 1 ? (
          <>
            <fieldset>
              <legend className="mb-2 flex items-center text-lg font-semibold">
                Ownership entity
                <HelpTip text="Choose the trust, LLC, IRA, or other legal entity that holds the property. You can also add a new entity." />
              </legend>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setOwnershipMode("none");
                    setForm((prev) => ({ ...prev, ownershipEntityId: "", entityEin: "" }));
                  }}
                  className={`min-h-14 rounded-xl px-4 text-lg font-semibold ${
                    ownershipMode === "none" ? "bg-[var(--primary)] text-white" : "bg-[var(--muted)]"
                  }`}
                >
                  No entity
                </button>
                {ownershipEntities.map((entity) => (
                  <button
                    key={entity.id}
                    type="button"
                    onClick={() => {
                      setOwnershipMode("existing");
                      setForm((prev) => ({
                        ...prev,
                        ownershipEntityId: entity.id,
                        entityEin: entity.ein,
                      }));
                    }}
                    className={`min-h-14 rounded-xl px-4 text-lg font-semibold ${
                      ownershipMode === "existing" && form.ownershipEntityId === entity.id
                        ? "bg-[var(--primary)] text-white"
                        : "bg-[var(--muted)]"
                    }`}
                  >
                    {entity.name}
                    {entity.entityType ? ` (${entity.entityType})` : ""}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    setOwnershipMode("new");
                    setForm((prev) => ({ ...prev, ownershipEntityId: "", entityEin: "" }));
                  }}
                  className={`min-h-14 rounded-xl px-4 text-lg font-semibold ${
                    ownershipMode === "new" ? "bg-[var(--primary)] text-white" : "bg-[var(--muted)]"
                  }`}
                >
                  Add new entity
                </button>
              </div>
            </fieldset>

            {ownershipMode === "new" ? (
              <div className="grid gap-4 rounded-2xl bg-white p-4 md:grid-cols-2">
                <Field label="New entity name">
                  <Input
                    value={form.newEntityName}
                    onChange={(e) => update("newEntityName", e.target.value)}
                    placeholder="Example: Oak Holdings LLC"
                  />
                </Field>
                <Field label="Entity type">
                  <select
                    className="min-h-14 w-full rounded-xl border-2 border-[var(--border-strong)] bg-white px-4 text-lg"
                    value={form.newEntityType}
                    onChange={(e) => update("newEntityType", e.target.value)}
                  >
                    {OWNERSHIP_ENTITY_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            ) : null}

            {ownershipMode === "existing" || ownershipMode === "new" ? (
              <Field
                label="EIN (tax ID)"
                tip="Employer Identification Number for this LLC or entity. Stored encrypted."
              >
                <Input
                  value={form.entityEin}
                  onChange={(e) => update("entityEin", formatEin(e.target.value))}
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="12-3456789"
                  maxLength={10}
                />
              </Field>
            ) : null}

            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-xl font-semibold">Person(s) who own</h3>
                <Button
                  type="button"
                  variant="secondary"
                  size="small"
                  onClick={() =>
                    setOwners((prev) => [
                      ...prev,
                      { name: "", email: "", phone: "", ownershipPercent: "" },
                    ])
                  }
                >
                  Add another owner
                </Button>
              </div>
              <p className="text-lg text-[var(--muted-foreground)]">
                Add one or more people who own this property. Ownership percent is optional.
              </p>
              {owners.map((owner, index) => (
                <div key={index} className="space-y-3 rounded-2xl border border-[var(--border)] bg-white p-4">
                  <p className="text-lg font-semibold">Owner {index + 1}</p>
                  <Field label="Full name">
                    <Input
                      value={owner.name}
                      onChange={(e) => updateOwner(index, "name", e.target.value)}
                      placeholder="Example: Pat Pacht"
                    />
                  </Field>
                  <div className="grid gap-4 md:grid-cols-3">
                    <Field label="Email">
                      <Input
                        type="email"
                        value={owner.email}
                        onChange={(e) => updateOwner(index, "email", e.target.value)}
                      />
                    </Field>
                    <Field label="Phone">
                      <Input
                        value={owner.phone}
                        onChange={(e) => updateOwner(index, "phone", e.target.value)}
                      />
                    </Field>
                    <Field label="Ownership %">
                      <Input
                        value={owner.ownershipPercent}
                        onChange={(e) => updateOwner(index, "ownershipPercent", e.target.value)}
                        placeholder="Optional"
                      />
                    </Field>
                  </div>
                  {owners.length > 1 ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="small"
                      onClick={() => setOwners((prev) => prev.filter((_, i) => i !== index))}
                    >
                      Remove this owner
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
          </>
        ) : null}

        {step === 2 ? (
          <>
            <div className="space-y-4 rounded-2xl border border-[var(--border)] bg-white p-4">
              <div>
                <h3 className="text-xl font-semibold">Tenant (optional)</h3>
                <p className="mt-1 text-lg text-[var(--muted-foreground)]">
                  Add the current renter&apos;s contact details. You can leave this blank and fill it in
                  later when editing the property.
                </p>
              </div>
              <Field label="Tenant name">
                <Input
                  value={form.tenantName}
                  onChange={(e) => update("tenantName", e.target.value)}
                  placeholder="Example: Alex Rivera"
                />
              </Field>
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Tenant phone">
                  <Input
                    value={form.tenantPhone}
                    onChange={(e) => update("tenantPhone", e.target.value)}
                    placeholder="555-0100"
                  />
                </Field>
                <Field label="Tenant email">
                  <Input
                    type="email"
                    value={form.tenantEmail}
                    onChange={(e) => update("tenantEmail", e.target.value)}
                    placeholder="tenant@example.com"
                  />
                </Field>
              </div>
              <Field
                label="Tenant notes"
                tip="Optional notes such as move-in date, pets, or preferred contact method."
              >
                <Textarea
                  value={form.tenantNotes}
                  onChange={(e) => update("tenantNotes", e.target.value)}
                  placeholder="Optional"
                />
              </Field>
            </div>

            <div className="space-y-4 rounded-2xl border border-[var(--border)] bg-white p-4">
              <div>
                <h3 className="text-xl font-semibold">Property manager (optional)</h3>
                <p className="mt-1 text-lg text-[var(--muted-foreground)]">
                  Who to call for day-to-day property management.
                </p>
              </div>
              <Field label="Property manager name">
                <Input
                  value={form.managerName}
                  onChange={(e) => update("managerName", e.target.value)}
                />
              </Field>
              <Field label="Property manager company">
                <Input
                  value={form.managerCompany}
                  onChange={(e) => update("managerCompany", e.target.value)}
                />
              </Field>
              <div className="grid gap-4 md:grid-cols-2">
                <Field label="Phone">
                  <Input
                    value={form.managerPhone}
                    onChange={(e) => update("managerPhone", e.target.value)}
                  />
                </Field>
                <Field label="Email">
                  <Input
                    type="email"
                    value={form.managerEmail}
                    onChange={(e) => update("managerEmail", e.target.value)}
                  />
                </Field>
              </div>
            </div>
          </>
        ) : null}

        {step === 3 ? (
          <>
            <div className="grid gap-4 md:grid-cols-3">
              <Field
                label="Current monthly rent"
                tip="What the tenant pays each month today. This also fills Rental income on the property P&L for the rest of this year."
              >
                <Input
                  value={form.monthlyRent}
                  onChange={(e) => update("monthlyRent", e.target.value)}
                  placeholder="Example: 2400"
                />
              </Field>
              <Field label="Lease length (months)" tip="How long the current lease runs, in months.">
                <Input
                  value={form.leaseLengthMonths}
                  onChange={(e) => update("leaseLengthMonths", e.target.value)}
                  placeholder="Example: 12"
                  inputMode="numeric"
                />
              </Field>
              <Field label="Lease expiration date">
                <Input
                  type="date"
                  value={form.leaseExpiresAt}
                  onChange={(e) => update("leaseExpiresAt", e.target.value)}
                />
              </Field>
            </div>

            <div className="space-y-4 rounded-2xl border border-[var(--border)] bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-xl font-semibold">Additional monthly income</h3>
                  <p className="mt-1 text-lg text-[var(--muted-foreground)]">
                    Optional amounts for pet fees, late fees, and other income. These post to the
                    property and portfolio P&amp;L for the remaining months of this year.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="small"
                  onClick={() =>
                    setAdditionalIncome((prev) => [...prev, { name: "", monthlyAmount: "" }])
                  }
                >
                  Add income source
                </Button>
              </div>
              <div className="space-y-3">
                {additionalIncome.map((row, index) => {
                  const preset = ADDITIONAL_INCOME_PRESETS.find((item) => item.name === row.name);
                  return (
                    <div
                      key={`${row.name}-${index}`}
                      className="grid gap-3 rounded-xl border border-[var(--border)] p-3 md:grid-cols-[1.4fr_1fr_auto]"
                    >
                      <Field label={index === 0 ? "Income source" : undefined}>
                        <Input
                          value={row.name}
                          onChange={(e) => updateAdditionalIncome(index, "name", e.target.value)}
                          placeholder="Example: Parking income"
                          list="additional-income-presets"
                        />
                      </Field>
                      <Field label={index === 0 ? "Amount / month" : undefined}>
                        <Input
                          value={row.monthlyAmount}
                          onChange={(e) =>
                            updateAdditionalIncome(index, "monthlyAmount", e.target.value)
                          }
                          placeholder={preset?.placeholder || "Example: 50"}
                          inputMode="decimal"
                        />
                      </Field>
                      <div className={index === 0 ? "flex items-end" : "flex items-center"}>
                        <Button
                          type="button"
                          variant="secondary"
                          size="small"
                          onClick={() =>
                            setAdditionalIncome((prev) =>
                              prev.length === 1
                                ? [{ name: "", monthlyAmount: "" }]
                                : prev.filter((_, i) => i !== index),
                            )
                          }
                        >
                          Remove
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
              <datalist id="additional-income-presets">
                {ADDITIONAL_INCOME_PRESETS.map((preset) => (
                  <option key={preset.name} value={preset.name} />
                ))}
              </datalist>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <Field
                label="Property management fee / month"
                tip="Optional planning figure. Enter it on the P&L worksheet if you want it posted."
              >
                <Input
                  value={form.monthlyManagementFee}
                  onChange={(e) => update("monthlyManagementFee", e.target.value)}
                />
              </Field>
              <Field
                label="Other fixed expenses / month"
                tip="HOA dues, owner-paid utilities, or similar recurring costs."
              >
                <Input
                  value={form.otherMonthlyExpenses}
                  onChange={(e) => update("otherMonthlyExpenses", e.target.value)}
                />
              </Field>
            </div>
            <Field
              label="Current estimated market value"
              tip="This is an estimate only. It is not a guaranteed appraisal."
            >
              <Input
                value={form.estimatedValue}
                onChange={(e) => update("estimatedValue", e.target.value)}
              />
            </Field>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Assessed value">
                <Input
                  value={form.assessedValue}
                  onChange={(e) => update("assessedValue", e.target.value)}
                />
              </Field>
              <Field label="Annual property taxes">
                <Input value={form.annualTaxes} onChange={(e) => update("annualTaxes", e.target.value)} />
              </Field>
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              <Field label="Bedrooms">
                <Input
                  value={form.bedrooms}
                  onChange={(e) => update("bedrooms", e.target.value)}
                  inputMode="numeric"
                />
              </Field>
              <Field label="Bathrooms">
                <Input
                  value={form.bathrooms}
                  onChange={(e) => update("bathrooms", e.target.value)}
                  inputMode="decimal"
                />
              </Field>
              <Field label="Year built">
                <Input
                  value={form.yearBuilt}
                  onChange={(e) => update("yearBuilt", e.target.value)}
                  inputMode="numeric"
                />
              </Field>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Living area (sq ft)">
                <Input
                  value={form.squareFootage}
                  onChange={(e) => update("squareFootage", e.target.value)}
                  inputMode="numeric"
                />
              </Field>
              <Field label="Lot size (sq ft)">
                <Input
                  value={form.lotSizeSqFt}
                  onChange={(e) => update("lotSizeSqFt", e.target.value)}
                  inputMode="numeric"
                />
              </Field>
            </div>
          </>
        ) : null}

        {step === 4 ? (
          <>
            <Field label="Insurance carrier">
              <Input
                value={form.insuranceCarrier}
                onChange={(e) => update("insuranceCarrier", e.target.value)}
              />
            </Field>
            <Field label="Policy number">
              <Input
                value={form.insurancePolicyNumber}
                onChange={(e) => update("insurancePolicyNumber", e.target.value)}
              />
            </Field>
            <Field
              label="Annual premium"
              tip="Yearly cost of the policy. Financials uses this for portfolio planning."
            >
              <Input
                value={form.insurancePremium}
                onChange={(e) => update("insurancePremium", e.target.value)}
                inputMode="decimal"
                placeholder="2400"
              />
            </Field>
            <Field label="Renewal date">
              <Input
                type="date"
                value={form.insuranceRenewalDate}
                onChange={(e) => update("insuranceRenewalDate", e.target.value)}
              />
            </Field>
            <p className="text-lg text-[var(--muted-foreground)]">
              If you enter a renewal date, Pacht Investments creates one reminder 30 days before it.
            </p>
          </>
        ) : null}

        {step === 5 ? (
          <div className="space-y-3 rounded-2xl bg-white p-5 text-lg">
            <h2 className="text-2xl font-semibold">Review before saving</h2>
            <p>
              <strong>{form.nickname || "Untitled property"}</strong>
            </p>
            <p>
              {form.streetAddress}, {form.city}, {form.state} {form.zipCode}
            </p>
            <p>Type: {TYPES.find((t) => t.value === form.propertyType)?.label}</p>
            <p>Ownership entity: {selectedEntityName}</p>
            {ownershipMode !== "none" ? (
              <p>EIN: {form.entityEin || "Not added yet"}</p>
            ) : null}
            <p>
              Owners:{" "}
              {owners.filter((o) => o.name.trim()).map((o) => o.name).join(", ") || "Not added yet"}
            </p>
            <p>Monthly rent: {form.monthlyRent || "Not added yet"}</p>
            <p>
              Additional income:{" "}
              {additionalIncome
                .filter((row) => row.name.trim() && row.monthlyAmount.trim())
                .map((row) => `${row.name} $${row.monthlyAmount}/mo`)
                .join(" · ") || "None"}
            </p>
            <p>
              Lease: {form.leaseLengthMonths ? `${form.leaseLengthMonths} months` : "Length not set"}
              {form.leaseExpiresAt ? ` · Expires ${form.leaseExpiresAt}` : ""}
            </p>
            <p>Tenant: {form.tenantName || "Not added yet"}</p>
            <p>Manager: {form.managerName || "Not added yet"}</p>
            <p>Estimated value: {form.estimatedValue || "Not added yet"}</p>
            <p>
              Insurance: {form.insuranceCarrier || "Not added yet"}
              {form.insurancePremium ? ` · Premium $${form.insurancePremium}/year` : ""}
            </p>
            <Textarea
              readOnly
              value="Optional sections can be completed later from the property page."
              className="bg-[var(--muted)]"
            />
          </div>
        ) : null}
      </div>

      <div className="mt-8 flex flex-wrap gap-3">
        <Button type="button" variant="outline" onClick={back} disabled={step === 0 || pending}>
          Back
        </Button>
        {step < STEPS.length - 1 ? (
          <>
            <Button type="button" variant="secondary" onClick={next} disabled={pending}>
              Skip for now
            </Button>
            <Button type="button" onClick={next} disabled={pending}>
              Continue
            </Button>
          </>
        ) : (
          <Button type="button" onClick={submit} disabled={pending} size="large">
            {pending ? "Saving..." : "Save Property"}
          </Button>
        )}
      </div>
    </div>
  );
}

function Field({
  label,
  tip,
  children,
}: {
  label?: string;
  tip?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      {label || tip ? (
        <div className="flex items-center">
          {label ? <Label>{label}</Label> : null}
          {tip ? <HelpTip text={tip} /> : null}
        </div>
      ) : null}
      {children}
    </div>
  );
}
