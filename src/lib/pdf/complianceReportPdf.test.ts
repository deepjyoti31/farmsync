import { describe, expect, it } from 'vitest';
import { buildComplianceReport } from '@/lib/complianceReport';
import { setDateLanguage } from '@/lib/dateLocale';
import type { TextPicture } from './anyScript';
import { renderComplianceReportPdf } from './complianceReportPdf';

describe('renderComplianceReportPdf', () => {
  it('produces a PDF containing the farm and log details', async () => {
    const report = buildComplianceReport(
      [
        { log_date: '2026-06-01', type: 'fertilizer', product_name: 'Vermicompost', quantity: 200, unit: 'kg', fieldName: 'North' },
        { log_date: '2026-06-03', type: 'pesticide', product_name: 'नीम तेल', quantity: 2, unit: 'litres' },
      ],
      [{ usage_date: '2026-06-02', volume: 12000, unit: 'litres', source: 'well', fieldName: 'North' }],
    );

    const blob = renderComplianceReportPdf(
      { name: 'River Farm', village: 'Rampur', district: 'Nashik', state: 'Maharashtra', total_area: 4.5, area_unit: 'acres' },
      report,
      new Date(2026, 10, 2, 10, 0),
    );
    const text = Buffer.from(await blob.arrayBuffer()).toString('latin1');

    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text).toContain('River Farm');
    expect(text).toContain('Vermicompost');
    expect(text).toContain('Rampur, Nashik, Maharashtra');
    expect(text).toContain('01 Jun 2026 to 03 Jun 2026');
    expect(text).toContain('Page 1 of');
  });
});

describe('renderComplianceReportPdf edge cases', () => {
  const pdfText = async (blob: Blob) => Buffer.from(await blob.arrayBuffer()).toString('latin1');

  it('renders an empty record for a farm without location or area', async () => {
    const text = await pdfText(renderComplianceReportPdf({ name: 'Bare Farm' }, buildComplianceReport([], []), new Date(2026, 10, 2)));
    expect(text).toContain('Bare Farm');
    expect(text).toContain('No inputs recorded');
    expect(text).toContain('No water use recorded');
    expect(text).toContain('Period covered: - to -');
    expect(text).not.toContain('Location:');
    expect(text).not.toContain('Area:');
  });

  it('spreads a long log over several pages and still ends with the declaration', async () => {
    const inputs = Array.from({ length: 40 }, (_, i) => ({
      log_date: `2026-06-${String((i % 28) + 1).padStart(2, '0')}`,
      type: 'fertilizer',
      product_name: `Product ${i}`,
      quantity: i + 1,
      unit: 'kg',
    }));
    const text = await pdfText(renderComplianceReportPdf({ name: 'Busy Farm', area_unit: null, total_area: 2 }, buildComplianceReport(inputs, [])));
    expect(text).toContain('Area: 2 ');
    expect(text).toMatch(/Page 1 of [2-9]/);
    expect(text).toContain('I declare that the records above are complete and accurate.');
  });
});

describe('names in other scripts', () => {
  // One red pixel stands in for what a browser would draw.
  const dataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC';
  const inputs = [{ log_date: '2026-06-03', type: 'pesticide', product_name: 'नीम तेल', quantity: 2, unit: 'litres', fieldName: 'North' }];
  const render = async (name: string, draw?: (text: string, maxWidth: number) => TextPicture | null) =>
    Buffer.from(await renderComplianceReportPdf({ name }, buildComplianceReport(inputs, []), new Date(2026, 10, 2), draw).arrayBuffer()).toString('latin1');

  it('are drawn as pictures, within their column', async () => {
    const drawn: [string, number][] = [];
    const text = await render('नदी फार्म', (value, maxWidth) => {
      drawn.push([value, maxWidth]);
      return { dataUrl, width: 40, height: 30 };
    });
    expect(drawn.map(([value]) => value)).toEqual(['नदी फार्म', 'नीम तेल']);
    expect(drawn[1][1]).toBe(87);
    expect(text).toContain('/Subtype /Image');
    // Latin text around them stays text.
    expect(text).toContain('North');
    expect(text).toContain('2 litres');
  });

  it('get question marks where nothing can be drawn', async () => {
    const text = await render('नदी Farm', () => null);
    expect(text).toContain('Farm: ??? Farm');
    expect(text).not.toContain('/Subtype /Image');
  });

  it('keeps the dates in English when the app is in another language', async () => {
    await setDateLanguage('hi');
    try {
      expect(await render('River Farm', () => null)).toContain('03 Jun 2026 to 03 Jun 2026');
    } finally {
      await setDateLanguage('en');
    }
  });
});
