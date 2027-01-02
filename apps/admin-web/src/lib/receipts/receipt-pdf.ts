import { readFile } from "node:fs/promises";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import {
  PDFDocument,
  rgb,
  type PDFFont,
  type PDFPage,
  type RGB,
} from "pdf-lib";
import type { FeeReceiptData } from "@/lib/actions/fee-allocator";

/**
 * A payment receipt as a PDF, for sending to parents on WhatsApp. It carries
 * the same details as the printed receipt (fee-receipt-modal.tsx), laid out
 * for a phone screen and an A4 print.
 *
 * Noto Sans is used because the standard PDF fonts have no ₹ sign. It has no
 * Devanagari: a school or student name it can't draw makes this throw (the
 * text receipt goes instead); in other text, such letters are left out
 * rather than printed as boxes.
 */

const A4: [number, number] = [595.28, 841.89];
const MARGIN = 40;
const WIDTH = A4[0] - MARGIN * 2;
const BOTTOM = 56; // room for the page footer

const INK = rgb(0.067, 0.094, 0.153);
const MUTED = rgb(0.42, 0.447, 0.502);
const LINE = rgb(0.898, 0.906, 0.922);
const SHADE = rgb(0.953, 0.957, 0.965);
const GREEN = rgb(0.086, 0.396, 0.204);
const GREEN_BG = rgb(0.941, 0.992, 0.957);
const AMBER = rgb(0.573, 0.251, 0.055);
const AMBER_BG = rgb(1, 0.984, 0.922);

const FONT_FILES = {
  regular: "NotoSans-Regular.ttf",
  bold: "NotoSans-Bold.ttf",
};
// The app's folder on a developer's machine and in tests; on Vercel the
// working directory can be the repository root.
const FONT_DIRS = [
  path.join(process.cwd(), "src/lib/receipts/fonts"),
  path.join(process.cwd(), "apps/admin-web/src/lib/receipts/fonts"),
];

let fontCache: Promise<{ regular: Uint8Array; bold: Uint8Array }> | null = null;

function loadFonts() {
  fontCache ??= (async () => {
    for (const dir of FONT_DIRS) {
      try {
        const [regular, bold] = await Promise.all([
          readFile(path.join(dir, FONT_FILES.regular)),
          readFile(path.join(dir, FONT_FILES.bold)),
        ]);
        return { regular, bold };
      } catch {
        // try the next folder
      }
    }
    throw new Error("The receipt fonts are missing");
  })().catch((e) => {
    fontCache = null; // let the next receipt try again
    throw e;
  });
  return fontCache;
}

