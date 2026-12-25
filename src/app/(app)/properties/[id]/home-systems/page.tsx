import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireSession, assertPropertyAccess } from "@/lib/session";
import { hasPermission } from "@/lib/auth";
import { PERMISSIONS } from "@/lib/permissions";
import { BackLink } from "@/components/layout/back-link";
import { HomeSystemsPanel } from "@/components/properties/home-systems-panel";

export default async function PropertyHomeSystemsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireSession();
  const { id } = await params;

  const access = await assertPropertyAccess(
    id,
    session.user.organizationId,
    session.user.id,
    session.user.roleKey,
  );
  if (!access) notFound();

  const property = await prisma.property.findFirst({
    where: { id, organizationId: session.user.organizationId, deletedAt: null },
    select: { id: true, nickname: true },
  });
  if (!property) notFound();

  const canEdit = hasPermission(session.user.permissions, PERMISSIONS.PROPERTIES_WRITE);

  return (
    <div className="space-y-6 animate-fade-up">
      <BackLink href={`/properties/${property.id}`} label={`Back to ${property.nickname}`} />
      <div>
        <p className="text-lg text-[var(--muted-foreground)]">
          <Link href={`/properties/${property.id}`} className="underline-offset-2 hover:underline">
            {property.nickname}
          </Link>
        </p>
        <h1 className="text-4xl font-semibold md:text-5xl">Home Systems</h1>
      </div>
      <HomeSystemsPanel propertyId={property.id} canEdit={canEdit} />
    </div>
  );
}
