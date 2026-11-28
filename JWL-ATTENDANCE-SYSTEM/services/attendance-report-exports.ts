import "server-only";

import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import type {
  AttendanceReportData,
  AttendanceReportRow,
} from "@/types/attendance-report";
import {
  getReportTypeLabel,
  type AttendanceReportFilters,
} from "@/types/attendance-report";

export type AttendanceReportExportFormat = "csv" | "xlsx" | "pdf";

export interface AttendanceReportExport {
  body: Uint8Array;
  contentType: string;
  extension: AttendanceReportExportFormat;
}

const columns = [
  { header: "Date", key: "date", width: 13 },
  { header: "Staff", key: "name", width: 28 },
  { header: "Staff ID", key: "employeeNumber", width: 16 },
  { header: "Centre", key: "centre", width: 22 },
  { header: "Department", key: "department", width: 22 },
  { header: "Arrival", key: "arrival", width: 11 },
  { header: "Breaks", key: "breaks", width: 24 },
  { header: "Returns", key: "returns", width: 24 },
  { header: "Checkout", key: "checkout", width: 11 },
  { header: "Worked (min)", key: "workedMinutes", width: 14 },
  { header: "Expected (min)", key: "expectedMinutes", width: 15 },
  { header: "Break (min)", key: "breakMinutes", width: 13 },
  { header: "Late (min)", key: "lateMinutes", width: 12 },
  { header: "Early (min)", key: "earlyMinutes", width: 12 },
  { header: "Overtime (min)", key: "overtimeMinutes", width: 15 },
  { header: "Status", key: "status", width: 20 },
] as const;

function formatTime(value: string | null, timeZone: string) {
  if (!value) return "";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function getRowValues(row: AttendanceReportRow) {
  return [
    row.work_date,
    row.full_name,
    row.employee_number,
    row.centre_name,
    row.department_name,
    formatTime(row.arrival_at, row.time_zone),
    row.break_times.join(", "),
    row.return_times.join(", "),
    formatTime(row.checkout_at, row.time_zone),
    row.worked_minutes,
    row.expected_minutes,
    row.break_minutes,
    row.late_minutes ?? "",
    row.early_departure_minutes ?? "",
    row.overtime_minutes ?? "",
    row.missing_checkout
      ? "Missing checkout"
      : row.attendance_status,
  ];
}

function protectSpreadsheetFormula(value: unknown): string {
  const text = String(value ?? "");
  return /^[\t\r ]*[=+\-@]/.test(text) ? `'${text}` : text;
}

function csvCell(value: unknown) {
  const safeValue = protectSpreadsheetFormula(value);
  return `"${safeValue.replaceAll('"', '""')}"`;
}

function createCsv(report: AttendanceReportData): Uint8Array {
  const lines = [
    columns.map(({ header }) => csvCell(header)).join(","),
    ...report.rows.map((row) => getRowValues(row).map(csvCell).join(",")),
  ];
  return new TextEncoder().encode(`\uFEFF${lines.join("\r\n")}`);
}

async function createXlsx(
  report: AttendanceReportData,
  filters: AttendanceReportFilters,
): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "JWL Attendance System";
  workbook.created = new Date();
  const sheet = workbook.addWorksheet("Attendance", {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  sheet.columns = columns.map(({ header, key, width }) => ({
    header,
    key,
    width,
  }));
  sheet.autoFilter = {
    from: "A1",
    to: `${String.fromCharCode(64 + columns.length)}1`,
  };
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF176B4D" },
  };
  sheet.addRows(
    report.rows.map((row) => {
      const values = getRowValues(row);
      return Object.fromEntries(
        columns.map(({ key }, index) => [
          key,
          protectSpreadsheetFormula(values[index]),
        ]),
      );
    }),
  );
  sheet.insertRow(1, [
    `${getReportTypeLabel(filters.reportType)} | ${filters.dateFrom} to ${filters.dateTo}`,
  ]);
  sheet.mergeCells(1, 1, 1, columns.length);
  sheet.getRow(1).font = { bold: true, size: 14, color: { argb: "FF14543E" } };
  sheet.getRow(2).font = { bold: true, color: { argb: "FFFFFFFF" } };
  sheet.getRow(2).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF176B4D" },
  };
  sheet.views = [{ state: "frozen", ySplit: 2 }];
  sheet.autoFilter = {
    from: "A2",
    to: `${String.fromCharCode(64 + columns.length)}2`,
  };

  const workbookBuffer = await workbook.xlsx.writeBuffer();
  return new Uint8Array(workbookBuffer);
}

