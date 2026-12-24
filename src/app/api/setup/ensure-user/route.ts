import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/db";
import { createOrganizationWithRoles } from "@/lib/organization-bootstrap";
import { ROLE_KEYS } from "@/lib/permissions";
import { writeAuditLog } from "@/lib/audit";

/**
 * One-time bootstrap endpoint to create/update a family admin login.
 * Remove this route after Harvey’s account is confirmed.
 */
const ONE_TIME_SETUP_TOKEN = "27a26b88e9aa947fccc9fd0d78cfa07bfc34990a5a5861f6";

export async function POST(request: Request) {
  const token = request.headers.get("x-setup-token");
  if (!token || token !== ONE_TIME_SETUP_TOKEN) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: { email?: string; password?: string; name?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const email = String(body.email ?? "")
    .trim()
    .toLowerCase();
  const password = String(body.password ?? "");
  const name = String(body.name ?? "").trim() || "Harvey";

  if (!email.includes("@") || password.length < 8) {
    return NextResponse.json(
      { error: "email and password (min 8 chars) are required" },
      { status: 400 },
    );
  }

  const passwordHash = await bcrypt.hash(password, 12);

  let organization = await prisma.organization.findFirst({
    orderBy: { createdAt: "asc" },
  });
  let adminRole =
    organization &&
    (await prisma.role.findFirst({
      where: { organizationId: organization.id, key: ROLE_KEYS.ADMIN },
    }));

  if (!organization || !adminRole) {
    const created = await createOrganizationWithRoles({
      name: "Pacht Family Properties",
    });
    organization = created.organization;
    adminRole = created.adminRole;
  }

  const existing = await prisma.user.findUnique({ where: { email } });

  if (existing) {
    await prisma.user.update({
      where: { id: existing.id },
      data: {
        name,
        passwordHash,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });

    const membership = await prisma.membership.findFirst({
      where: { userId: existing.id, organizationId: organization.id },
    });
    if (!membership) {
      await prisma.membership.create({
        data: {
          userId: existing.id,
          organizationId: organization.id,
          roleId: adminRole.id,
          status: "ACTIVE",
        },
      });
    }

    await writeAuditLog({
      organizationId: organization.id,
      actorUserId: existing.id,
      action: "user.password_reset_bootstrap",
      entityType: "User",
      entityId: existing.id,
      summary: `Bootstrap updated login for ${email}`,
    });

    return NextResponse.json({
      ok: true,
      action: "updated",
      email,
      organizationId: organization.id,
    });
  }

  const user = await prisma.user.create({
    data: {
      email,
      name,
      passwordHash,
      memberships: {
        create: {
          organizationId: organization.id,
          roleId: adminRole.id,
          status: "ACTIVE",
        },
      },
    },
  });

  await writeAuditLog({
    organizationId: organization.id,
    actorUserId: user.id,
    action: "user.created_bootstrap",
    entityType: "User",
    entityId: user.id,
    summary: `Bootstrap created login for ${email}`,
  });

  return NextResponse.json({
    ok: true,
    action: "created",
    email,
    organizationId: organization.id,
  });
}
