import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { format, parseISO } from 'date-fns';
import { enUS } from 'date-fns/locale/en-US';
import { unitForFile } from '@/lib/bigha';
import type { ComplianceReportData } from '@/lib/complianceReport';
import { canvasDrawer, latinOnly, needsPicture, placePicture, type DrawText, type TextPicture } from './anyScript';

export interface ReportFarm {
  name: string;
  village?: string | null;
  district?: string | null;
  state?: string | null;
  total_area?: number | null;
  area_unit?: string | null;
}

const GREEN: [number, number, number] = [22, 101, 52];
// The report is in English whatever the language of the app: it is for certifiers and inspectors.
const english = (date: Date, pattern: string) => format(date, pattern, { locale: enUS });
const fmtDate = (d: string | null) => (d ? english(parseISO(d), 'dd MMM yyyy') : '-');
const num = (n: number | string) => Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 });

const CELL_PADDING = 4;
const TABLE_FONT_SIZE = 8;

interface Column {
  title: string;
  /** In points. Fixed, so the height of a name drawn as a picture is known before the table is laid out. */
  width: number;
}

/** A table whose cells can hold any script. Returns where it ends. */
function table(doc: jsPDF, draw: DrawText, startY: number, margin: number, columns: Column[], body: (string | number | null | undefined)[][]): number {
  const pictures = new Map<string, TextPicture>();
  autoTable(doc, {
    startY,
    margin: { left: margin, right: margin },
    rowPageBreak: 'avoid',
    styles: { fontSize: TABLE_FONT_SIZE, cellPadding: CELL_PADDING },
    headStyles: { fillColor: GREEN, textColor: 255 },
    columnStyles: Object.fromEntries(columns.map((c, i) => [i, { cellWidth: c.width }])),
    head: [columns.map((c) => c.title)],
    body: body.map((row) => row.map((value) => String(value ?? ''))),
    didParseCell: ({ section, cell, row, column }) => {
      const text = String(cell.raw ?? '');
      if (section !== 'body' || !needsPicture(text)) return;
      const picture = draw(text, columns[column.index].width - 2 * CELL_PADDING, { size: TABLE_FONT_SIZE, color: '#505050' });
      if (!picture) {
        cell.text = latinOnly(text).split('\n');
        return;
      }
      pictures.set(`${row.index}:${column.index}`, picture);
      cell.text = [''];
      cell.styles.minCellHeight = picture.height + 2 * CELL_PADDING;
    },
    didDrawCell: ({ section, cell, row, column }) => {
      const picture = section === 'body' ? pictures.get(`${row.index}:${column.index}`) : undefined;
      if (picture) placePicture(doc, picture, cell.x + CELL_PADDING, cell.y + CELL_PADDING - 1);
    },
  });
  // jspdf-autotable records where the last table ended.
  return (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
}

/**
 * Render the input and water-use record as a PDF and return it as a Blob.
 * Loaded on demand so jsPDF is not part of the main bundle.
 */
export function renderComplianceReportPdf(farm: ReportFarm, report: ComplianceReportData, generatedAt = new Date(), draw: DrawText = canvasDrawer()): Blob {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 40;
  let y = margin;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(...GREEN);
  doc.text('Farm Input and Water Use Record', margin, y);
  y += 22;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(60);
  const location = [farm.village, farm.district, farm.state].filter(Boolean).join(', ');
  const lines: [label: string, value: string][] = [
    ['Farm: ', farm.name],
    ['Location: ', location],
    ['Area: ', farm.total_area ? `${num(farm.total_area)} ${unitForFile(farm.area_unit)}` : ''],
    ['Period covered: ', `${fmtDate(report.periodStart)} to ${fmtDate(report.periodEnd)}`],
    ['Generated: ', english(generatedAt, 'dd MMM yyyy, HH:mm')],
  ];
  for (const [label, value] of lines) {
    if (!value) continue;
    const labelWidth = doc.getTextWidth(label);
    const picture = needsPicture(value) ? draw(value, pageWidth - 2 * margin - labelWidth, { size: 10, color: '#3c3c3c' }) : null;
    if (picture) {
      doc.text(label.trimEnd(), margin, y);
      // Text is placed by its base line, a picture by its top.
      placePicture(doc, picture, margin + labelWidth, y - 10);
      y += Math.max(14, picture.height + 1);
    } else {
      doc.text(label + latinOnly(value), margin, y);
      y += 14;
    }
  }
  y += 6;

  const section = (title: string) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(30);
    doc.text(title, margin, y);
    y += 8;
  };
  const inputColumns = [{ title: 'Input type', width: 175 }, { title: 'Entries', width: 80 }, { title: 'Total', width: 130 }, { title: 'Unit', width: 130 }];
  const waterColumns = [{ title: 'Source', width: 175 }, ...inputColumns.slice(1)];

  section('Summary of inputs');
  y = table(doc, draw, y, margin, inputColumns, report.inputTotals.length
    ? report.inputTotals.map((t) => [t.key, t.entries, num(t.quantity), t.unit])
    : [['No inputs recorded', '', '', '']]) + 20;

  section('Summary of water use');
  y = table(doc, draw, y, margin, waterColumns, report.waterTotals.length
    ? report.waterTotals.map((t) => [t.key, t.entries, num(t.quantity), t.unit])
    : [['No water use recorded', '', '', '']]) + 20;

  section('Input log');
  y = table(doc, draw, y, margin, [
    { title: 'Date', width: 60 },
    { title: 'Field', width: 80 },
    { title: 'Type', width: 60 },
    { title: 'Product', width: 95 },
    { title: 'Quantity', width: 60 },
    { title: 'Method', width: 60 },
    { title: 'Notes', width: 100 },
  ], report.inputs.map((i) => [fmtDate(i.log_date), i.fieldName, i.type, i.product_name, `${num(i.quantity)} ${i.unit}`, i.method, i.notes])) + 20;

  section('Water use log');
  y = table(doc, draw, y, margin, [
    { title: 'Date', width: 90 },
    { title: 'Field', width: 175 },
    { title: 'Source', width: 125 },
    { title: 'Volume', width: 125 },
  ], report.water.map((w) => [fmtDate(w.usage_date), w.fieldName, w.source, `${num(w.volume)} ${w.unit}`])) + 20;

  // Declaration block, kept together on one page.
  if (y > doc.internal.pageSize.getHeight() - 110) {
    doc.addPage();
    y = margin;
  }
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(30);
  doc.text('I declare that the records above are complete and accurate.', margin, y);
  y += 40;
  doc.line(margin, y, margin + 200, y);
  doc.line(pageWidth - margin - 150, y, pageWidth - margin, y);
  y += 12;
  doc.setFontSize(8);
  doc.text('Signature of farm operator', margin, y);
  doc.text('Date', pageWidth - margin - 150, y);

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFontSize(8);
    doc.setTextColor(120);
    const bottom = doc.internal.pageSize.getHeight() - 20;
    doc.text(`Generated with FarmSync`, margin, bottom);
    doc.text(`Page ${p} of ${pages}`, pageWidth - margin, bottom, { align: 'right' });
  }

  return doc.output('blob');
}
