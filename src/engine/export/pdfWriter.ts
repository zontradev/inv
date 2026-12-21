import type { SearchableTextSpan } from '../canvas/renderer.ts';
import { mmToPoints } from '../document/paperSizes.ts';

export interface PdfPageInput {
  widthMm: number;
  heightMm: number;
  jpegBytes: Uint8Array;
  imageWidthPx: number;
  imageHeightPx: number;
  textSpans?: SearchableTextSpan[];
}

function asciiBytes(str: string): Uint8Array {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    out[i] = code < 128 ? code : 63; // '?' fallback for non-ASCII
  }
  return out;
}

function escapePdfString(input: string): string {
  // Keep printable WinAnsi/ASCII safe characters only for invisible search layer
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    const code = input.charCodeAt(i);
    if (code < 32 || code > 126) continue;
    if (ch === '\\' || ch === '(' || ch === ')') out += '\\' + ch;
    else out += ch;
  }
  return out;
}

/**
 * Pure TypeScript PDF 1.4 writer with exact physical MediaBox dimensions,
 * multi-page tree, DCTDecode JPEG XObjects, and optional searchable text layer (3 Tr).
 */
export function buildPdfDocument(pages: PdfPageInput[], title = 'Elite Invoice Studio Document'): Uint8Array {
  if (pages.length === 0) {
    throw new Error('Cannot build a PDF with zero pages.');
  }

  const chunks: Uint8Array[] = [];
  let offset = 0;
  const offsets: number[] = [0]; // object 0 unused

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    offset += bytes.length;
  };
  const pushStr = (s: string) => pushBytes(asciiBytes(s));

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  // Fix binary marker comment bytes directly
  const marker = chunks[0]!;
  marker[10] = 0xe2;
  marker[11] = 0xe3;
  marker[12] = 0xcf;
  marker[13] = 0xd3;

  const startObj = (num: number) => {
    offsets[num] = offset;
    pushStr(`${num} 0 obj\n`);
  };
  const endObj = () => pushStr('\nendobj\n');

  // Object allocation plan:
  // 1 = Catalog
  // 2 = Pages
  // 3 = Font (Helvetica, for invisible selectable text layer)
  // 4 = Info
  // For each page i: imgObj, contentObj, pageObj
  const pageObjNums: number[] = [];
  let nextObjNum = 5;
  const pageTriplets = pages.map(p => {
    const imgObj = nextObjNum++;
    const contentObj = nextObjNum++;
    const pageObj = nextObjNum++;
    pageObjNums.push(pageObj);
    return { p, imgObj, contentObj, pageObj };
  });

  startObj(1);
  pushStr('<< /Type /Catalog /Pages 2 0 R >>');
  endObj();

  startObj(2);
  pushStr(`<< /Type /Pages /Kids [${pageObjNums.map(n => `${n} 0 R`).join(' ')}] /Count ${pageObjNums.length} >>`);
  endObj();

  startObj(3);
  pushStr('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  endObj();

  startObj(4);
  const safeTitle = escapePdfString(title) || 'Invoice';
  pushStr(`<< /Title (${safeTitle}) /Creator (Elite Invoice Studio) /Producer (Elite Invoice Studio PDF Engine) >>`);
  endObj();

  for (const { p, imgObj, contentObj, pageObj } of pageTriplets) {
    const wPt = Number(mmToPoints(p.widthMm).toFixed(3));
    const hPt = Number(mmToPoints(p.heightMm).toFixed(3));

    // Image XObject (DCTDecode JPEG)
    startObj(imgObj);
    pushStr(
      `<< /Type /XObject /Subtype /Image /Width ${p.imageWidthPx} /Height ${p.imageHeightPx}` +
      ` /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpegBytes.length} >>\nstream\n`,
    );
    pushBytes(p.jpegBytes);
    pushStr('\nendstream');
    endObj();

    // Page content stream (full-bleed high-DPI image + optional invisible selectable text)
    let stream = `q\n${wPt} 0 0 ${hPt} 0 0 cm\n/Im0 Do\nQ\n`;
    if (p.textSpans && p.textSpans.length > 0) {
      stream += 'BT\n3 Tr\n';
      for (const span of p.textSpans) {
        const clean = escapePdfString(span.text);
        if (!clean) continue;
        const xPt = mmToPoints(span.xMm).toFixed(2);
        const yPt = (hPt - mmToPoints(span.yMm) - span.fontSizePt * 0.85).toFixed(2);
        const fsPt = Math.max(4, Math.min(72, span.fontSizePt)).toFixed(2);
        stream += `/F1 ${fsPt} Tf\n1 0 0 1 ${xPt} ${yPt} Tm\n(${clean}) Tj\n`;
      }
      stream += 'ET\n';
    }
    const streamBytes = asciiBytes(stream);
    startObj(contentObj);
    pushStr(`<< /Length ${streamBytes.length} >>\nstream\n`);
    pushBytes(streamBytes);
    pushStr('\nendstream');
    endObj();

    // Page object
    startObj(pageObj);
    pushStr(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${wPt} ${hPt}]` +
      ` /Resources << /XObject << /Im0 ${imgObj} 0 R >> /Font << /F1 3 0 R >> >>` +
      ` /Contents ${contentObj} 0 R >>`,
    );
    endObj();
  }

  const xrefOffset = offset;
  const count = nextObjNum;
  pushStr(`xref\n0 ${count}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i < count; i++) {
    const offStr = String(offsets[i] ?? 0).padStart(10, '0');
    pushStr(`${offStr} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size ${count} /Root 1 0 R /Info 4 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  const totalLen = chunks.reduce((a, b) => a + b.length, 0);
  const result = new Uint8Array(totalLen);
  let pos = 0;
  for (const ch of chunks) {
    result.set(ch, pos);
    pos += ch.length;
  }
  return result;
}
