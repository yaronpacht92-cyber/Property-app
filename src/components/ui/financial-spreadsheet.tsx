import type { ReactNode, TableHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type FinancialSpreadsheetProps = {
  children: ReactNode;
  className?: string;
  tableClassName?: string;
  /** Optional <colgroup> for explicit fluid column shares. */
  colGroup?: ReactNode;
  caption?: string;
} & Omit<TableHTMLAttributes<HTMLTableElement>, "className" | "children">;

/**
 * Fit-width spreadsheet frame: uses the full content column on desktop,
 * shrinks cell typography/padding with available space, and only allows
 * horizontal overflow as a last resort on very narrow viewports.
 */
export function FinancialSpreadsheet({
  children,
  className,
  tableClassName,
  colGroup,
  caption,
  ...tableProps
}: FinancialSpreadsheetProps) {
  return (
    <div className={cn("financial-spreadsheet", className)}>
      <div className="financial-spreadsheet__viewport">
        <table {...tableProps} className={cn("financial-spreadsheet__table", tableClassName)}>
          {caption ? <caption className="sr-only">{caption}</caption> : null}
          {colGroup}
          {children}
        </table>
      </div>
    </div>
  );
}
