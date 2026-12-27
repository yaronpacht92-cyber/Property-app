import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { buildPortfolioYearComparison } from "@/services/ledger";
import { centsToNumber } from "@/lib/accounting/money";

export async function GET(request: Request) {
  const session = await auth();
  if (!session?.user?.organizationId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const year = Number(searchParams.get("year")) || new Date().getFullYear();
  const entityId = searchParams.get("entityId");

  const properties = await prisma.property.findMany({
    where: {
      organizationId: session.user.organizationId,
      deletedAt: null,
      ...(entityId ? { ownershipEntityId: entityId } : {}),
    },
    select: {
      id: true,
      nickname: true,
      valuations: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { estimatedValue: true },
      },
    },
    orderBy: { nickname: "asc" },
  });

  const comparison = await buildPortfolioYearComparison({
    organizationId: session.user.organizationId,
    year,
    propertyIds: properties.map((p) => p.id),
  });

  const portfolioValue = properties.reduce((sum, property) => {
    const estimated = property.valuations[0]?.estimatedValue;
    if (estimated == null) return sum;
    const amount = Number(estimated.toString());
    return Number.isFinite(amount) ? sum + amount : sum;
  }, 0);

  const lines: string[] = [];
  lines.push(`Pacht Investments Portfolio P&L,${year}`);
  lines.push(`Portfolio value (estimated),${portfolioValue}`);
  lines.push("Property,Income,Operating Expenses,NOI,Other P&L,Net P&L,Cash Flow");

  for (const p of properties) {
    const sheet = comparison.worksheets.find((w) => w.propertyId === p.id)?.sheet;
    if (!sheet) continue;
    const t = sheet.totals;
    lines.push(
      [
        csv(p.nickname),
        centsToNumber(t.income),
        centsToNumber(t.operatingExpenses),
        centsToNumber(t.noi),
        centsToNumber(t.otherPnlExpenses),
        centsToNumber(t.netPnl),
        centsToNumber(t.cashFlow),
      ].join(","),
    );
  }

  const s = comparison.shared.totals;
  lines.push(
    [
      csv("Shared overhead"),
      centsToNumber(s.income),
      centsToNumber(s.operatingExpenses),
      centsToNumber(s.noi),
      centsToNumber(s.otherPnlExpenses),
      centsToNumber(s.netPnl),
      centsToNumber(s.cashFlow),
    ].join(","),
  );

  const portfolioIncome =
    comparison.worksheets.reduce((sum, w) => sum + w.sheet.totals.income, BigInt(0)) + s.income;
  const portfolioOpex =
    comparison.worksheets.reduce((sum, w) => sum + w.sheet.totals.operatingExpenses, BigInt(0)) +
    s.operatingExpenses;
  const portfolioNoi =
    comparison.worksheets.reduce((sum, w) => sum + w.sheet.totals.noi, BigInt(0)) + s.noi;
  const portfolioOther =
    comparison.worksheets.reduce((sum, w) => sum + w.sheet.totals.otherPnlExpenses, BigInt(0)) +
    s.otherPnlExpenses;
  const portfolioNet =
    comparison.worksheets.reduce((sum, w) => sum + w.sheet.totals.netPnl, BigInt(0)) + s.netPnl;
  const portfolioCash =
    comparison.worksheets.reduce((sum, w) => sum + w.sheet.totals.cashFlow, BigInt(0)) + s.cashFlow;

  lines.push(
    [
      csv("Portfolio total"),
      centsToNumber(portfolioIncome),
      centsToNumber(portfolioOpex),
      centsToNumber(portfolioNoi),
      centsToNumber(portfolioOther),
      centsToNumber(portfolioNet),
      centsToNumber(portfolioCash),
    ].join(","),
  );

  const body = lines.join("\n");
  return new NextResponse(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="portfolio-pnl-${year}.csv"`,
    },
  });
}

function csv(value: string) {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}
