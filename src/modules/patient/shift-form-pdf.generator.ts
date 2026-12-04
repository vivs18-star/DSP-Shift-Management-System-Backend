import PDFDocument from 'pdfkit';

import {
  CarePlanLabelItem,
  CarePlanFrequencyKind,
} from './entities/patient.entity';
import { describeCarePlanTiming } from './care-plan-timing.util';

export type ShiftFormPdfClientInfo = {
  fullName: string;
  address: string | null;
  phone: string | null;
  primaryContactName: string | null;
  primaryContactPhone: string | null;
};

const CATEGORY_LABELS: Record<string, string> = {
  CHECKLIST: 'Checklist',
  SUPPORT_NEEDS_ADL_IADL: 'Support Needs (ADL/IADL)',
  IDENTIFIED_RISKS: 'Identified Risks',
  DESIRED_OUTCOMES_GOALS: 'Desired Outcomes/Goals',
  GOALS: 'Goals',
  SUPPORT_NEEDS: 'Support Needs',
  OTHER: 'Other',
};

function humanizeCategoryKey(key: string): string {
  return (
    CATEGORY_LABELS[key] ??
    key
      .toLowerCase()
      .split('_')
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ')
  );
}

function frequencyHint(label: CarePlanLabelItem): string {
  return describeCarePlanTiming({
    frequencyKind: label.frequencyKind ?? CarePlanFrequencyKind.ONCE_PER_SHIFT,
    intervalHours: label.intervalHours,
    timesPerDay: label.timesPerDay,
    intervalDays: label.intervalDays,
    dayOfWeek: label.dayOfWeek,
  });
}

function drawBlankLine(
  doc: PDFKit.PDFDocument,
  label: string,
  y: number,
  lineWidth = 320,
  hint?: string,
): number {
  doc.fontSize(10).fillColor('#333333').text(label, 50, y, { width: 500 });
  let lineY = y + 14;

  if (hint?.trim()) {
    doc
      .fontSize(9)
      .fillColor('#666666')
      .text(hint, 50, lineY, { width: 500 });
    lineY += 14;
  }

  doc
    .strokeColor('#999999')
    .moveTo(50, lineY)
    .lineTo(50 + lineWidth, lineY)
    .stroke();
  return lineY + 16;
}

const SHIFT_DATE_FORMAT_HINT = 'Use date format: MM/DD/YYYY';

const SHIFT_TIME_FORMAT_HINT =
  'Please add the time in the required format (e.g. 10:00, 13:00, 17:50)';

const LUNCH_BREAK_TIME_FORMAT_HINT =
  'Please add the time in the required format (e.g. 13:00 to 14:00)';

function drawMultilineBlankArea(
  doc: PDFKit.PDFDocument,
  label: string,
  y: number,
  lines: number,
  lineWidth = 500,
  hint?: string,
): number {
  doc.fontSize(10).fillColor('#333333').text(label, 50, y, { width: lineWidth });
  let currentY = y + 16;

  if (hint?.trim()) {
    doc
      .fontSize(9)
      .fillColor('#666666')
      .text(hint, 50, currentY, { width: lineWidth });
    currentY += 14;
  }

  currentY += 4;
  const lineHeight = 22;
  for (let i = 0; i < lines; i += 1) {
    doc
      .strokeColor('#999999')
      .moveTo(50, currentY)
      .lineTo(50 + lineWidth, currentY)
      .stroke();
    currentY += lineHeight;
  }
  return currentY + 8;
}

function drawSectionHeader(doc: PDFKit.PDFDocument, title: string, y: number): number {
  doc
    .fontSize(12)
    .fillColor('#0A5C78')
    .text(title.toUpperCase(), 50, y, { width: 500 });
  return y + 20;
}

function ensureSpace(
  doc: PDFKit.PDFDocument,
  needed: number,
  currentY: number,
): number {
  const pageBottom = doc.page.height - 50;
  if (currentY + needed > pageBottom) {
    doc.addPage();
    return 50;
  }
  return currentY;
}

function groupChecklistItems(
  labels: CarePlanLabelItem[],
): Map<string, CarePlanLabelItem[]> {
  const grouped = new Map<string, CarePlanLabelItem[]>();
  for (const label of labels.filter((l) => l.actionable)) {
    const category = label.category ?? 'CHECKLIST';
    const list = grouped.get(category) ?? [];
    list.push(label);
    grouped.set(category, list);
  }
  return grouped;
}

