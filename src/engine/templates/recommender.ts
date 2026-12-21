import type { PaperFormatId } from '../../types/document.ts';
import type { TemplateDocument } from '../../types/template.ts';
import type { DocumentTypeId } from '../document/documentTypes.ts';

export type IndustrySector =
  | 'Minimal & Modern'
  | 'Corporate & Enterprise'
  | 'Executive & Luxury'
  | 'Retail & POS'
  | 'Wholesale & Distribution'
  | 'International Trade'
  | 'Freelance & Creative'
  | 'Construction & Engineering'
  | 'Professional Services'
  | 'Financial & Accounting';

export const INDUSTRY_SECTORS: IndustrySector[] = [
  'Minimal & Modern',
  'Corporate & Enterprise',
  'Executive & Luxury',
  'Retail & POS',
  'Wholesale & Distribution',
  'International Trade',
  'Freelance & Creative',
  'Construction & Engineering',
  'Professional Services',
  'Financial & Accounting',
];

const TEMPLATE_SECTORS: Record<string, IndustrySector[]> = {
  'tpl-minimal-receipt': ['Minimal & Modern', 'Freelance & Creative'],
  'tpl-quick-sales': ['Retail & POS', 'Minimal & Modern'],
  'tpl-pos-thermal': ['Retail & POS'],
  'tpl-retail-counter': ['Retail & POS', 'Wholesale & Distribution'],
  'tpl-pocket-a6': ['Retail & POS', 'Minimal & Modern'],
  'tpl-thermal-58': ['Retail & POS'],
  'tpl-standard-tax': ['Financial & Accounting', 'Professional Services'],
  'tpl-freelance-studio': ['Freelance & Creative', 'Minimal & Modern'],
  'tpl-product-sales': ['Wholesale & Distribution', 'Retail & POS'],
  'tpl-service-quote': ['Professional Services', 'Freelance & Creative'],
  'tpl-editorial-warm': ['Executive & Luxury', 'Freelance & Creative'],
  'tpl-gradient-saas': ['Minimal & Modern', 'Corporate & Enterprise'],
  'tpl-corporate-slate': ['Corporate & Enterprise', 'Financial & Accounting'],
  'tpl-executive-board': ['Executive & Luxury', 'Corporate & Enterprise'],
  'tpl-purchase-order': ['Wholesale & Distribution', 'Construction & Engineering'],
  'tpl-credit-note': ['Financial & Accounting', 'Corporate & Enterprise'],
  'tpl-tabloid-ledger': ['Construction & Engineering', 'Wholesale & Distribution'],
  'tpl-legal-counsel': ['Professional Services', 'Executive & Luxury'],
  'tpl-intl-commercial': ['International Trade', 'Corporate & Enterprise'],
  'tpl-wire-transfer': ['International Trade', 'Financial & Accounting'],
  'tpl-export-multi': ['International Trade', 'Wholesale & Distribution'],
  'tpl-global-vat': ['Financial & Accounting', 'Corporate & Enterprise'],
  'tpl-nordic-split': ['Minimal & Modern', 'International Trade'],
  'tpl-global-b4': ['International Trade', 'Construction & Engineering'],
};

export function getTemplateSectors(tplId: string): IndustrySector[] {
  return TEMPLATE_SECTORS[tplId] ?? ['Corporate & Enterprise'];
}

export interface RecommendationCriteria {
  sector?: IndustrySector | '';
  documentType?: DocumentTypeId;
  paperFormat?: PaperFormatId | '';
  itemCount?: number;
  needsWire?: boolean;
  needsQr?: boolean;
}

export interface TemplateRecommendation {
  template: TemplateDocument;
  score: number;
  reasons: string[];
}

export function recommendTemplates(
  templates: TemplateDocument[],
  criteria: RecommendationCriteria,
  limit = 4,
): TemplateRecommendation[] {
  const scored: TemplateRecommendation[] = templates.map(tpl => {
    let score = 0;
    const reasons: string[] = [];
    const sectors = getTemplateSectors(tpl.metadata.id);
    const featStr = tpl.metadata.features.join(' ').toLowerCase();

    if (criteria.sector && sectors.includes(criteria.sector)) {
      score += 40;
      reasons.push(`Designed for ${criteria.sector}`);
    }
    if (criteria.paperFormat && tpl.metadata.paperFormat === criteria.paperFormat) {
      score += 22;
      reasons.push(`${criteria.paperFormat} native format`);
    }
    if (criteria.documentType === 'credit-note' && tpl.metadata.id === 'tpl-credit-note') {
      score += 50;
      reasons.push('Dedicated credit note layout');
    } else if (criteria.documentType === 'purchase-order' && tpl.metadata.id === 'tpl-purchase-order') {
      score += 50;
      reasons.push('Dedicated purchase order matrix');
    } else if (criteria.documentType === 'quotation' && tpl.metadata.id === 'tpl-service-quote') {
      score += 45;
      reasons.push('Proposal & quote ready');
    } else if (
      (criteria.documentType === 'commercial-invoice' || criteria.documentType === 'export-invoice' || criteria.documentType === 'import-invoice') &&
      sectors.includes('International Trade')
    ) {
      score += 32;
      reasons.push('Built for cross-border trade');
    } else if (criteria.documentType === 'receipt' && sectors.includes('Retail & POS')) {
      score += 35;
      reasons.push('Optimized for receipts');
    } else if (criteria.documentType === 'progress-invoice' && sectors.includes('Construction & Engineering')) {
      score += 35;
      reasons.push('Built for project schedules');
    }

    if (criteria.needsWire && (featStr.includes('swift') || featStr.includes('iban') || featStr.includes('wire'))) {
      score += 20;
      reasons.push('SWIFT/BIC & IBAN ready');
    }
    if (criteria.needsQr && featStr.includes('qr')) {
      score += 12;
      reasons.push('Payment QR block included');
    }
    if (criteria.itemCount !== undefined) {
      if (criteria.itemCount >= 15 && ['A3', 'B4', 'Tabloid', 'Legal', 'A4'].includes(tpl.metadata.paperFormat)) {
        score += 15;
        reasons.push('Roomy table for many items');
      } else if (criteria.itemCount <= 4 && ['A5', 'A6', 'DL', 'Receipt80', 'Receipt58'].includes(tpl.metadata.paperFormat)) {
        score += 12;
        reasons.push('Compact for short bills');
      }
    }

    return { template: tpl, score, reasons };
  });

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
