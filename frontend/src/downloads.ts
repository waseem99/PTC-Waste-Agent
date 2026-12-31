import { strToU8, zipSync } from "fflate";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { date } from "./presentation";

type Cell = string | number | null;
export type Sheet = { name: string; rows: Cell[][] };
const printable = (v: Cell) => (v === null ? "Unavailable" : String(v));
const xml = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const office = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const rel = "http://schemas.openxmlformats.org/package/2006/relationships";
// Deliberately limited to small, fixed schemas. Inline strings never become formulas.
function workbook(sheets: Sheet[]) {
  const files: Record<string, Uint8Array> = {};
  const add = (file: string, s: string) =>
    (files[file] = strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + s));
  const x = "application/vnd.openxmlformats-officedocument.spreadsheetml.";
  add(
    "[Content_Types].xml",
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="' +
      x +
      'sheet.main+xml"/>' +
      sheets
        .map(
          (_, i) =>
            '<Override PartName="/xl/worksheets/sheet' +
            (i + 1) +
            '.xml" ContentType="' +
            x +
            'worksheet+xml"/>',
        )
        .join("") +
      "</Types>",
  );
  add(
    "_rels/.rels",
    '<Relationships xmlns="' +
      rel +
      '"><Relationship Id="rId1" Type="' +
      office +
      '/officeDocument" Target="xl/workbook.xml"/></Relationships>',
  );
  add(
    "xl/workbook.xml",
    '<workbook xmlns="' +
      ns +
      '" xmlns:r="' +
      office +
      '"><sheets>' +
      sheets
        .map(
          (s, i) => '<sheet name="' + xml(s.name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>',
        )
        .join("") +
      "</sheets></workbook>",
  );
  add(
    "xl/_rels/workbook.xml.rels",
    '<Relationships xmlns="' +
      rel +
      '">' +
      sheets
        .map(
          (_, i) =>
            '<Relationship Id="rId' +
            (i + 1) +
            '" Type="' +
            office +
            '/worksheet" Target="worksheets/sheet' +
            (i + 1) +
            '.xml"/>',
        )
        .join("") +
      "</Relationships>",
  );
  sheets.forEach(({ rows }, i) => {
    const cols = rows[0].map(
      (_, j) =>
        '<col min="' +
        (j + 1) +
        '" max="' +
        (j + 1) +
        '" width="' +
        Math.min(
          58,
          rows.reduce((n, row) => Math.max(n, printable(row[j]).length + 4), 16),
        ) +
        '" customWidth="1"/>',
    );
    const cells = rows
      .map(
        (r, n) =>
          '<row r="' +
          (n + 1) +
          '">' +
          r
            .map((v, j) => {
              const ref = String.fromCharCode(65 + j) + (n + 1);
              return typeof v === "number" && Number.isFinite(v)
                ? '<c r="' + ref + '"><v>' + v + "</v></c>"
                : '<c r="' +
                    ref +
                    '" t="inlineStr"><is><t xml:space="preserve">' +
                    xml(printable(v)) +
                    "</t></is></c>";
            })
            .join("") +
          "</row>",
      )
      .join("");
    add(
      "xl/worksheets/sheet" + (i + 1) + ".xml",
      '<worksheet xmlns="' +
        ns +
        '"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' +
        cols.join("") +
        "</cols><sheetData>" +
        cells +
        '</sheetData><autoFilter ref="A1:' +
        String.fromCharCode(64 + cols.length) +
        rows.length +
        '"/></worksheet>',
    );
  });
  return zipSync(files);
}
async function pdf(sheets: Sheet[], label: string, window: string) {
  const doc = await PDFDocument.create(),
    font = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold);
  doc.setTitle("Waste Agent | " + label);
  const ink = rgb(0.06, 0.18, 0.25),
    accent = rgb(0.03, 0.4, 0.38);
  const safe = (s: string) => s.replace(/[^\x20-\x7e]/g, " ");
  for (const sheet of sheets) {
    const [header, ...rows] = sheet.rows;
    const cols = header.map((_, i) =>
      Math.min(
        46,
        rows.reduce((a, r) => Math.max(a, printable(r[i]).length), printable(header[i]).length) + 4,
      ),
    );
    const total = cols.reduce((a, b) => a + b, 0);
    const widths = cols.map((c) => (c * 780) / total);
    let page = doc.addPage([842, 595]),
      y = 0;
    function start() {
      page.drawRectangle({ x: 0, y: 515, width: 842, height: 80, color: ink });
      page.drawText(safe("Waste Agent  /  " + label + "  /  " + sheet.name), {
        x: 30,
        y: 556,
        size: 16,
        font: bold,
        color: rgb(1, 1, 1),
      });
      page.drawText(safe(window + "   |   Synthetic review only"), {
        x: 30,
        y: 532,
        size: 10,
        font,
        color: rgb(0.78, 0.94, 0.92),
      });
      page.drawText(
        "Page " +
          doc.getPageCount() +
          "    /    UTC    /    Unavailable values are not zero.    /    Generated " +
          date(new Date().toISOString()),
        { x: 30, y: 18, size: 8, font, color: ink },
      );
      y = 503;
      draw(header, true);
    }
    function draw(row: Cell[], heading = false) {
      const f = heading ? bold : font,
        size = 9;
      const lines = row.map((v, i) => {
        let rest = safe(printable(v)),
          chunks: string[] = [];
        while (rest) {
          let n = Math.min(95, rest.length);
          while (n > 1 && f.widthOfTextAtSize(rest.slice(0, n), size) > widths[i] - 10) n--;
          chunks.push(rest.slice(0, n));
          rest = rest.slice(n);
        }
        return chunks;
      });
      const h = Math.max(1, ...lines.map((l) => l.length)) * 12 + 9;
      if (y - h < 34 && !heading) {
        page = doc.addPage([842, 595]);
        start();
      }
      page.drawRectangle({
        x: 30,
        y: y - h,
        width: 780,
        height: h,
        color: heading ? accent : rgb(0.95, 0.97, 0.98),
      });
      let x = 35;
      lines.forEach((part, i) => {
        part.forEach((s, j) =>
          page.drawText(s, { x, y: y - 14 - j * 12, size, font: f, color: heading ? rgb(1, 1, 1) : ink }),
        );
        x += widths[i];
      });
      y -= h + 1;
    }
    start();
    rows.forEach((r) => draw(r));
  }
  return doc.save();
}
export async function download(sheets: Sheet[], label: string, window: string, ext: "xlsx" | "pdf") {
  const bytes = ext === "xlsx" ? workbook(sheets) : await pdf(sheets, label, window);
  const blob = new Blob([Uint8Array.from(bytes)], {
    type:
      ext === "xlsx"
        ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        : "application/pdf",
  });
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = "Waste-Agent-" + label.replace(/[^a-z0-9]+/gi, "-") + "-" + window.slice(0, 10) + "." + ext;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
