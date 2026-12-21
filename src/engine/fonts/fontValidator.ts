import type { FontValidationReport } from '../../types/font.ts';

export const MAX_FONT_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

export function detectFontFormat(bytes: Uint8Array): { format: FontValidationReport['format']; hex: string } {
  if (bytes.length < 4) return { format: 'UNKNOWN', hex: '' };
  const b0 = bytes[0]!;
  const b1 = bytes[1]!;
  const b2 = bytes[2]!;
  const b3 = bytes[3]!;
  const hex = [b0, b1, b2, b3].map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  const tag = String.fromCharCode(b0, b1, b2, b3);

  // Reject obvious non-font text/HTML/SVG/script files
  if (hex.startsWith('3C') || hex.startsWith('7B') || hex.startsWith('2F2A')) {
    return { format: 'UNKNOWN', hex };
  }
  if (hex === '00010000' || tag === 'true' || tag === 'typ1') {
    return { format: 'TTF', hex };
  }
  if (tag === 'OTTO') {
    return { format: 'OTF', hex };
  }
  if (tag === 'wOFF') {
    return { format: 'WOFF', hex };
  }
  if (tag === 'wOF2') {
    return { format: 'WOFF2', hex };
  }
  return { format: 'UNKNOWN', hex };
}

function parseSfntMetadata(bytes: Uint8Array): {
  familyName: string;
  styleName: string;
  glyphCount: number | null;
  hasCmap: boolean;
} {
  let familyName = '';
  let styleName = '';
  let glyphCount: number | null = null;
  let hasCmap = false;

  if (bytes.length < 12) return { familyName, styleName, glyphCount, hasCmap };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const numTables = view.getUint16(4, false);
  if (numTables === 0 || numTables > 128 || 12 + numTables * 16 > bytes.length) {
    return { familyName, styleName, glyphCount, hasCmap };
  }

  let nameOffset = 0;
  let nameLength = 0;
  let maxpOffset = 0;
  let maxpLength = 0;

  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    const tag = String.fromCharCode(bytes[rec]!, bytes[rec + 1]!, bytes[rec + 2]!, bytes[rec + 3]!);
    const offset = view.getUint32(rec + 8, false);
    const length = view.getUint32(rec + 12, false);
    if (tag === 'cmap' && offset + length <= bytes.length) hasCmap = true;
    if (tag === 'name') { nameOffset = offset; nameLength = length; }
    if (tag === 'maxp') { maxpOffset = offset; maxpLength = length; }
  }

  if (maxpOffset > 0 && maxpLength >= 6 && maxpOffset + 6 <= bytes.length) {
    glyphCount = view.getUint16(maxpOffset + 4, false);
  }

  if (nameOffset > 0 && nameLength >= 6 && nameOffset + nameLength <= bytes.length) {
    const count = view.getUint16(nameOffset + 2, false);
    const strBase = nameOffset + view.getUint16(nameOffset + 4, false);
    for (let i = 0; i < count; i++) {
      const nr = nameOffset + 6 + i * 12;
      if (nr + 12 > bytes.length) break;
      const platformID = view.getUint16(nr, false);
      const nameID = view.getUint16(nr + 6, false);
      const len = view.getUint16(nr + 8, false);
      const off = view.getUint16(nr + 10, false);
      if ((nameID !== 1 && nameID !== 2 && nameID !== 16) || len === 0) continue;
      if (strBase + off + len > bytes.length) continue;
      const slice = bytes.subarray(strBase + off, strBase + off + len);
      let decoded = '';
      if (platformID === 3 || platformID === 0) {
        for (let k = 0; k + 1 < slice.length; k += 2) {
          decoded += String.fromCharCode((slice[k]! << 8) | slice[k + 1]!);
        }
      } else {
        decoded = new TextDecoder('latin1').decode(slice);
      }
      decoded = decoded.trim();
      if (!decoded) continue;
      if (nameID === 16 || (nameID === 1 && !familyName)) familyName = decoded;
      if (nameID === 2 && !styleName) styleName = decoded;
    }
  }

  return { familyName, styleName, glyphCount, hasCmap };
}

function cleanFamilyNameFromFilename(filename: string): string {
  return filename
    .replace(/\.(ttf|otf|woff2?)$/i, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 48) || 'Uploaded Font';
}

