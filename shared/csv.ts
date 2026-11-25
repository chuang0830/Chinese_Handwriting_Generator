/** UTF-8 BOM for Excel; quote cells and neutralize spreadsheet formulas. */
export function csvDocument(rows: readonly (readonly unknown[])[]): string {
  return (
    "\uFEFF" +
    rows
      .map((row) =>
        row
          .map((value) => {
            let cell = String(value ?? "");
            if (/^[\s]*[=+\-@]/u.test(cell) || /^[\t\r\n]/u.test(cell))
              cell = "'" + cell;
            return '"' + cell.replace(/"/g, '""') + '"';
          })
          .join(","),
      )
      .join("\r\n") +
    "\r\n"
  );
}