function createPdf(
  report: AttendanceReportData,
  filters: AttendanceReportFilters,
): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const document = new PDFDocument({
      size: "A3",
      layout: "landscape",
      margins: { top: 36, right: 30, bottom: 36, left: 30 },
      autoFirstPage: true,
    });
    const chunks: Buffer[] = [];
    const pageBottom = () => document.page.height - document.page.margins.bottom;
    const widths = [60, 130, 65, 90, 90, 45, 75, 75, 50, 60, 65, 55, 50, 50, 65, 80];
    const totalWidth = widths.reduce((total, width) => total + width, 0);

    function drawTableHeader() {
      document
        .font("Helvetica-Bold")
        .fontSize(7)
        .fillColor("#14543e")
        .text(getReportTypeLabel(filters.reportType), 30, document.y, {
          lineBreak: false,
        });
      document
        .font("Helvetica")
        .fontSize(7)
        .text(`${filters.dateFrom} to ${filters.dateTo}`, 30 + totalWidth - 180, document.y, {
          width: 180,
          align: "right",
          lineBreak: false,
        });
      document.moveDown(1.5);
      const top = document.y;
      document.rect(30, top, totalWidth, 20).fill("#176b4d");
      let x = 30;
      document.font("Helvetica-Bold").fontSize(6).fillColor("#ffffff");
      columns.forEach(({ header }, index) => {
        document.text(header, x + 2, top + 6, {
          width: widths[index] - 4,
          lineBreak: false,
        });
        x += widths[index];
      });
      document.y = top + 24;
    }

    document.on("data", (chunk: Buffer | Uint8Array) => {
      chunks.push(Buffer.from(chunk));
    });
    document.on("error", reject);
    document.on("end", () => resolve(Buffer.concat(chunks)));
    drawTableHeader();

    for (const row of report.rows) {
      if (document.y + 18 > pageBottom()) {
        document.addPage();
        drawTableHeader();
      }

      const values = getRowValues(row).map((value) =>
        String(value ?? "").replaceAll(/\s+/g, " ").slice(0, 28),
      );
      const top = document.y;
      let x = 30;
      document.font("Helvetica").fontSize(6).fillColor("#1f2937");
      values.forEach((value, index) => {
        document.text(value, x + 2, top + 4, {
          width: widths[index] - 4,
          lineBreak: false,
        });
        x += widths[index];
      });
      document
        .moveTo(30, top + 17)
        .lineTo(30 + totalWidth, top + 17)
        .strokeColor("#d9e3dd")
        .lineWidth(0.35)
        .stroke();
      document.y = top + 19;
    }

    document.end();
  });
}

export async function createAttendanceReportExport(
  report: AttendanceReportData,
  filters: AttendanceReportFilters,
  format: AttendanceReportExportFormat,
): Promise<AttendanceReportExport> {
  switch (format) {
    case "csv":
      return {
        body: createCsv(report),
        contentType: "text/csv; charset=utf-8",
        extension: "csv",
      };
    case "xlsx":
      return {
        body: await createXlsx(report, filters),
        contentType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        extension: "xlsx",
      };
    case "pdf":
      return {
        body: await createPdf(report, filters),
        contentType: "application/pdf",
        extension: "pdf",
      };
  }
}
