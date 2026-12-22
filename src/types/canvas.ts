import type { GradientFill } from './document.ts';
import type { SectionId } from './invoice.ts';

export type ElementKind =
  | 'section'
  | 'table'
  | 'totals'
  | 'text'
  | 'heading'
  | 'info-box'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'divider'
  | 'polygon'
  | 'star'
  | 'badge'
  | 'icon'
  | 'image'
  | 'logo'
  | 'signature'
  | 'stamp'
  | 'qr'
  | 'watermark';

export type PageMode = 'all' | 'first' | 'last';

export type VectorIconName =
  | 'building' | 'mail' | 'phone' | 'globe' | 'pin' | 'bank'
  | 'shield' | 'check' | 'clock' | 'hash' | 'calendar' | 'credit-card'
  | 'truck' | 'plane' | 'lock' | 'award' | 'briefcase' | 'file-text'
  | 'percent' | 'layers' | 'tag' | 'compass';

export interface TextStyle {
  fontFamily: string;
  fontSizePt: number;
  fontWeight: number;
  italic: boolean;
  underline: boolean;
  color: string;
  align: 'left' | 'center' | 'right';
  verticalAlign: 'top' | 'middle' | 'bottom';
  lineHeight: number;
  letterSpacing: number;
  uppercase: boolean;
}

export interface BoxShadowStyle {
  enabled: boolean;
  color: string;
  blurMm: number;
  offsetXMm: number;
  offsetYMm: number;
}

export interface ElementStyle {
  fill: string;
  gradient: GradientFill | null;
  stroke: string;
  strokeWidthMm: number;
  strokeDash: 'solid' | 'dashed' | 'dotted';
  radiusMm: number;
  opacity: number;
  paddingMm: number;
  shadow: BoxShadowStyle;
  text: TextStyle;
}

export interface CanvasElement {
  id: string;
  name: string;
  kind: ElementKind;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  zIndex: number;
  visible: boolean;
  locked: boolean;
  groupId: string | null;
  pageMode: PageMode;
  /** Optional explicit 0-indexed page owner when pinned/transferred to a specific page. */
  targetPage?: number;
  style: ElementStyle;
  // Kind-specific payloads
  sectionId?: SectionId;
  customSectionId?: string;
  text?: string;
  headingLabel?: string;
  iconName?: VectorIconName;
  assetId?: string | null;
  imageFit?: 'contain' | 'cover' | 'fill';
  /** Normalized source crop rect (0..1 fractions of original image). */
  imageCrop?: { x: number; y: number; w: number; h: number };
  /** Optional color tint overlay drawn over the image or logo. */
  imageTint?: string;
  imageTintOpacity?: number;
  /** Optional text rendered directly on top of the image or logo. */
  overlayText?: string;
  overlayTextPosition?: 'top' | 'center' | 'bottom';
  overlayTextColor?: string;
  overlayTextSizePt?: number;
  /** Logo mark & text layout options. */
  logoTextPosition?: 'right' | 'left' | 'top' | 'bottom';
  logoShape?: 'rect' | 'rounded' | 'circle' | 'star' | 'hexagon';
  logoZoom?: number;
  logoSizeMm?: number;
  logoTextGapMm?: number;
  overlayTextWeight?: number;
  signatureId?: string | null;
  sides?: number;
  showLabel?: boolean;
  labelText?: string;
  stampTitle?: string;
  stampSubtitle?: string;
  stampShape?: 'circle' | 'rect';
  lineDirection?: 'horizontal' | 'vertical' | 'diag-down' | 'diag-up';
  totalsCompact?: boolean;
  autoHeight?: boolean;
  qrPayloadOverride?: string;
  metaFields?: ('invoice-number' | 'po' | 'reference' | 'issue-date' | 'due-date' | 'payment-terms')[];
  totalsFields?: ('subtotal' | 'discounts' | 'tax-vat' | 'shipping-charges' | 'grand-total' | 'amount-paid' | 'outstanding-balance')[];
  partyRole?: 'business' | 'billing' | 'shipping';
}

export interface ViewportState {
  zoom: number;
  fitMode: boolean;
  panX: number;
  panY: number;
  activePage: number;
}

export interface AlignmentGuide {
  axis: 'x' | 'y';
  positionMm: number;
  startMm: number;
  endMm: number;
}

export type LayoutIssueSeverity =
  | 'critical'
  | 'error'
  | 'warning'
  | 'caution'
  | 'info'
  | 'notice'
  | 'abnormal'
  | 'ok';

export interface LayoutIssue {
  severity: LayoutIssueSeverity;
  elementId?: string;
  message: string;
  suggestion: string;
  fixAction?:
    | 'auto-fit'
    | 'bump-dpi'
    | 'cap-dpi'
    | 'add-invoice-no'
    | 'enable-columns'
    | 'show-bank'
    | 'fix-negative-items'
    | 'focus-element';
}

export interface CanvasRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface AssetRecord {
  id: string;
  name: string;
  kind: 'logo' | 'image' | 'signature' | 'stamp' | 'background';
  mimeType: string;
  dataUrl: string;
  width: number;
  height: number;
  createdAt: number;
  /** Optional IndexedDB Blob store key (v4+). */
  blobId?: string;
  /** Approximate binary byte size for quota tracking. */
  sizeBytes?: number;
}
