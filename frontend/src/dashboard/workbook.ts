import writeWorkbook, { type FileContent, type Sheet } from 'write-excel-file/universal-single-thread';
import type { Table } from './report';

export async function downloadWorkbook(tables: Table[], name: string) {
  const sheets: Sheet<FileContent>[] = tables.map((table) => ({
    sheet: table.title.slice(0, 31),
    orientation: 'landscape',
    showGridLines: false,
    columns: table.columns.map((label, i) => ({
      width: Math.min(
        46,
        Math.max(
          14,
          label.length + 3,
          ...table.rows.slice(0, 100).map((row) => String(row[i] ?? '').length + 2),
        ),
      ),
    })),
    data: [
      table.columns.map((value) => ({
        value,
        type: String,
        fontWeight: 'bold',
        color: '#FFFFFF',
        backgroundColor: '#20564D',
      })),
      ...table.rows.map((row) =>
        row.map((value) =>
          typeof value === 'number'
            ? { value, type: Number, format: '#,##0.##;[Red](#,##0.##);0' }
            : { value, type: String },
        ),
      ),
    ],
  }));
  const blob = await writeWorkbook(sheets).toBlob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name + '.xlsx';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
