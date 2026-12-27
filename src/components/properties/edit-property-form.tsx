"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { HelpTip } from "@/components/ui/help-tip";
import { formatEin } from "@/lib/ein";
import { OWNERSHIP_ENTITY_TYPES } from "@/lib/ownership-entity-types";
import {
  ADDITIONAL_INCOME_PRESETS,
  type AdditionalIncomeDraft,
} from "@/lib/accounting/property-income";
import { updatePropertyBasicsAction } from "@/server/actions/properties";

const PROPERTY_TYPES = [
  { value: "RESIDENTIAL", label: "Residential" },
  { value: "COMMERCIAL", label: "Commercial" },
  { value: "VACANT_LAND", label: "Vacant Land" },
  { value: "OTHER", label: "Other" },
] as const;

const selectClassName =
  "min-h-14 w-full rounded-xl border-2 border-[var(--border-strong)] bg-white px-4 text-lg";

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
  property: {
    id: string;
    nickname: string;
    streetAddress: string;
    city: string;
    state: string;
    zipCode: string;
    propertyType: string;
    dateAcquired: string;
    purchasePrice: string;
    ownershipEntityId: string | null;
    monthlyRent: string;
    leaseLengthMonths: string;
    leaseExpiresAt: string;
    monthlyManagementFee: string;
    otherMonthlyExpenses: string;
    estimatedValue: string;
    assessedValue: string;
    annualTaxes: string;
    bedrooms: string;
    bathrooms: string;
    squareFootage: string;
    lotSizeSqFt: string;
    yearBuilt: string;
    owners: OwnerDraft[];
    tenant: {
      name: string;
      phone: string;
      email: string;
      notes: string;
    };
    manager: {
      name: string;
      company: string;
      phone: string;
      email: string;
    };
    insurance: {
      policyId: string;
      carrier: string;
      policyNumber: string;
      premium: string;
      renewalDate: string;
    };
    additionalIncome: AdditionalIncomeDraft[];
  };
  ownershipEntities: OwnershipEntityOption[];
};

