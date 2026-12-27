import Link from "next/link";
import { notFound, unstable_rethrow } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireSession, assertPropertyAccess } from "@/lib/session";
import { hasPermission } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/permissions";
import { BackLink } from "@/components/layout/back-link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { formatCurrency, formatDate, propertyTypeLabel } from "@/lib/utils";
import { maskOwnershipEin } from "@/lib/ownership-ein";
import { PropertyNotesForm } from "@/components/properties/notes-form";
import { ValuationOverrideForm } from "@/components/properties/valuation-override-form";
import { ArchivePropertyButton } from "@/components/properties/archive-property-button";
import { PropertyManagerForm } from "@/components/properties/property-manager-form";
import { InsurancePolicyForm } from "@/components/properties/insurance-policy-form";
import { PropertyFinancialsPanel } from "@/components/financials/property-financials-panel";
import { buildPropertyYearWorksheet, listLedgerEntries } from "@/services/ledger";

const TABS = [
  "overview",
  "financials",
  "maintenance",
  "insurance",
  "documents",
  "emails",
  "contacts",
  "notes",
] as const;

export default async function PropertyDetailPage(props: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; created?: string; saved?: string; year?: string }>;
}) {
  try {
    return await renderPropertyDetailPage(props);
  } catch (error) {
    unstable_rethrow(error);
    console.error("property_detail_failed", error);
    const message = error instanceof Error ? error.message : String(error);
    const stack = error instanceof Error ? error.stack : "";
    return (
      <div className="space-y-4 p-6">
        <BackLink href="/properties" label="Back to Properties" />
        <h1 className="text-3xl font-semibold">Couldn’t open this property</h1>
        <p className="text-lg text-[var(--muted-foreground)]">
          Showing the technical error so we can finish the fix:
        </p>
        <pre className="overflow-auto rounded-xl bg-[var(--muted)] p-4 text-sm whitespace-pre-wrap">
          {message}
        </pre>
        {stack ? (
          <pre className="overflow-auto rounded-xl bg-[var(--muted)] p-4 text-xs whitespace-pre-wrap">
            {stack}
          </pre>
        ) : null}
      </div>
    );
  }
}

