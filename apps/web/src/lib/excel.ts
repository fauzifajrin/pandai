// Excel read and write, loaded only when used so the main bundle stays small.
import type { Cell } from '@fabrikasi/core/cashbook'

/** Rows of the first sheet of an .xlsx file. */
export async function readFirstSheet(file: File): Promise<Cell[][]> {
  const { readSheet } = await import('read-excel-file/browser')
  return (await readSheet(file)) as Cell[][]
}

export type XlsxCell = string | number | Date | null
export type XlsxColumn = { header: string; width?: number; format?: string }

/** Downloads rows as an .xlsx file with a bold header row. */
export async function downloadXlsx(fileName: string, columns: XlsxColumn[], rows: XlsxCell[][]) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  const header = columns.map((c) => ({ value: c.header, fontWeight: 'bold' as const }))
  const body = rows.map((row) =>
    row.map((value, i) => {
      if (value === null) return null
      const format = columns[i]?.format
      if (value instanceof Date) return { value, type: Date, format: format ?? 'dd/mm/yyyy' }
      if (typeof value === 'number') return { value, type: Number, format: format ?? '#,##0' }
      return { value, type: String }
    }),
  )
  await writeXlsxFile([header, ...body], {
    columns: columns.map((c) => ({ width: c.width ?? 16 })),
    stickyRowsCount: 1,
  }).toFile(fileName)
}

/** Downloads several sheets in one .xlsx file; every cell is written as text. */
export async function downloadWorkbook(
  fileName: string,
  sheets: { name: string; columns: string[]; rows: (string | null)[][] }[],
) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  await writeXlsxFile(
    sheets.map((sheet) => ({
      sheet: sheet.name,
      data: [
        sheet.columns.map((c) => ({ value: c, fontWeight: 'bold' as const })),
        ...sheet.rows.map((row) =>
          row.map((value) => (value === null ? null : { value, type: String })),
        ),
      ],
      columns: sheet.columns.map(() => ({ width: 18 })),
      stickyRowsCount: 1,
    })),
  ).toFile(fileName)
}

/** Downloads several sheets in one .xlsx file, keeping numbers and dates typed. */
export async function downloadSheets(
  fileName: string,
  sheets: { name: string; columns: XlsxColumn[]; rows: XlsxCell[][] }[],
) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  await writeXlsxFile(
    sheets.map((sheet) => ({
      sheet: sheet.name,
      data: [
        sheet.columns.map((c) => ({ value: c.header, fontWeight: 'bold' as const })),
        ...sheet.rows.map((row) =>
          row.map((value, i) => {
            if (value === null) return null
            const format = sheet.columns[i]?.format
            if (value instanceof Date) return { value, type: Date, format: format ?? 'dd/mm/yyyy' }
            if (typeof value === 'number') return { value, type: Number, format: format ?? '#,##0' }
            return { value, type: String }
          }),
        ),
      ],
      columns: sheet.columns.map((c) => ({ width: c.width ?? 16 })),
      stickyRowsCount: 1,
    })),
  ).toFile(fileName)
}

/** Downloads rows as a UTF-8 CSV (with BOM, so Excel reads it right). */
export function downloadCsv(fileName: string, header: string[], rows: (string | number)[][]) {
  const cell = (v: string | number) => {
    const text = String(v)
    return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
  }
  const body = [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n')
  const url = URL.createObjectURL(
    new Blob([`\uFEFF${body}\r\n`], { type: 'text/csv;charset=utf-8' }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
