import type { ReactNode, TableHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type ScrollableDataTableProps = {
  children: ReactNode;
  /** Extra classes on the outer frame (border / rounding live here). */
  className?: string;
  /** Classes on the `<table>` (e.g. explicit min-width for year worksheets). */
  tableClassName?: string;
  /** Freeze the first column while scrolling horizontally. */
  stickyFirstColumn?: boolean;
  /** Cap height so the horizontal scrollbar stays on-screen for tall sheets. */
  maxHeightClassName?: string;
} & Omit<TableHTMLAttributes<HTMLTableElement>, "className" | "children">;

/**
 * Shared frame for wide spreadsheet-style tables.
 * Constrains width to the content column, scrolls horizontally when needed,
 * and optionally freezes the first column.
 */
export function ScrollableDataTable({
  children,
  className,
  tableClassName,
  stickyFirstColumn = true,
  maxHeightClassName = "max-h-[min(70vh,42rem)]",
  ...tableProps
}: ScrollableDataTableProps) {
  return (
    <div className={cn("financial-table-frame w-full min-w-0 max-w-full", className)}>
      <div
        className={cn(
          "financial-table-viewport w-full min-w-0 max-w-full overflow-auto overscroll-x-contain rounded-2xl border border-[var(--border)] bg-white",
          maxHeightClassName,
        )}
        tabIndex={0}
        role="region"
        aria-label="Scrollable data table"
      >
        <table
          {...tableProps}
          className={cn(
            "w-max min-w-full border-collapse text-left text-base",
            stickyFirstColumn && "financial-table--sticky-first",
            tableClassName,
          )}
        >
          {children}
        </table>
      </div>
      <p className="mt-2 text-sm text-[var(--muted-foreground)] md:hidden">
        Swipe sideways to see every column.
      </p>
    </div>
  );
}