export function EditPropertyForm({ property, ownershipEntities }: Props) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [ownershipMode, setOwnershipMode] = useState<"existing" | "new" | "none">(
    property.ownershipEntityId ? "existing" : "none",
  );
  const [ownershipEntityId, setOwnershipEntityId] = useState(property.ownershipEntityId || "");
  const [newEntityName, setNewEntityName] = useState("");
  const [newEntityType, setNewEntityType] = useState("LLC");
  const [entityEin, setEntityEin] = useState(() => {
    const current = ownershipEntities.find((e) => e.id === property.ownershipEntityId);
    return current?.ein || "";
  });
  const [owners, setOwners] = useState<OwnerDraft[]>(
    property.owners.length
      ? property.owners
      : [{ name: "", email: "", phone: "", ownershipPercent: "" }],
  );
  const [additionalIncome, setAdditionalIncome] = useState<AdditionalIncomeDraft[]>(
    property.additionalIncome.length
      ? property.additionalIncome
      : [{ name: "", monthlyAmount: "" }],
  );

  function updateOwner(index: number, key: keyof OwnerDraft, value: string) {
    setOwners((prev) => prev.map((owner, i) => (i === index ? { ...owner, [key]: value } : owner)));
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

  function selectExistingEntity(entity: OwnershipEntityOption) {
    setOwnershipMode("existing");
    setOwnershipEntityId(entity.id);
    setEntityEin(entity.ein);
  }

  return (
    <form
      className="space-y-6 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6"
      action={(formData) => {
        formData.set("ownershipMode", ownershipMode);
        formData.set("ownershipEntityId", ownershipEntityId);
        formData.set("newEntityName", newEntityName);
        formData.set("newEntityType", newEntityType);
        formData.set("entityEin", entityEin);
        formData.set(
          "ownersJson",
          JSON.stringify(owners.filter((owner) => owner.name.trim().length > 0)),
        );
        formData.set(
          "additionalIncomeJson",
          JSON.stringify(
            additionalIncome.filter((row) => row.name.trim() && row.monthlyAmount.trim()),
          ),
        );
        startTransition(async () => {
          const result = await updatePropertyBasicsAction(property.id, formData);
          if (result?.error) setError(result.error);
        });
      }}
    >
      <fieldset className="space-y-4">
        <legend className="mb-1 text-xl font-semibold">Basic information</legend>
        <div className="space-y-2">
          <Label htmlFor="nickname">Property nickname</Label>
          <Input id="nickname" name="nickname" defaultValue={property.nickname} required />
        </div>
        <div className="space-y-2">
          <Label htmlFor="streetAddress">Street address</Label>
          <Input
            id="streetAddress"
            name="streetAddress"
            defaultValue={property.streetAddress}
            required
          />
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          <div className="space-y-2">
            <Label htmlFor="city">City</Label>
            <Input id="city" name="city" defaultValue={property.city} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="state">State</Label>
            <Input id="state" name="state" defaultValue={property.state} required maxLength={2} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="zipCode">ZIP code</Label>
            <Input id="zipCode" name="zipCode" defaultValue={property.zipCode} required />
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          <div className="space-y-2">
            <Label htmlFor="propertyType">Property type</Label>
            <select
              id="propertyType"
              name="propertyType"
              defaultValue={property.propertyType}
              className={selectClassName}
            >
              {PROPERTY_TYPES.map((type) => (
                <option key={type.value} value={type.value}>
                  {type.label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="dateAcquired">Date acquired</Label>
            <Input
              id="dateAcquired"
              name="dateAcquired"
              type="date"
              defaultValue={property.dateAcquired}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="purchasePrice">Purchase price</Label>
            <Input
              id="purchasePrice"
              name="purchasePrice"
              defaultValue={property.purchasePrice}
              placeholder="Example: 325000"
              inputMode="decimal"
            />
          </div>
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 flex items-center text-lg font-semibold">
          Ownership entity
          <HelpTip text="Choose the trust, LLC, IRA, or other legal entity that holds the property." />
        </legend>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              setOwnershipMode("none");
              setOwnershipEntityId("");
              setEntityEin("");
            }}
            className={`min-h-12 rounded-xl px-4 text-lg font-semibold ${
              ownershipMode === "none" ? "bg-[var(--primary)] text-white" : "bg-[var(--muted)]"
            }`}
          >
            No entity
          </button>
          {ownershipEntities.map((entity) => (
            <button
              key={entity.id}
              type="button"
              onClick={() => selectExistingEntity(entity)}
              className={`min-h-12 rounded-xl px-4 text-lg font-semibold ${
                ownershipMode === "existing" && ownershipEntityId === entity.id
                  ? "bg-[var(--primary)] text-white"
                  : "bg-[var(--muted)]"
              }`}
            >
              {entity.name}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setOwnershipMode("new");
              setOwnershipEntityId("");
              setEntityEin("");
            }}
            className={`min-h-12 rounded-xl px-4 text-lg font-semibold ${
              ownershipMode === "new" ? "bg-[var(--primary)] text-white" : "bg-[var(--muted)]"
            }`}
          >
            Add new entity
          </button>
        </div>
      </fieldset>

      {ownershipMode === "new" ? (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="newEntityName">New entity name</Label>
            <Input
              id="newEntityName"
              value={newEntityName}
              onChange={(e) => setNewEntityName(e.target.value)}
              placeholder="Example: Oak Holdings LLC"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="newEntityType">Entity type</Label>
            <select
              id="newEntityType"
              value={newEntityType}
              onChange={(e) => setNewEntityType(e.target.value)}
              className={selectClassName}
            >
              {OWNERSHIP_ENTITY_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </div>
        </div>
      ) : null}

      {ownershipMode === "existing" || ownershipMode === "new" ? (
        <div className="space-y-2">
          <Label htmlFor="entityEin" className="flex items-center">
            EIN (tax ID)
            <HelpTip text="Employer Identification Number for this LLC or entity. Stored encrypted. Clearing the field removes the saved EIN." />
          </Label>
          <Input
            id="entityEin"
            name="entityEin"
            value={entityEin}
            onChange={(e) => setEntityEin(formatEin(e.target.value))}
            inputMode="numeric"
            autoComplete="off"
            placeholder="12-3456789"
            maxLength={10}
          />
        </div>
      ) : null}

      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">Person(s) who own</h2>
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
        {owners.map((owner, index) => (
          <div key={index} className="space-y-3 rounded-2xl border border-[var(--border)] bg-white p-4">
            <p className="font-semibold">Owner {index + 1}</p>
            <div className="space-y-2">
              <Label>Full name</Label>
              <Input
                value={owner.name}
                onChange={(e) => updateOwner(index, "name", e.target.value)}
              />
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              <div className="space-y-2">
                <Label>Email</Label>
                <Input
                  type="email"
                  value={owner.email}
                  onChange={(e) => updateOwner(index, "email", e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>Phone</Label>
                <Input
                  value={owner.phone}
                  onChange={(e) => updateOwner(index, "phone", e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label>Ownership %</Label>
                <Input
                  value={owner.ownershipPercent}
                  onChange={(e) => updateOwner(index, "ownershipPercent", e.target.value)}
                />
              </div>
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

      <fieldset>
        <legend className="mb-2 flex items-center text-lg font-semibold">
          Tenant
          <HelpTip text="Optional. Current renter contact details for this property. Clear the name to remove the saved tenant." />
        </legend>
        <div className="space-y-4 rounded-2xl border border-[var(--border)] bg-white p-4">
          <div className="space-y-2">
            <Label htmlFor="tenantName">Tenant name</Label>
            <Input
              id="tenantName"
              name="tenantName"
              defaultValue={property.tenant.name}
              placeholder="Example: Alex Rivera"
            />
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="tenantPhone">Tenant phone</Label>
              <Input
                id="tenantPhone"
                name="tenantPhone"
                defaultValue={property.tenant.phone}
                placeholder="555-0100"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="tenantEmail">Tenant email</Label>
              <Input
                id="tenantEmail"
                name="tenantEmail"
                type="email"
                defaultValue={property.tenant.email}
                placeholder="tenant@example.com"
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="tenantNotes">Tenant notes</Label>
            <Input
              id="tenantNotes"
              name="tenantNotes"
              defaultValue={property.tenant.notes}
              placeholder="Optional notes"
            />
          </div>
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-lg font-semibold">Property manager</legend>
        <div className="space-y-4 rounded-2xl border border-[var(--border)] bg-white p-4">
          <div className="space-y-2">
            <Label htmlFor="managerName">Manager name</Label>
            <Input
              id="managerName"
              name="managerName"
              defaultValue={property.manager.name}
              placeholder="Example: Jordan Lee"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="managerCompany">Company</Label>
            <Input
              id="managerCompany"
              name="managerCompany"
              defaultValue={property.manager.company}
              placeholder="Optional"
            />
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="managerPhone">Phone</Label>
              <Input
                id="managerPhone"
                name="managerPhone"
                defaultValue={property.manager.phone}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="managerEmail">Email</Label>
              <Input
                id="managerEmail"
                name="managerEmail"
                type="email"
                defaultValue={property.manager.email}
              />
            </div>
          </div>
        </div>
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="mb-1 text-xl font-semibold">Rent, lease, and income</legend>
        <div className="grid gap-4 md:grid-cols-3">
          <div className="space-y-2">
            <Label htmlFor="monthlyRent">Current monthly rent</Label>
            <Input id="monthlyRent" name="monthlyRent" defaultValue={property.monthlyRent} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="leaseLengthMonths">Lease length (months)</Label>
            <Input
              id="leaseLengthMonths"
              name="leaseLengthMonths"
              defaultValue={property.leaseLengthMonths}
              inputMode="numeric"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="leaseExpiresAt">Lease expiration date</Label>
            <Input
              id="leaseExpiresAt"
              name="leaseExpiresAt"
              type="date"
              defaultValue={property.leaseExpiresAt}
            />
          </div>
        </div>

        <div className="space-y-4 rounded-2xl border border-[var(--border)] bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold">Additional monthly income</h3>
              <p className="mt-1 text-base text-[var(--muted-foreground)]">
                Pet fees, late fees, and other income that sync into Financials.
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
                  key={`addl-${index}`}
                  className="grid gap-3 rounded-xl border border-[var(--border)] p-3 md:grid-cols-[1.4fr_1fr_auto]"
                >
                  <div className="space-y-2">
                    {index === 0 ? <Label>Income source</Label> : null}
                    <Input
                      value={row.name}
                      onChange={(e) => updateAdditionalIncome(index, "name", e.target.value)}
                      placeholder="Example: Parking income"
                      list="edit-additional-income-presets"
                    />
                  </div>
                  <div className="space-y-2">
                    {index === 0 ? <Label>Amount / month</Label> : null}
                    <Input
                      value={row.monthlyAmount}
                      onChange={(e) =>
                        updateAdditionalIncome(index, "monthlyAmount", e.target.value)
                      }
                      placeholder={preset?.placeholder || "Example: 50"}
                      inputMode="decimal"
                    />
                  </div>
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
          <datalist id="edit-additional-income-presets">
            {ADDITIONAL_INCOME_PRESETS.map((preset) => (
              <option key={preset.name} value={preset.name} />
            ))}
          </datalist>
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-lg font-semibold">Fixed monthly expenses</legend>
        <p className="mb-3 text-base text-[var(--muted-foreground)]">
          These sync into this property&apos;s Financials worksheet and the portfolio P&amp;L.
        </p>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="monthlyManagementFee">Property management fee / month</Label>
            <Input
              id="monthlyManagementFee"
              name="monthlyManagementFee"
              defaultValue={property.monthlyManagementFee}
              placeholder="240"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="otherMonthlyExpenses">Other fixed expenses / month</Label>
            <Input
              id="otherMonthlyExpenses"
              name="otherMonthlyExpenses"
              defaultValue={property.otherMonthlyExpenses}
              placeholder="HOA, utilities, etc."
            />
          </div>
        </div>
      </fieldset>

      <fieldset className="space-y-4">
        <legend className="mb-1 text-xl font-semibold">Value and taxes</legend>
        <div className="space-y-2">
          <div className="flex items-center">
            <Label htmlFor="estimatedValue">Current estimated market value</Label>
            <HelpTip text="This is an estimate only. It is not a guaranteed appraisal. Saving a new value creates an updated valuation record." />
          </div>
          <Input
            id="estimatedValue"
            name="estimatedValue"
            defaultValue={property.estimatedValue}
            placeholder="Example: 425000"
            inputMode="decimal"
          />
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="assessedValue">Assessed value</Label>
            <Input
              id="assessedValue"
              name="assessedValue"
              defaultValue={property.assessedValue}
              inputMode="decimal"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="annualTaxes">Annual property taxes</Label>
            <Input
              id="annualTaxes"
              name="annualTaxes"
              defaultValue={property.annualTaxes}
              inputMode="decimal"
            />
          </div>
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-lg font-semibold">Property details (manual entry)</legend>
        <div className="grid gap-4 md:grid-cols-3">
          <div className="space-y-2">
            <Label htmlFor="bedrooms">Bedrooms</Label>
            <Input
              id="bedrooms"
              name="bedrooms"
              defaultValue={property.bedrooms}
              inputMode="numeric"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="bathrooms">Bathrooms</Label>
            <Input
              id="bathrooms"
              name="bathrooms"
              defaultValue={property.bathrooms}
              inputMode="decimal"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="yearBuilt">Year built</Label>
            <Input
              id="yearBuilt"
              name="yearBuilt"
              defaultValue={property.yearBuilt}
              inputMode="numeric"
            />
          </div>
        </div>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="squareFootage">Living area (sq ft)</Label>
            <Input
              id="squareFootage"
              name="squareFootage"
              defaultValue={property.squareFootage}
              inputMode="numeric"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="lotSizeSqFt">Lot size (sq ft)</Label>
            <Input
              id="lotSizeSqFt"
              name="lotSizeSqFt"
              defaultValue={property.lotSizeSqFt}
              inputMode="numeric"
            />
          </div>
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-lg font-semibold">Insurance</legend>
        <input type="hidden" name="insurancePolicyId" defaultValue={property.insurance.policyId} />
        <div className="space-y-4 rounded-2xl border border-[var(--border)] bg-white p-4">
          <div className="space-y-2">
            <Label htmlFor="insuranceCarrier">Insurance carrier</Label>
            <Input
              id="insuranceCarrier"
              name="insuranceCarrier"
              defaultValue={property.insurance.carrier}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="insurancePolicyNumber">Policy number</Label>
            <Input
              id="insurancePolicyNumber"
              name="insurancePolicyNumber"
              defaultValue={property.insurance.policyNumber}
            />
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <div className="flex items-center">
                <Label htmlFor="insurancePremium">Annual premium</Label>
                <HelpTip text="Yearly cost of the policy. Financials uses this for portfolio planning." />
              </div>
              <Input
                id="insurancePremium"
                name="insurancePremium"
                defaultValue={property.insurance.premium}
                inputMode="decimal"
                placeholder="2400"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="insuranceRenewalDate">Renewal date</Label>
              <Input
                id="insuranceRenewalDate"
                name="insuranceRenewalDate"
                type="date"
                defaultValue={property.insurance.renewalDate}
              />
            </div>
          </div>
        </div>
      </fieldset>

      {error ? <p className="text-lg text-[var(--danger)]">{error}</p> : null}
      <Button type="submit" size="large" disabled={pending}>
        {pending ? "Saving..." : "Save Changes"}
      </Button>
    </form>
  );
}