function probeGlyphCoverage(family: string): { hasLatin: boolean; hasCurrency: boolean; hasBangla: boolean } {
  if (typeof document === 'undefined') {
    return { hasLatin: true, hasCurrency: true, hasBangla: false };
  }
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 40;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { hasLatin: true, hasCurrency: true, hasBangla: false };

  const differs = (sample: string, fallback: string) => {
    ctx.font = `24px ${fallback}`;
    const baseW = ctx.measureText(sample).width;
    ctx.font = `24px "${family}", ${fallback}`;
    const testW = ctx.measureText(sample).width;
    return Math.abs(testW - baseW) > 0.25;
  };

  const hasLatin = differs('ABgQ09', 'monospace') || differs('ABgQ09', 'serif');
  const hasCurrency = differs('$€£৳₹', 'monospace') || differs('$€£', 'serif');
  const hasBangla = differs('অকখত৳০৯', 'monospace') || differs('অকখত৳০৯', 'serif');
  return { hasLatin, hasCurrency, hasBangla };
}

/**
 * Validates an uploaded font file by inspecting its binary signature, SFNT metadata,
 * file size, browser FontFace parsing, and glyph coverage.
 */
export async function validateUploadedFont(
  fileName: string,
  buffer: ArrayBuffer,
  requiredLang: 'en' | 'bn' = 'en',
): Promise<FontValidationReport> {
  const bytes = new Uint8Array(buffer);
  const errors: string[] = [];
  const warnings: string[] = [];
  const { format, hex } = detectFontFormat(bytes);

  if (buffer.byteLength === 0) {
    errors.push('File is empty.');
  } else if (buffer.byteLength > MAX_FONT_FILE_BYTES) {
    errors.push(`File exceeds 10 MB limit (${(buffer.byteLength / (1024 * 1024)).toFixed(1)} MB).`);
  }

  if (format === 'UNKNOWN') {
    errors.push(`Unsupported or corrupted file signature (${hex || 'none'}). Upload a valid TTF, OTF, WOFF, or WOFF2 font.`);
  }

  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  if (format !== 'UNKNOWN' && !['ttf', 'otf', 'woff', 'woff2'].includes(ext)) {
    warnings.push(`File extension ".${ext}" does not match detected ${format} binary signature.`);
  }

  let familyName = cleanFamilyNameFromFilename(fileName);
  let styleName = 'Regular';
  let glyphCount: number | null = null;
  let hasCmap = true;

  if (format === 'TTF' || format === 'OTF') {
    const meta = parseSfntMetadata(bytes);
    if (meta.familyName) familyName = meta.familyName;
    if (meta.styleName) styleName = meta.styleName;
    glyphCount = meta.glyphCount;
    hasCmap = meta.hasCmap;
    if (!hasCmap) errors.push('Font is missing a character mapping table (cmap).');
    if (glyphCount !== null && glyphCount < 10) errors.push(`Font has too few usable glyphs (${glyphCount}).`);
  }

  let hasLatin = false;
  let hasCurrency = false;
  let hasBangla = false;

  if (errors.length === 0 && typeof FontFace !== 'undefined' && typeof document !== 'undefined') {
    const probeFamily = `__eis_probe_${Date.now()}_${Math.floor(Math.random() * 9999)}`;
    try {
      const ff = new FontFace(probeFamily, buffer.slice(0));
      const loaded = await ff.load();
      document.fonts.add(loaded);
      const cov = probeGlyphCoverage(probeFamily);
      hasLatin = cov.hasLatin;
      hasCurrency = cov.hasCurrency;
      hasBangla = cov.hasBangla;
      document.fonts.delete(loaded);
    } catch {
      errors.push('Browser font parser rejected this file as corrupted or incompatible.');
    }
  } else if (errors.length === 0) {
    // Non-DOM test environment fallback
    hasLatin = true;
    hasCurrency = true;
  }

  if (errors.length === 0) {
    if (!hasLatin) warnings.push('Limited Latin glyph coverage detected.');
    if (!hasCurrency) warnings.push('Some currency symbols (e.g. €, £, ৳, ₹) may fall back to system fonts.');
    if (requiredLang === 'bn' && !hasBangla) warnings.push('Bangla glyph coverage was not detected — Bangla text will use fallback fonts.');
  }

  return {
    ok: errors.length === 0,
    format,
    signatureHex: hex,
    familyName,
    styleName,
    glyphCount,
    hasLatin,
    hasCurrency,
    hasBangla,
    sizeBytes: buffer.byteLength,
    errors,
    warnings,
  };
}