export function generateShiftFormPdf(params: {
  client: ShiftFormPdfClientInfo;
  carePlanLabels: CarePlanLabelItem[];
  /** Category keys with "One Summary for Entire Section" enabled. */
  oneSummaryCategories?: string[];
}): Promise<Buffer> {
  const { client, carePlanLabels } = params;
  const oneSummaryCategories = new Set(
    (params.oneSummaryCategories ?? []).map((k) => k.trim().toUpperCase()),
  );
  const groupedItems = groupChecklistItems(carePlanLabels);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50, size: 'LETTER' });
    const chunks: Buffer[] = [];

    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    let y = 50;

    doc
      .fontSize(18)
      .fillColor('#111111')
      .text('Shift Time Entry Form', 50, y, { align: 'center', width: 512 });
    y += 28;
    doc
      .fontSize(9)
      .fillColor('#666666')
      .text(
        'Complete this form for a shift visit. Fields mirror the Add Time Entry flow in the app.',
        50,
        y,
        { align: 'center', width: 512 },
      );
    y += 30;

    y = drawSectionHeader(doc, 'Client Information', y);
    doc.fontSize(10).fillColor('#333333');
    doc.text(`Client: ${client.fullName}`, 50, y);
    y += 16;
    if (client.address) {
      doc.text(`Client Address: ${client.address}`, 50, y);
      y += 16;
    }
    if (client.phone) {
      doc.text(`Phone: ${client.phone}`, 50, y);
      y += 16;
    }
    if (client.primaryContactName) {
      doc.text(
        `Primary Contact: ${client.primaryContactName}${client.primaryContactPhone ? ` (${client.primaryContactPhone})` : ''}`,
        50,
        y,
      );
      y += 16;
    }
    y += 8;

    y = ensureSpace(doc, 80, y);
    y = drawSectionHeader(doc, 'Shift Location', y);
    doc
      .fontSize(9)
      .fillColor('#666666')
      .text(
        'Enter the location/address where this shift took place.',
        50,
        y,
        { width: 500 },
      );
    y += 14;
    y = drawBlankLine(doc, 'Location / Address:', y, 400);
    y += 4;

    y = ensureSpace(doc, 160, y);
    y = drawSectionHeader(doc, 'Shift Timing', y);
    doc
      .fontSize(9)
      .fillColor('#666666')
      .text(
        'Enter when the shift started and ended. Add lunch and break details below if needed.',
        50,
        y,
        { width: 500 },
      );
    y += 16;

    y = drawBlankLine(
      doc,
      'Effective Date / Date of Form:',
      y,
      200,
      SHIFT_DATE_FORMAT_HINT,
    );
    y = drawBlankLine(doc, 'Start Time:', y, 200, SHIFT_TIME_FORMAT_HINT);
    y = drawBlankLine(doc, 'End Time:', y, 200, SHIFT_TIME_FORMAT_HINT);
    y = drawBlankLine(doc, 'Total Hours Worked:', y, 200);
    y += 4;

    y = ensureSpace(doc, 110, y);
    y = drawMultilineBlankArea(
      doc,
      'Lunch:',
      y,
      3,
      500,
      LUNCH_BREAK_TIME_FORMAT_HINT,
    );

    y = ensureSpace(doc, 110, y);
    y = drawMultilineBlankArea(
      doc,
      'Break:',
      y,
      3,
      500,
      LUNCH_BREAK_TIME_FORMAT_HINT,
    );
    y += 4;

    y = ensureSpace(doc, 60, y);
    y = drawSectionHeader(doc, 'Care Supports Checklist', y);
    doc
      .fontSize(9)
      .fillColor('#666666')
      .text(
        'Check off completed items and add notes as required. Items are based on this client\'s care plan configuration.',
        50,
        y,
        { width: 500 },
      );
    y += 20;

    if (groupedItems.size === 0) {
      doc.fontSize(10).fillColor('#333333').text('No actionable checklist items configured for this client.', 50, y);
      y += 20;
    } else {
      for (const [category, items] of groupedItems) {
        y = ensureSpace(doc, 40, y);
        doc
          .fontSize(11)
          .fillColor('#444444')
          .text(humanizeCategoryKey(category), 50, y, { width: 500 });
        y += 18;

        const sectionSummary = oneSummaryCategories.has(
          category.trim().toUpperCase(),
        );

        for (const item of items) {
          y = ensureSpace(doc, sectionSummary ? 40 : 70, y);
          doc
            .strokeColor('#333333')
            .rect(50, y, 10, 10)
            .stroke();
          doc
            .fontSize(10)
            .fillColor('#333333')
            .text(item.label, 68, y - 1, { width: 430 });
          y += 14;
          doc
            .fontSize(8)
            .fillColor('#888888')
            .text(`Frequency: ${frequencyHint(item)}`, 68, y);
          y += 12;
          if (sectionSummary) {
            y += 6;
            continue;
          }
          if (item.commentHelpText) {
            doc
              .fontSize(8)
              .fillColor('#888888')
              .text(`Note hint: ${item.commentHelpText}`, 68, y, { width: 430 });
            y += 12;
          }
          y = drawBlankLine(
            doc,
            item.commentRequired ? 'Notes (required):' : 'Notes:',
            y,
            380,
          );
          if (item.timeRequired) {
            const timeHint = item.timeHelpText
              ? `Time (${item.timeHelpText}):`
              : 'Time completed:';
            y = drawBlankLine(doc, timeHint, y, 200);
          }
          y += 6;
        }
        if (sectionSummary && items.length > 0) {
          y = ensureSpace(doc, 110, y);
          y = drawMultilineBlankArea(
            doc,
            'How did you support all the above items?',
            y,
            3,
            500,
          );
        }
        y += 8;
      }
    }

    y = ensureSpace(doc, 80, y);
    y = drawSectionHeader(doc, 'Shift Notes', y);
    doc
      .fontSize(9)
      .fillColor('#666666')
      .text('General notes about this shift.', 50, y);
    y += 16;
    for (let i = 0; i < 4; i++) {
      y = ensureSpace(doc, 20, y);
      doc
        .strokeColor('#cccccc')
        .moveTo(50, y)
        .lineTo(550, y)
        .stroke();
      y += 18;
    }
    y += 8;

    y = ensureSpace(doc, 100, y);
    y = drawSectionHeader(doc, 'Acknowledgment', y);
    doc
      .strokeColor('#333333')
      .rect(50, y, 10, 10)
      .stroke();
    doc
      .fontSize(9)
      .fillColor('#333333')
      .text(
        'I certify the information is accurate to the best of my knowledge. By completing this time card, I am acknowledging that I have taken all applicable breaks required by local and federal jurisdictions and am not owed any back pay.',
        68,
        y - 1,
        { width: 430 },
      );
    y += 44;
    y = drawBlankLine(doc, 'Printed Name:', y, 250);
    y = drawBlankLine(doc, 'Signature:', y, 350);
    y = drawBlankLine(doc, 'Date Signed:', y, 200);

    doc.end();
  });
}