async function renderPropertyDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; created?: string; saved?: string; year?: string }>;
}) {
  const session = await requireSession();
  const { id } = await params;
  const query = await searchParams;
  const tab = (TABS.includes((query.tab as (typeof TABS)[number]) ?? "overview")
    ? query.tab
    : "overview") as (typeof TABS)[number];
  const ledgerYear = Number(query.year) || new Date().getFullYear();

  const access = await assertPropertyAccess(
    id,
    session.user.organizationId,
    session.user.id,
    session.user.roleKey,
  );
  if (!access) notFound();

  const property = await prisma.property.findFirst({
    where: { id, organizationId: session.user.organizationId, deletedAt: null },
    include: {
      ownershipEntity: true,
      owners: { where: { deletedAt: null }, orderBy: { createdAt: "asc" } },
      valuations: { orderBy: { createdAt: "desc" }, take: 3 },
      taxRecords: { orderBy: { createdAt: "desc" }, take: 1 },
      mortgages: { take: 1 },
      insurancePolicies: { where: { deletedAt: null }, include: { agentContact: true } },
      maintenanceRecords: {
        where: { deletedAt: null },
        include: { contractor: true },
        orderBy: { completedAt: "desc" },
        take: 20,
      },
      documents: { where: { deletedAt: null }, orderBy: { createdAt: "desc" }, take: 20 },
      reminders: {
        where: { deletedAt: null, status: { in: ["OVERDUE", "DUE_SOON", "UPCOMING"] } },
        orderBy: { dueDate: "asc" },
        take: 5,
      },
      contacts: { include: { contact: true } },
      notes: {
        where: { deletedAt: null },
        include: { author: true },
        orderBy: { createdAt: "desc" },
        take: 20,
      },
      emailThreads: { orderBy: { receivedAt: "desc" }, take: 10 },
    },
  });

  if (!property) notFound();

  const valuation = property.valuations[0];
  const tax = property.taxRecords[0];
  const manager = property.contacts.find((c) => c.role === "PROPERTY_MANAGER")?.contact;
  const tenant = property.contacts.find((c) => c.role === "TENANT")?.contact;
  const otherContacts = property.contacts.filter(
    (c) => c.role !== "PROPERTY_MANAGER" && c.role !== "TENANT",
  );
  const ownerNames = property.owners.map((owner) => owner.name).filter(Boolean);
  const ownershipEinMasked = maskOwnershipEin(property.ownershipEntity?.taxIdEnc);
  const canEdit = hasPermission(session.user.permissions, PERMISSIONS.PROPERTIES_WRITE);
  const canEditFinancials = hasPermission(session.user.permissions, PERMISSIONS.FINANCIALS_WRITE);
  const worksheet =
    tab === "financials"
      ? await buildPropertyYearWorksheet({
          organizationId: session.user.organizationId,
          propertyId: property.id,
          year: ledgerYear,
        })
      : null;
  const ledgerEntries =
    tab === "financials"
      ? await listLedgerEntries({
          organizationId: session.user.organizationId,
          propertyId: property.id,
          start: new Date(Date.UTC(ledgerYear, 0, 1)),
          end: new Date(Date.UTC(ledgerYear, 11, 31)),
        })
      : [];
  const canMaintain = hasPermission(session.user.permissions, PERMISSIONS.MAINTENANCE_WRITE);
  const canDocs = hasPermission(session.user.permissions, PERMISSIONS.DOCUMENTS_WRITE);
  const canNotes = hasPermission(session.user.permissions, PERMISSIONS.NOTES_WRITE);
  const canReminders = hasPermission(session.user.permissions, PERMISSIONS.REMINDERS_WRITE);
  const canDelete = hasPermission(session.user.permissions, PERMISSIONS.PROPERTIES_DELETE);

  return (
    <div className="min-w-0 space-y-6 animate-fade-up">
      <BackLink href="/properties" label="Back to Properties" />

      {query.created ? (
        <Alert tone="success" title="Property saved">
          You can add more details any time using the sections below.
        </Alert>
      ) : null}
      {query.saved ? (
        <Alert tone="success" title="Changes saved">
          Your updates are ready.
        </Alert>
      ) : null}

      <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-4xl font-semibold md:text-5xl">{property.nickname}</h1>
            {property.isSampleData ? <Badge tone="info">Sample data</Badge> : null}
          </div>
          <p className="mt-2 text-xl">
            {property.streetAddress}, {property.city}, {property.state} {property.zipCode}
          </p>
          <p className="mt-2 text-lg text-[var(--muted-foreground)]">
            {propertyTypeLabel(property.propertyType)} · Owned by{" "}
            {property.ownershipEntity?.name || "Not set"}
            {ownershipEinMasked ? ` · EIN ${ownershipEinMasked}` : ""}
            {ownerNames.length ? ` · ${ownerNames.join(", ")}` : ""}
          </p>
          <p className="mt-3 text-lg">
            Est. value {formatCurrency(valuation?.estimatedValue?.toString())}
            {valuation?.isEstimated ? "*" : ""} · Monthly rent{" "}
            {formatCurrency(property.monthlyRent?.toString())} · Assessed{" "}
            {formatCurrency(tax?.assessedValue?.toString())} · Taxes{" "}
            {formatCurrency(tax?.annualTax?.toString())}/yr
          </p>
          <p className="mt-1 text-lg">
            Lease:{" "}
            {property.leaseLengthMonths
              ? `${property.leaseLengthMonths} months`
              : "Length not set"}{" "}
            · Expires {formatDate(property.leaseExpiresAt)} · Tenant:{" "}
            {tenant?.name || "Not set"} · Manager: {manager?.name || "Not assigned"} · Last updated{" "}
            {formatDate(property.updatedAt)}
          </p>
          {property.reminders[0] ? (
            <p className="mt-3">
              <Badge tone={property.reminders[0].status === "OVERDUE" ? "danger" : "warning"}>
                Upcoming: {property.reminders[0].title}
              </Badge>
            </p>
          ) : null}
          {valuation?.isEstimated ? (
            <p className="mt-2 text-base text-[var(--muted-foreground)]">
              * Estimated value — not a guaranteed appraisal.
            </p>
          ) : null}
        </div>

        <div className="mt-6 flex flex-wrap gap-3">
          {canEdit ? (
            <Button asChild variant="secondary">
              <Link href={`/properties/${property.id}/edit`}>Edit Property</Link>
            </Button>
          ) : null}
          <Button asChild variant="secondary">
            <Link href={`/properties/${property.id}/home-systems`}>Home Systems</Link>
          </Button>
          {canMaintain ? (
            <Button asChild>
              <Link href={`/properties/${property.id}/maintenance/new`}>Add Maintenance Record</Link>
            </Button>
          ) : null}
          {canDocs ? (
            <Button asChild variant="secondary">
              <Link href={`/documents/upload?propertyId=${property.id}`}>Upload Document</Link>
            </Button>
          ) : null}
          {canReminders ? (
            <Button asChild variant="secondary">
              <Link href={`/reminders/new?propertyId=${property.id}`}>Add Reminder</Link>
            </Button>
          ) : null}
          <Button asChild>
            <Link href={`/properties/${property.id}/contact-manager`}>Contact Property Manager</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href={`/properties/${property.id}?tab=emails`}>View Emails</Link>
          </Button>
          {canNotes ? (
            <Button asChild variant="outline">
              <Link href={`/properties/${property.id}?tab=notes`}>Add Note</Link>
            </Button>
          ) : null}
        </div>
        {canDelete ? (
          <div className="mt-3">
            <ArchivePropertyButton propertyId={property.id} nickname={property.nickname} />
          </div>
        ) : null}
      </section>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Property sections">
        {TABS.map((item) => {
          const active = tab === item;
          return (
            <Link
              key={item}
              href={`/properties/${property.id}?tab=${item}`}
              className={`min-h-12 rounded-xl px-4 py-3 text-lg font-semibold capitalize transition-colors duration-150 ${
                active
                  ? "bg-[var(--primary)] text-white"
                  : "bg-[var(--muted)] text-[var(--foreground)] hover:bg-[var(--primary)] hover:text-white"
              }`}
              aria-current={active ? "page" : undefined}
            >
              {item === "notes" ? "Notes and History" : item}
            </Link>
          );
        })}
      </div>

      {tab === "overview" ? (
        <section className="grid gap-4 md:grid-cols-2">
          <InfoPanel title="Summary">
            <ul className="space-y-2 text-lg">
              <li>Purchase price: {formatCurrency(property.purchasePrice?.toString())}</li>
              <li>Date acquired: {formatDate(property.dateAcquired)}</li>
              <li>Current monthly rent: {formatCurrency(property.monthlyRent?.toString())}</li>
              <li>
                Lease length:{" "}
                {property.leaseLengthMonths
                  ? `${property.leaseLengthMonths} months`
                  : "Not set"}
              </li>
              <li>Lease expiration: {formatDate(property.leaseExpiresAt)}</li>
              <li>
                Ownership entity: {property.ownershipEntity?.name || "Not set"}
                {property.ownershipEntity?.entityType
                  ? ` (${property.ownershipEntity.entityType})`
                  : ""}
              </li>
              <li>EIN: {ownershipEinMasked || "Not set"}</li>
              <li>
                Owner(s):{" "}
                {ownerNames.length
                  ? property.owners
                      .map((owner) =>
                        owner.ownershipPercent
                          ? `${owner.name} (${owner.ownershipPercent.toString()}%)`
                          : owner.name,
                      )
                      .join(", ")
                  : "Not set"}
              </li>
              <li>
                Beds / baths: {property.bedrooms ?? "Not set"} /{" "}
                {property.bathrooms?.toString() ?? "Not set"}
              </li>
              <li>
                Living area:{" "}
                {property.squareFootage
                  ? `${property.squareFootage.toLocaleString()} sq ft`
                  : "Not set"}
              </li>
              <li>
                Lot size:{" "}
                {property.lotSizeSqFt
                  ? `${property.lotSizeSqFt.toLocaleString()} sq ft`
                  : "Not set"}
              </li>
              <li>Year built: {property.yearBuilt ?? "Not set"}</li>
              <li>
                Insurance status:{" "}
                {property.insurancePolicies[0]?.status.replaceAll("_", " ") ||
                  "Missing information"}
              </li>
              <li>Mortgage status: {property.mortgages[0]?.status || "Not set"}</li>
            </ul>
          </InfoPanel>
          <InfoPanel title="Upcoming deadlines">
            {property.reminders.length === 0 ? (
              <p className="text-lg">No upcoming deadlines.</p>
            ) : (
              <ul className="space-y-2 text-lg">
                {property.reminders.map((r) => (
                  <li key={r.id}>
                    {r.title} · {formatDate(r.dueDate)}
                  </li>
                ))}
              </ul>
            )}
          </InfoPanel>
          <InfoPanel title="Recent maintenance">
            {property.maintenanceRecords.slice(0, 3).map((m) => (
              <p key={m.id} className="text-lg">
                {m.description} · {formatDate(m.completedAt)}
              </p>
            ))}
          </InfoPanel>
          <InfoPanel title="Recent documents">
            {property.documents.slice(0, 3).map((d) => (
              <p key={d.id} className="text-lg">
                {d.name}
              </p>
            ))}
          </InfoPanel>
        </section>
      ) : null}

      {tab === "financials" && worksheet ? (
        <section className="space-y-6">
          <details className="rounded-2xl border border-[var(--border)] bg-white p-5">
            <summary className="cursor-pointer text-xl font-semibold">
              Property profile figures (synced to this P&amp;L)
            </summary>
            <div className="mt-4 grid gap-4 md:grid-cols-3">
              <div>
                <p className="font-semibold">Rent / lease</p>
                <p className="text-lg">Rent: {formatCurrency(property.monthlyRent?.toString())}/mo</p>
                <p className="text-lg">Lease ends: {formatDate(property.leaseExpiresAt)}</p>
              </div>
              <div>
                <p className="font-semibold">Valuation</p>
                <p className="text-lg">{formatCurrency(valuation?.estimatedValue?.toString())}</p>
                {canEdit ? <ValuationOverrideForm propertyId={property.id} /> : null}
              </div>
              <div>
                <p className="font-semibold">Taxes (profile)</p>
                <p className="text-lg">Annual: {formatCurrency(tax?.annualTax?.toString())}</p>
              </div>
            </div>
          </details>

          <PropertyFinancialsPanel
            propertyId={property.id}
            propertyLabel={property.nickname}
            year={worksheet.year}
            canEdit={canEditFinancials}
            totals={{
              income: worksheet.totals.income.toString(),
              operatingExpenses: worksheet.totals.operatingExpenses.toString(),
              noi: worksheet.totals.noi.toString(),
              otherPnlExpenses: worksheet.totals.otherPnlExpenses.toString(),
              netPnl: worksheet.totals.netPnl.toString(),
              cashFlow: worksheet.totals.cashFlow.toString(),
            }}
            rows={worksheet.rows.map((row) => ({
              category: {
                id: row.category.id,
                name: row.category.name,
                kind: row.category.kind,
                propertyId: row.category.propertyId,
                sortOrder: row.category.sortOrder,
              },
              annualCents: row.annualCents.toString(),
              cells: Object.fromEntries(
                Object.entries(row.cells).map(([month, cell]) => [
                  Number(month),
                  {
                    categoryId: cell.categoryId,
                    transactionCents: cell.transactionCents.toString(),
                    adjustmentCents: cell.adjustmentCents.toString(),
                    totalCents: cell.totalCents.toString(),
                    hasTransactions: cell.hasTransactions,
                    hasAdjustment: cell.hasAdjustment,
                  },
                ]),
              ),
            }))}
            entries={ledgerEntries.map((entry) => ({
              id: entry.id,
              entryDate: entry.entryDate.toISOString(),
              payee: entry.payee,
              description: entry.description,
              voidedAt: entry.voidedAt?.toISOString() ?? null,
              splits: entry.splits.map((split) => ({
                amountCents: split.amountCents.toString(),
                category: { name: split.category.name, kind: split.category.kind },
              })),
            }))}
          />
        </section>
      ) : null}

      {tab === "maintenance" ? (
        <section className="space-y-4">
          {canMaintain ? (
            <Button asChild>
              <Link href={`/properties/${property.id}/maintenance/new`}>Add Maintenance Record</Link>
            </Button>
          ) : null}
          <div className="space-y-3">
            {property.maintenanceRecords.map((record) => (
              <article key={record.id} className="rounded-2xl border border-[var(--border)] bg-white p-5">
                <p className="text-xl font-semibold">{record.description}</p>
                <p className="mt-1 text-lg text-[var(--muted-foreground)]">
                  {record.category.replaceAll("_", " ")} · {record.workType.toLowerCase()} ·{" "}
                  {formatDate(record.completedAt)}
                </p>
                <p className="mt-1 text-lg">
                  Cost: {formatCurrency(record.cost?.toString())} · Contractor:{" "}
                  {record.contractor?.name || "Not set"}
                </p>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {tab === "insurance" ? (
        <section className="space-y-4">
          {property.insurancePolicies.length === 0 ? (
            <Alert tone="warning" title="Missing insurance information">
              Add a policy and annual premium so Financials and renewal reminders stay accurate.
            </Alert>
          ) : (
            property.insurancePolicies.map((policy) => (
              <article key={policy.id} className="space-y-4 rounded-2xl border border-[var(--border)] bg-white p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-2xl font-semibold">{policy.carrier || "Insurance policy"}</h2>
                  <Badge
                    tone={
                      policy.status === "ACTIVE"
                        ? "success"
                        : policy.status === "EXPIRED"
                          ? "danger"
                          : "warning"
                    }
                  >
                    {policy.status.replaceAll("_", " ")}
                  </Badge>
                </div>
                <p className="text-lg">Policy #{policy.policyNumber || "Not set"}</p>
                <p className="text-lg">
                  Coverage {formatCurrency(policy.coverageAmount?.toString())} · Annual premium{" "}
                  {formatCurrency(policy.premium?.toString())}
                </p>
                <p className="text-lg">
                  Effective {formatDate(policy.effectiveDate)} · Renews{" "}
                  {formatDate(policy.renewalDate)}
                </p>
                <p className="text-lg">Agent: {policy.agentContact?.name || "Not set"}</p>
                {canEdit ? (
                  <InsurancePolicyForm
                    propertyId={property.id}
                    policy={{
                      id: policy.id,
                      carrier: policy.carrier || "",
                      policyNumber: policy.policyNumber || "",
                      premium: policy.premium?.toString() || "",
                      coverageAmount: policy.coverageAmount?.toString() || "",
                      effectiveDate: policy.effectiveDate
                        ? policy.effectiveDate.toISOString().slice(0, 10)
                        : "",
                      renewalDate: policy.renewalDate
                        ? policy.renewalDate.toISOString().slice(0, 10)
                        : "",
                    }}
                  />
                ) : null}
              </article>
            ))
          )}
          {canEdit && property.insurancePolicies.length === 0 ? (
            <InsurancePolicyForm propertyId={property.id} />
          ) : null}
          {canEdit && property.insurancePolicies.length > 0 ? (
            <details className="rounded-2xl border border-[var(--border)] bg-white p-5">
              <summary className="cursor-pointer text-xl font-semibold">Add another policy</summary>
              <div className="mt-4">
                <InsurancePolicyForm propertyId={property.id} />
              </div>
            </details>
          ) : null}
        </section>
      ) : null}

      {tab === "documents" ? (
        <section className="space-y-3">
          {property.documents.map((doc) => (
            <div
              key={doc.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-white p-4"
            >
              <div>
                <p className="text-xl font-semibold">{doc.name}</p>
                <p className="text-base text-[var(--muted-foreground)]">
                  {doc.category.replaceAll("_", " ")} · Uploaded {formatDate(doc.createdAt)}
                </p>
              </div>
              <Button asChild variant="secondary" size="small">
                <Link href={`/documents`}>Open in Documents</Link>
              </Button>
            </div>
          ))}
        </section>
      ) : null}

      {tab === "emails" ? (
        <section className="space-y-3">
          <Alert tone="info" title="Email integration">
            Connect Gmail or Microsoft in Settings → Integrations, then sync. Matched threads for
            this property appear here. Pacht Investments does not send email.
          </Alert>
          {property.emailThreads.length === 0 ? (
            <p className="text-lg text-[var(--muted-foreground)]">
              No emails matched to this property yet.{" "}
              {hasPermission(session.user.permissions, PERMISSIONS.INTEGRATIONS_MANAGE) ? (
                <Link href="/settings/integrations" className="font-semibold underline">
                  Open Integrations
                </Link>
              ) : (
                "Ask an admin to connect a mailbox."
              )}
            </p>
          ) : null}
          {property.emailThreads.map((thread) => (
            <article key={thread.id} className="rounded-2xl border border-[var(--border)] bg-white p-4">
              <p className="text-xl font-semibold">{thread.subject}</p>
              <p className="text-lg text-[var(--muted-foreground)]">
                {thread.sender} · {formatDate(thread.receivedAt)} ·{" "}
                {thread.category.replaceAll("_", " ")}
                {thread.hasAttachment ? " · attachment" : ""}
                {thread.matchMethod ? ` · matched by ${thread.matchMethod.replaceAll("_", " ")}` : ""}
              </p>
              {thread.snippet ? <p className="mt-2 text-lg">{thread.snippet}</p> : null}
              {thread.providerUrl ? (
                <a
                  href={thread.providerUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-block text-lg font-semibold text-[var(--primary)] underline"
                >
                  Open in mailbox
                </a>
              ) : null}
            </article>
          ))}
        </section>
      ) : null}

      {tab === "contacts" ? (
        <section className="space-y-4">
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
            <div>
              <h2 className="text-2xl font-semibold">Tenant</h2>
              <p className="mt-1 text-base text-[var(--muted-foreground)]">
                Current renter for this property. Edit from Edit Property.
              </p>
            </div>
            {tenant ? (
              <article className="mt-4 rounded-xl border border-[var(--border)] bg-white p-4">
                <p className="text-xl font-semibold">{tenant.name}</p>
                <p className="text-lg">
                  {tenant.phone || "No phone"} · {tenant.email || "No email"}
                </p>
                {tenant.notes ? (
                  <p className="mt-2 text-base text-[var(--muted-foreground)]">{tenant.notes}</p>
                ) : null}
              </article>
            ) : (
              <p className="mt-4 text-lg text-[var(--muted-foreground)]">No tenant on file yet.</p>
            )}
            {canEdit ? (
              <div className="mt-4">
                <Button asChild variant="secondary" size="small">
                  <Link href={`/properties/${property.id}/edit`}>Edit tenant on property</Link>
                </Button>
              </div>
            ) : null}
          </div>

          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-2xl font-semibold">Property manager</h2>
                <p className="mt-1 text-base text-[var(--muted-foreground)]">
                  Add or update the manager used for Contact Property Manager.
                </p>
              </div>
              {manager ? (
                <Button asChild variant="outline" size="small">
                  <Link href={`/properties/${property.id}/contact-manager`}>Contact manager</Link>
                </Button>
              ) : null}
            </div>

            {manager ? (
              <article className="mt-4 rounded-xl border border-[var(--border)] bg-white p-4">
                <p className="text-xl font-semibold">{manager.name}</p>
                <p className="text-lg">{manager.company || "No company listed"}</p>
                <p className="text-lg">
                  {manager.phone || "No phone"} · {manager.email || "No email"}
                </p>
                {manager.notes ? (
                  <p className="mt-2 text-base text-[var(--muted-foreground)]">{manager.notes}</p>
                ) : null}
              </article>
            ) : (
              <p className="mt-4 text-lg text-[var(--muted-foreground)]">
                No property manager on file yet.
              </p>
            )}

            {canEdit ? (
              <div className="mt-4">
                <PropertyManagerForm
                  propertyId={property.id}
                  initial={
                    manager
                      ? {
                          name: manager.name,
                          company: manager.company || "",
                          phone: manager.phone || "",
                          email: manager.email || "",
                          notes: manager.notes || "",
                        }
                      : null
                  }
                />
              </div>
            ) : (
              <p className="mt-4 text-base text-[var(--muted-foreground)]">
                Ask a family administrator to add or edit the property manager.
              </p>
            )}
          </div>

          {property.owners.length ? (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--muted)] p-4">
              <h2 className="text-2xl font-semibold">Owners</h2>
              <ul className="mt-3 space-y-3">
                {property.owners.map((owner) => (
                  <li key={owner.id} className="rounded-xl bg-white p-4 text-lg">
                    <p className="font-semibold">{owner.name}</p>
                    <p>
                      {owner.email || "No email"} · {owner.phone || "No phone"}
                      {owner.ownershipPercent
                        ? ` · ${owner.ownershipPercent.toString()}% ownership`
                        : ""}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {otherContacts.length ? (
            <div className="space-y-3">
              <h2 className="text-2xl font-semibold">Other contacts</h2>
              {otherContacts.map((item) => (
                <article
                  key={item.id}
                  className="rounded-2xl border border-[var(--border)] bg-white p-4"
                >
                  <p className="text-xl font-semibold">{item.contact.name}</p>
                  <p className="text-lg">
                    {item.role.replaceAll("_", " ")}
                    {item.isEmergency ? " · Emergency contact" : ""}
                  </p>
                  <p className="text-lg">{item.contact.company}</p>
                  <p className="text-lg">
                    {item.contact.phone || "No phone"} · {item.contact.email || "No email"}
                  </p>
                </article>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {tab === "notes" ? (
        <section className="space-y-4">
          {canNotes ? <PropertyNotesForm propertyId={property.id} /> : null}
          {property.notes.map((note) => (
            <article key={note.id} className="rounded-2xl border border-[var(--border)] bg-white p-4">
              <p className="text-base text-[var(--muted-foreground)]">
                {note.author.name} · {formatDate(note.createdAt)}
                {note.category ? ` · ${note.category}` : ""}
              </p>
              <p className="mt-2 text-lg whitespace-pre-wrap">{note.body}</p>
            </article>
          ))}
        </section>
      ) : null}
    </div>
  );
}

function InfoPanel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <h2 className="text-2xl font-semibold">{title}</h2>
      <div className="mt-3">{children}</div>
    </div>
  );
}
