import assert from 'node:assert/strict';
import { BUILT_IN_FONTS } from '../src/engine/fonts/fontCatalog.ts';
import { detectFontFormat, validateUploadedFont } from '../src/engine/fonts/fontValidator.ts';
import { fontManager } from '../src/engine/fonts/fontManager.ts';
import { RESOLUTION_PRESETS } from '../src/engine/document/paperSizes.ts';
import { STATUS_BADGE_PRESETS } from '../src/state/defaults.ts';

// 1. All 39 requested commercial-use fonts present & licensed
assert.equal(BUILT_IN_FONTS.length, 39, 'Must include all 39 default licensed fonts');
for (const f of BUILT_IN_FONTS) {
  assert.ok(f.license === 'OFL-1.1' || f.license === 'Apache-2.0', `Verified license required for ${f.family}`);
  assert.equal(f.commercialUse, true, `Commercial use must be true for ${f.family}`);
  assert.equal(f.pdfEmbeddable, true, `PDF embeddable must be true for ${f.family}`);
}
assert.equal(BUILT_IN_FONTS.filter(f => f.category === 'Modern / Professional').length, 16);
assert.equal(BUILT_IN_FONTS.filter(f => f.category === 'Corporate / Technical').length, 10);
assert.equal(BUILT_IN_FONTS.filter(f => f.category === 'Editorial / Luxury').length, 10);
assert.equal(BUILT_IN_FONTS.filter(f => f.category === 'Bangla / Multilingual').length, 3);

// 2. Binary signature detection & security rejection
assert.equal(detectFontFormat(new Uint8Array([0x00, 0x01, 0x00, 0x00])).format, 'TTF');
assert.equal(detectFontFormat(new TextEncoder().encode('OTTO')).format, 'OTF');
assert.equal(detectFontFormat(new TextEncoder().encode('wOFF')).format, 'WOFF');
assert.equal(detectFontFormat(new TextEncoder().encode('wOF2')).format, 'WOFF2');
assert.equal(detectFontFormat(new TextEncoder().encode('<script>bad()</script>')).format, 'UNKNOWN');

const fakeScript = new TextEncoder().encode('<html>not a font</html>').buffer;
const badReport = await validateUploadedFont('evil.ttf', fakeScript);
assert.equal(badReport.ok, false, 'Must reject disguised non-font file');
assert.ok(badReport.errors.length > 0);

// 3. Staged upload isolation (must NOT enter selectable library until approved)
const dummyBuf = new Uint8Array([0x00, 0x01, 0x00, 0x00, 0x00, 0x00]).buffer;
fontManager.stageUploadedFont({
  id: 'test_f1', family: 'TestCustomDisplay', styleName: 'Regular', format: 'TTF',
  sizeBytes: dummyBuf.byteLength, buffer: dummyBuf,
  validation: { ok: true, format: 'TTF', signatureHex: '00010000', familyName: 'TestCustomDisplay', styleName: 'Regular', glyphCount: 120, hasLatin: true, hasCurrency: true, hasBangla: false, sizeBytes: dummyBuf.byteLength, errors: [], warnings: [] },
  uploadedAt: Date.now(), approved: false,
});
assert.ok(!fontManager.getAllSelectableFonts().some(f => f.family === 'TestCustomDisplay'), 'Staged font must NOT be active in editor before approval');
const approved = fontManager.approveFontToLibrary('test_f1');
assert.ok(approved !== null);
assert.ok(fontManager.getAllSelectableFonts().some(f => f.family === 'TestCustomDisplay'), 'Approved font MUST appear in editor library');
fontManager.removeApprovedFont('test_f1');

// 4. Status badge presets (7 required)
assert.equal(STATUS_BADGE_PRESETS.length, 7);
assert.deepEqual(
  STATUS_BADGE_PRESETS.map(b => b.label),
  ['Paid', 'Unpaid', 'Draft', 'Partially Paid', 'Overdue', 'Void', 'Cancelled'],
);

// 5. Resolution presets include 72, 96, 150, 300, 600
const dpiVals = RESOLUTION_PRESETS.map(p => p.value);
[72, 96, 150, 300, 600].forEach(d => assert.ok(dpiVals.includes(d), `Missing DPI preset ${d}`));

console.log('Font, badge, and DPI tests passed (39 licensed fonts, binary validation, approval workflow, 7 badge presets).');
