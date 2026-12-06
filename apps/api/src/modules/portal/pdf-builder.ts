import 'regenerator-runtime/runtime';
import fs from 'node:fs/promises';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, type PDFFont, rgb } from 'pdf-lib';

let cachedLatinBytes: Buffer | null = null;
let cachedDevanagariBytes: Buffer | null = null;

async function loadFonts(): Promise<{ latin: Buffer; devanagari: Buffer }> {
  if (!cachedLatinBytes) {
    const latinPath = require.resolve(
      '@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf',
    );
    cachedLatinBytes = await fs.readFile(latinPath);
  }
  if (!cachedDevanagariBytes) {
    const devPath = require.resolve(
      '@expo-google-fonts/noto-sans-devanagari/400Regular/NotoSansDevanagari_400Regular.ttf',
    );
    cachedDevanagariBytes = await fs.readFile(devPath);
  }
  return { latin: cachedLatinBytes, devanagari: cachedDevanagariBytes };
}

const DEVANAGARI_SEGMENT_RE = /([\u0900-\u097F\u200C\u200D]+(?:\s+[\u0900-\u097F\u200C\u200D]+)*)/g;

function drawMixedLine(params: {
  text: string;
  x: number;
  y: number;
  size: number;
  latinFont: PDFFont;
  devFont: PDFFont;
  color: ReturnType<typeof rgb>;
  draw: (chunk: string, opts: { x: number; y: number; size: number; font: PDFFont; color: ReturnType<typeof rgb> }) => void;
}) {
  const parts = params.text.split(DEVANAGARI_SEGMENT_RE).filter((s) => s.length > 0);
  let cursorX = params.x;
  for (const part of parts) {
    const isDev = /[\u0900-\u097F]/.test(part);
    const font = isDev ? params.devFont : params.latinFont;
    params.draw(part, {
      x: cursorX,
      y: params.y,
      size: params.size,
      font,
      color: params.color,
    });
    cursorX += font.widthOfTextAtSize(part, params.size);
  }
}

/**
 * Generates an ephemeral PDF report using pdf-lib with embedded Noto Sans & Noto Sans Devanagari fonts.
 */
export async function buildEphemeralReportPdf(params: {
  title: string;
  subtitle: string;
  lines: string[];
}): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);

  const { latin, devanagari } = await loadFonts();
  const latinFont = await pdfDoc.embedFont(latin, { subset: true });
  const devFont = await pdfDoc.embedFont(devanagari, { subset: true });

  const page = pdfDoc.addPage([595.28, 841.89]); // A4
  const marginX = 44;
  let y = 785;

  drawMixedLine({
    text: params.title.slice(0, 95),
    x: marginX,
    y,
    size: 16,
    latinFont,
    devFont,
    color: rgb(0.05, 0.25, 0.45),
    draw: (chunk, opts) => page.drawText(chunk, opts),
  });
  y -= 22;

  drawMixedLine({
    text: params.subtitle.slice(0, 110),
    x: marginX,
    y,
    size: 10.5,
    latinFont,
    devFont,
    color: rgb(0.25, 0.3, 0.35),
    draw: (chunk, opts) => page.drawText(chunk, opts),
  });
  y -= 14;

  page.drawLine({
    start: { x: marginX, y },
    end: { x: 551, y },
    thickness: 0.75,
    color: rgb(0.8, 0.84, 0.88),
  });
  y -= 20;

  for (const line of params.lines.slice(0, 38)) {
    if (y < 64) break;
    drawMixedLine({
      text: line.slice(0, 105),
      x: marginX,
      y,
      size: 10.5,
      latinFont,
      devFont,
      color: rgb(0.08, 0.1, 0.12),
      draw: (chunk, opts) => page.drawText(chunk, opts),
    });
    y -= 17;
  }

  page.drawText('Generated ephemerally for authenticated patient download only.', {
    x: marginX,
    y: 36,
    size: 8.5,
    font: latinFont,
    color: rgb(0.45, 0.5, 0.55),
  });

  const bytes = await pdfDoc.save({ useObjectStreams: false });
  return Buffer.from(bytes);
}
