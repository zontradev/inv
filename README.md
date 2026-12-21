# Elite Invoice Studio

A browser-native, offline-first invoice design studio and enterprise billing engine built with strict TypeScript, HTML5 Canvas 2D, IndexedDB, Tailwind CSS, Lucide icons, and QRCode.

## Open the app

Double-click **index.html**. The adjacent **app.js** and **app.css** are the compiled standalone offline assets — keep all three files together. No server or internet connection is required.

## Core Engines

- **Decimal-Exact Calculation Engine** (`src/engine/calculations/`): BigInt fixed-point arithmetic (`10^8` scale), 22 currencies with currency-specific decimals (e.g. `JPY` 0, `USD` 2, `KWD` 3), 4 rounding modes (`half-up`, `half-even`, `down`, `up`), per-item and invoice-level discounts, multi-rate VAT, tax-inclusive mode, shipping, taxable/non-taxable fees, partial payments, credit note mode, and an inline Blob Web Worker for large invoices (`180+` rows; `5,000` rows compute in ~28 ms).
- **Document Size & Reflow Engine** (`src/engine/document/`): Full ISO A (`A0`–`A7`), ISO B (`B0`–`B6`), North America (`Letter`, `Legal`, `Executive`, `Tabloid`), Specialty (`DL`, `POS 80mm`, `POS 58mm`), and Custom dimensions in `mm`, `cm`, `in`, or `px`. Switching sizes dynamically reflows margins, typography, table proportions, and single-column thermal stacking.
- **Resolution & Tiled Export Engine** (`src/engine/export/`): 96, 150, 200, 300, 480, Maximum Safe, and Custom DPI / pixel dimensions with browser memory safety caps and tiled strip rendering. Generates real multi-page **PDF 1.4** (exact `MediaBox` points + invisible searchable text layer), **PNG**, **JPEG**, **Vector SVG**, and dynamic `@page` **Print Preview**.
- **Master Canvas Editor** (`src/engine/canvas/`): Canva-style HTML5 Canvas editor with drag/drop, 8-handle resize, rotation, multi-selection, marquee select, smart alignment guides, snap-to-grid, rulers, inline text editing (double-click), grouping, layer ordering, copy/paste/duplicate, undo/redo, zoom/pan, and multi-page table pagination with repeated headers.
- **Template Library** (`src/templates/catalog.ts`): 16 built-in templates across Compact Billing, Small Business, Professional Business, and Enterprise & International (including Wire Transfer SWIFT/IBAN and Export Multi-Currency), each rendered with real live canvas thumbnails.
- **Signature & Stamp Studio** (`src/components/modals/SignatureModal.ts`): Draw (pressure-sensitive mouse/touch/pen + eraser + undo), upload (PNG/JPG/sanitized SVG with white-paper background removal), or type signatures, plus circular/rectangular company stamp generation.
- **IndexedDB Persistence** (`src/engine/storage/`): Saves active workspace, reusable templates (structured JSON with versioning), uploaded assets, and custom size presets locally on the device. Automatically migrates legacy `elite-invoicer-pro.workspace.v1` data from `localStorage`.

## Scripts

```sh
npm run dev      # Local dev server
npm run build    # Strict tsc check + Vite bundle + offline index.html asset publish
npm test         # Runs decimal calculation & document/PDF/pagination/security tests
```