/** What the parent sees as the attachment's name. */
export function receiptPdfFileName(receiptNo: string): string {
  const safe = String(receiptNo ?? "")
    .replace(/[^A-Za-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `Receipt-${safe || "payment"}.pdf`;
}

const num = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

const money = (value: unknown) =>
  `₹${new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num(value))}`;

interface Style {
  font: PDFFont;
  size: number;
  color?: RGB;
}

class ReceiptWriter {
  page!: PDFPage;
  y = 0;
  private readonly drawable: Set<number>;

  constructor(
    readonly doc: PDFDocument,
    readonly regular: PDFFont,
    readonly bold: PDFFont,
  ) {
    this.drawable = new Set(regular.getCharacterSet());
    this.newPage();
  }

  newPage() {
    this.page = this.doc.addPage(A4);
    this.y = A4[1] - MARGIN;
  }

  /** Starts a new page unless `height` more fits on this one. */
  ensure(height: number): boolean {
    if (this.y - height >= BOTTOM) return false;
    this.newPage();
    return true;
  }

  /** Staff-typed text, reduced to one line the font can draw. */
  clean(value: unknown): string {
    const text = [...String(value ?? "").replace(/\s+/g, " ")]
      .filter((c) => this.drawable.has(c.codePointAt(0)!))
      .join("")
      .replace(/ {2,}/g, " ")
      .trim();
    return text || "-";
  }

  /** Whether every letter can be drawn (spaces aside). */
  canDraw(value: unknown): boolean {
    return [...String(value ?? "").replace(/\s+/g, "")].every((c) =>
      this.drawable.has(c.codePointAt(0)!),
    );
  }

  width(text: string, s: Style) {
    return s.font.widthOfTextAtSize(text, s.size);
  }

  /** Shortens text with "…" until it fits. */
  fit(text: string, s: Style, maxWidth: number): string {
    if (this.width(text, s) <= maxWidth) return text;
    let cut = text;
    while (cut.length > 1 && this.width(`${cut}…`, s) > maxWidth) {
      cut = cut.slice(0, -1);
    }
    return `${cut.trimEnd()}…`;
  }

  /** Breaks text into lines that fit, at most `maxLines` (the last shortened). */
  wrap(text: string, s: Style, maxWidth: number, maxLines: number): string[] {
    const lines: string[] = [];
    let line = "";
    for (const word of text.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (this.width(next, s) <= maxWidth || !line) {
        line = next;
      } else {
        lines.push(line);
        line = word;
      }
    }
    if (line) lines.push(line);
    if (lines.length > maxLines) {
      const kept = lines.slice(0, maxLines);
      kept[maxLines - 1] = this.fit(
        `${kept[maxLines - 1]} ${lines.slice(maxLines).join(" ")}`,
        s,
        maxWidth,
      );
      return kept;
    }
    return lines.map((l) => this.fit(l, s, maxWidth));
  }

  text(
    text: string,
    x: number,
    y: number,
    s: Style,
    align: "left" | "right" | "center" = "left",
    boxWidth = 0,
  ) {
    const w = this.width(text, s);
    const dx =
      align === "right"
        ? boxWidth - w
        : align === "center"
          ? (boxWidth - w) / 2
          : 0;
    this.page.drawText(text, {
      x: x + dx,
      y,
      font: s.font,
      size: s.size,
      color: s.color ?? INK,
    });
  }

  box(
    x: number,
    y: number,
    width: number,
    height: number,
    fill?: RGB,
    border: RGB | undefined = LINE,
  ) {
    this.page.drawRectangle({
      x,
      y,
      width,
      height,
      color: fill,
      borderColor: border,
      borderWidth: border ? 0.75 : 0,
    });
  }

  rule(y = this.y) {
    this.page.drawLine({
      start: { x: MARGIN, y },
      end: { x: MARGIN + WIDTH, y },
      thickness: 0.75,
      color: LINE,
    });
  }

  sectionTitle(title: string) {
    this.ensure(40);
    this.y -= 18;
    this.text(title.toUpperCase(), MARGIN, this.y, {
      font: this.bold,
      size: 8.5,
      color: MUTED,
    });
    this.y -= 8;
  }

  /** A table that carries its header onto each new page. */
  table(
    columns: {
      title: string;
      width: number;
      align?: "left" | "right" | "center";
    }[],
    rows: { cells: string[]; colors?: (RGB | undefined)[]; bold?: boolean }[],
  ) {
    const ROW = 19;
    const header = () => {
      this.box(MARGIN, this.y - ROW, WIDTH, ROW, SHADE);
      let x = MARGIN;
      for (const c of columns) {
        const w = c.width * WIDTH;
        const s = { font: this.bold, size: 8, color: MUTED };
        this.text(
          this.fit(c.title, s, w - 12),
          x + 6,
          this.y - 13,
          s,
          c.align,
          w - 12,
        );
        x += w;
      }
      this.y -= ROW;
    };
    this.ensure(ROW * 2);
    header();
    for (const row of rows) {
      if (this.ensure(ROW)) header();
      this.box(MARGIN, this.y - ROW, WIDTH, ROW, row.bold ? SHADE : undefined);
      let x = MARGIN;
      columns.forEach((c, i) => {
        const w = c.width * WIDTH;
        const s = {
          font: row.bold ? this.bold : this.regular,
          size: 9,
          color: row.colors?.[i] ?? INK,
        };
        this.text(
          this.fit(row.cells[i] ?? "", s, w - 12),
          x + 6,
          this.y - 13,
          s,
          c.align,
          w - 12,
        );
        x += w;
      });
      this.y -= ROW;
    }
  }
}

/** Draws the receipt and returns the PDF's bytes. */
export async function renderReceiptPdf(
  data: FeeReceiptData,
): Promise<Uint8Array> {
  const fonts = await loadFonts();
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const regular = await doc.embedFont(fonts.regular, { subset: true });
  const bold = await doc.embedFont(fonts.bold, { subset: true });
  const w = new ReceiptWriter(doc, regular, bold);
  const t = (value: unknown) => w.clean(value);
  // A name missing letters would be wrong on a receipt; the text receipt
  // (which WhatsApp draws in any script) goes instead.
  if (!w.canDraw(data.schoolName) || !w.canDraw(data.studentName)) {
    throw new Error(
      "The school or student name uses letters the PDF can't draw",
    );
  }

  const remaining = num(data.remainingOutstanding ?? data.monthRemainingDue);
  const paidInFull = data.paymentStatus === "PAID_IN_FULL" || remaining <= 0;
  const outstandingBefore = num(data.outstandingBefore) || num(data.total);
  const amountPaid = num(data.amountPaid);
  const allocations = Array.isArray(data.monthAllocations)
    ? data.monthAllocations
    : [];
  const items = Array.isArray(data.items) ? data.items : [];

  doc.setTitle(`Fee receipt ${t(data.receiptNo)}`);
  doc.setSubject(`Fee receipt for ${t(data.studentName)}`);
  doc.setAuthor(t(data.schoolName));
  doc.setCreator("Kora Schools");
  doc.setProducer("Kora Schools");

  // School
  const nameStyle = { font: bold, size: 17 };
  for (const line of w.wrap(t(data.schoolName), nameStyle, WIDTH, 2)) {
    w.y -= 20;
    w.text(line, MARGIN, w.y, nameStyle, "center", WIDTH);
  }
  const subStyle = { font: regular, size: 9, color: MUTED };
  for (const value of [data.schoolAddress, data.schoolContact]) {
    if (!value || t(value) === "-") continue;
    for (const line of w.wrap(t(value), subStyle, WIDTH, 2)) {
      w.y -= 13;
      w.text(line, MARGIN, w.y, subStyle, "center", WIDTH);
    }
  }
  w.y -= 14;
  w.rule();

  // Title and status
  w.y -= 26;
  w.text("FEE PAYMENT RECEIPT", MARGIN, w.y, { font: bold, size: 13 });
  const status = paidInFull
    ? "PAID IN FULL"
    : `PARTIAL PAYMENT · ${money(remaining)} DUE`;
  const pill = { font: bold, size: 8.5, color: paidInFull ? GREEN : AMBER };
  const pillWidth = w.width(status, pill) + 18;
  w.box(
    MARGIN + WIDTH - pillWidth,
    w.y - 6,
    pillWidth,
    20,
    paidInFull ? GREEN_BG : AMBER_BG,
    paidInFull ? GREEN : AMBER,
  );
  w.text(status, MARGIN + WIDTH - pillWidth, w.y, pill, "center", pillWidth);

  // Receipt and student details
  const details: [string, unknown][] = [
    ["Receipt no.", data.receiptNo],
    ["Date and time", data.timestamp],
    ["Student", data.studentName],
    ["Admission / reg. no.", data.regNo],
    ["Class and section", data.className],
    ["Roll number", data.rollNumber || "-"],
  ];
  const ROW = 32;
  const gridHeight = ROW * 3 + 8;
  w.y -= 20;
  w.box(MARGIN, w.y - gridHeight, WIDTH, gridHeight);
  details.forEach(([label, value], i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = MARGIN + 12 + col * (WIDTH / 2);
    const top = w.y - 8 - row * ROW;
    const labelStyle = { font: regular, size: 8, color: MUTED };
    const valueStyle = { font: bold, size: 10.5 };
    w.text(label, x, top - 9, labelStyle);
    w.text(
      w.fit(t(value), valueStyle, WIDTH / 2 - 24),
      x,
      top - 23,
      valueStyle,
    );
  });
  w.y -= gridHeight;

  // Summary
  w.sectionTitle("Payment summary");
  const cards: [string, number, RGB, RGB | undefined][] = [
    ["Outstanding before", outstandingBefore, MUTED, undefined],
    ["Paid now", amountPaid, GREEN, GREEN_BG],
    [
      "Balance due",
      remaining,
      remaining > 0 ? AMBER : GREEN,
      remaining > 0 ? AMBER_BG : GREEN_BG,
    ],
  ];
  const GAP = 8;
  const cardWidth = (WIDTH - GAP * 2) / 3;
  w.ensure(50);
  cards.forEach(([label, value, color, fill], i) => {
    const x = MARGIN + i * (cardWidth + GAP);
    w.box(x, w.y - 48, cardWidth, 48, fill);
    w.text(label, x + 10, w.y - 17, { font: regular, size: 8, color: MUTED });
    const valueStyle = { font: bold, size: 14, color };
    w.text(
      w.fit(money(value), valueStyle, cardWidth - 20),
      x + 10,
      w.y - 37,
      valueStyle,
    );
  });
  w.y -= 48;

  // Month by month
  w.sectionTitle("Month-wise allocation");
  const prevPaid = allocations.reduce((s, m) => s + num(m.previouslyPaid), 0);
  w.table(
    [
      { title: "Month", width: 0.25 },
      { title: "Fee due", width: 0.15, align: "right" },
      { title: "Earlier paid", width: 0.15, align: "right" },
      { title: "Paid now", width: 0.15, align: "right" },
      { title: "Balance", width: 0.15, align: "right" },
      { title: "Status", width: 0.15, align: "center" },
    ],
    [
      ...(allocations.length > 0
        ? allocations.map((m) => {
            const cleared = m.status === "PAID" || num(m.balanceDue) <= 0;
            const balanceColor = num(m.balanceDue) > 0 ? AMBER : GREEN;
            return {
              cells: [
                t(m.month),
                money(m.feeDue),
                money(m.previouslyPaid),
                money(m.paidNow),
                money(m.balanceDue),
                cleared ? "Paid" : "Part paid",
              ],
              colors: [
                undefined,
                undefined,
                MUTED,
                GREEN,
                balanceColor,
                balanceColor,
              ],
            };
          })
        : [
            {
              cells: [
                "Paid towards outstanding fees",
                "",
                "",
                money(amountPaid),
                "",
                "",
              ],
              colors: [MUTED, undefined, undefined, GREEN],
            },
          ]),
      {
        bold: true,
        cells: [
          "Total",
          money(outstandingBefore),
          money(prevPaid),
          money(amountPaid),
          money(remaining),
          paidInFull ? "Cleared" : "Due",
        ],
        colors: [
          undefined,
          undefined,
          MUTED,
          GREEN,
          remaining > 0 ? AMBER : GREEN,
          paidInFull ? GREEN : AMBER,
        ],
      },
    ],
  );

  // Fee heads
  if (items.length > 0) {
    w.sectionTitle("Fee breakdown");
    w.table(
      [
        { title: "Fee head", width: 0.75 },
        { title: "Amount", width: 0.25, align: "right" },
      ],
      items.map((item) => ({ cells: [t(item.head), money(item.amount)] })),
    );
  }

  // Payment details and notes
  w.ensure(110);
  w.y -= 22;
  const labelStyle = { font: regular, size: 9, color: MUTED };
  const valueStyle = { font: bold, size: 9 };
  w.text("Payment mode:", MARGIN, w.y, labelStyle);
  w.text(
    w.fit(t(data.paymentType), valueStyle, WIDTH / 2 - 90),
    MARGIN + w.width("Payment mode:", labelStyle) + 5,
    w.y,
    valueStyle,
  );
  const issued = w.fit(t(data.generatedBy), valueStyle, WIDTH / 2 - 70);
  w.text(issued, MARGIN, w.y, valueStyle, "right", WIDTH);
  w.text(
    "Issued by:",
    MARGIN +
      WIDTH -
      w.width(issued, valueStyle) -
      5 -
      w.width("Issued by:", labelStyle),
    w.y,
    labelStyle,
  );

  w.y -= 14;
  const notice =
    remaining > 0
      ? `A balance of ${money(remaining)} is still due.`
      : "All selected fees are cleared in full.";
  w.box(
    MARGIN,
    w.y - 22,
    WIDTH,
    22,
    remaining > 0 ? AMBER_BG : GREEN_BG,
    remaining > 0 ? AMBER : GREEN,
  );
  w.text(notice, MARGIN + 10, w.y - 14.5, {
    font: bold,
    size: 9,
    color: remaining > 0 ? AMBER : GREEN,
  });
  w.y -= 22;

  const small = { font: regular, size: 8, color: MUTED };
  for (const line of [
    "Fees once paid are non-refundable and non-transferable.",
    "Cheque and online payments are subject to realisation.",
    "This is a computer-generated receipt.",
  ]) {
    w.y -= 13;
    w.text(`•  ${line}`, MARGIN, w.y, small);
  }

  // Page footers
  const pages = doc.getPages();
  const footer = { font: regular, size: 7.5, color: MUTED };
  pages.forEach((page, i) => {
    w.page = page;
    const label = `Receipt ${t(data.receiptNo)}  ·  Sent by Kora Schools (koraschools.in)${
      pages.length > 1 ? `  ·  Page ${i + 1} of ${pages.length}` : ""
    }`;
    w.text(w.fit(label, footer, WIDTH), MARGIN, 30, footer, "center", WIDTH);
  });

  return doc.save();
}
