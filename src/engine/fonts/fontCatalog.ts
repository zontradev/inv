import type { FontCatalogEntry, FontCategory } from '../../types/font.ts';

function gfEntry(
  family: string,
  category: FontCategory,
  fallbackStack: string,
  weights: number[],
  options: {
    hasItalic?: boolean;
    license?: 'OFL-1.1' | 'Apache-2.0';
    copyright: string;
    languages?: ('latin' | 'bangla' | 'mono')[];
  },
): FontCatalogEntry {
  const id = family.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const qFamily = family.replace(/ /g, '+');
  const wSpec = weights.length > 0 ? `:wght@${weights.join(';')}` : '';
  return {
    id,
    family,
    category,
    fallbackStack,
    cssFontFamily: `"${family}", ${fallbackStack}`,
    weights,
    hasItalic: options.hasItalic ?? true,
    license: options.license ?? 'OFL-1.1',
    commercialUse: true,
    pdfEmbeddable: true,
    copyright: options.copyright,
    languages: options.languages ?? ['latin'],
    googleFontsQuery: `${qFamily}${wSpec}`,
  };
}

const SANS = 'system-ui, "Segoe UI", Arial, sans-serif';
const SERIF = 'Georgia, "Times New Roman", serif';
const MONO = 'Consolas, "Cascadia Mono", ui-monospace, monospace';
const BANGLA = '"Noto Sans Bengali", "Hind Siliguri", "Nirmala UI", sans-serif';

export const BUILT_IN_FONTS: FontCatalogEntry[] = [
  // Modern / Professional (16)
  gfEntry('Inter', 'Modern / Professional', SANS, [400, 500, 600, 700, 800], { copyright: 'The Inter Project Authors (SIL OFL 1.1)' }),
  gfEntry('Roboto', 'Modern / Professional', SANS, [400, 500, 700], { license: 'Apache-2.0', copyright: 'Google LLC (Apache License 2.0)' }),
  gfEntry('Open Sans', 'Modern / Professional', SANS, [400, 500, 600, 700, 800], { copyright: 'The Open Sans Project Authors (SIL OFL 1.1)' }),
  gfEntry('Lato', 'Modern / Professional', SANS, [400, 700, 900], { copyright: 'The Lato Project Authors (SIL OFL 1.1)' }),
  gfEntry('Montserrat', 'Modern / Professional', SANS, [400, 500, 600, 700, 800], { copyright: 'The Montserrat Project Authors (SIL OFL 1.1)' }),
  gfEntry('Poppins', 'Modern / Professional', SANS, [400, 500, 600, 700, 800], { copyright: 'Indian Type Foundry (SIL OFL 1.1)' }),
  gfEntry('DM Sans', 'Modern / Professional', SANS, [400, 500, 600, 700], { copyright: 'The DM Sans Project Authors (SIL OFL 1.1)' }),
  gfEntry('Manrope', 'Modern / Professional', SANS, [400, 500, 600, 700, 800], { copyright: 'The Manrope Project Authors (SIL OFL 1.1)' }),
  gfEntry('Work Sans', 'Modern / Professional', SANS, [400, 500, 600, 700, 800], { copyright: 'The Work Sans Project Authors (SIL OFL 1.1)' }),
  gfEntry('Nunito Sans', 'Modern / Professional', SANS, [400, 600, 700, 800], { copyright: 'The Nunito Sans Project Authors (SIL OFL 1.1)' }),
  gfEntry('Plus Jakarta Sans', 'Modern / Professional', SANS, [400, 500, 600, 700, 800], { copyright: 'Tokotype (SIL OFL 1.1)' }),
  gfEntry('Outfit', 'Modern / Professional', SANS, [400, 500, 600, 700, 800], { copyright: 'The Outfit Project Authors (SIL OFL 1.1)', hasItalic: false }),
  gfEntry('Rubik', 'Modern / Professional', SANS, [400, 500, 600, 700, 800], { copyright: 'The Rubik Project Authors (SIL OFL 1.1)' }),
  gfEntry('Urbanist', 'Modern / Professional', SANS, [400, 500, 600, 700, 800], { copyright: 'The Urbanist Project Authors (SIL OFL 1.1)' }),
  gfEntry('Public Sans', 'Modern / Professional', SANS, [400, 500, 600, 700, 800], { copyright: 'USWDS / Public Sans Authors (SIL OFL 1.1)' }),
  gfEntry('Source Sans 3', 'Modern / Professional', SANS, [400, 500, 600, 700, 800], { copyright: 'Adobe Systems Inc. (SIL OFL 1.1)' }),

  // Corporate / Technical (10)
  gfEntry('IBM Plex Sans', 'Corporate / Technical', SANS, [400, 500, 600, 700], { copyright: 'IBM Corp. (SIL OFL 1.1)' }),
  gfEntry('IBM Plex Serif', 'Corporate / Technical', SERIF, [400, 500, 600, 700], { copyright: 'IBM Corp. (SIL OFL 1.1)' }),
  gfEntry('IBM Plex Mono', 'Corporate / Technical', MONO, [400, 500, 600, 700], { copyright: 'IBM Corp. (SIL OFL 1.1)', languages: ['latin', 'mono'] }),
  gfEntry('JetBrains Mono', 'Corporate / Technical', MONO, [400, 500, 600, 700, 800], { copyright: 'JetBrains s.r.o. (SIL OFL 1.1)', languages: ['latin', 'mono'] }),
  gfEntry('Roboto Mono', 'Corporate / Technical', MONO, [400, 500, 600, 700], { license: 'Apache-2.0', copyright: 'Google LLC (Apache License 2.0)', languages: ['latin', 'mono'] }),
  gfEntry('Space Mono', 'Corporate / Technical', MONO, [400, 700], { copyright: 'Colophon Foundry (SIL OFL 1.1)', languages: ['latin', 'mono'] }),
  gfEntry('Fira Sans', 'Corporate / Technical', SANS, [400, 500, 600, 700, 800], { copyright: 'Mozilla Foundation (SIL OFL 1.1)' }),
  gfEntry('Fira Mono', 'Corporate / Technical', MONO, [400, 500, 700], { copyright: 'Mozilla Foundation (SIL OFL 1.1)', hasItalic: false, languages: ['latin', 'mono'] }),
  gfEntry('Source Code Pro', 'Corporate / Technical', MONO, [400, 500, 600, 700, 800], { copyright: 'Adobe Systems Inc. (SIL OFL 1.1)', languages: ['latin', 'mono'] }),
  gfEntry('Inconsolata', 'Corporate / Technical', MONO, [400, 500, 600, 700, 800], { copyright: 'Raph Levien & Cyreal (SIL OFL 1.1)', hasItalic: false, languages: ['latin', 'mono'] }),

  // Editorial / Luxury (10)
  gfEntry('Playfair Display', 'Editorial / Luxury', SERIF, [400, 500, 600, 700, 800], { copyright: 'Claus Eggers Sørensen (SIL OFL 1.1)' }),
  gfEntry('Merriweather', 'Editorial / Luxury', SERIF, [400, 700, 900], { copyright: 'Sorkin Type (SIL OFL 1.1)' }),
  gfEntry('Lora', 'Editorial / Luxury', SERIF, [400, 500, 600, 700], { copyright: 'Cyreal (SIL OFL 1.1)' }),
  gfEntry('Libre Baskerville', 'Editorial / Luxury', SERIF, [400, 700], { copyright: 'Impallari Type (SIL OFL 1.1)' }),
  gfEntry('DM Serif Display', 'Editorial / Luxury', SERIF, [400], { copyright: 'Colophon Foundry (SIL OFL 1.1)' }),
  gfEntry('Cormorant Garamond', 'Editorial / Luxury', SERIF, [400, 500, 600, 700], { copyright: 'Christian Thalmann (SIL OFL 1.1)' }),
  gfEntry('Libre Caslon Text', 'Editorial / Luxury', SERIF, [400, 700], { copyright: 'Impallari Type (SIL OFL 1.1)' }),
  gfEntry('Spectral', 'Editorial / Luxury', SERIF, [400, 500, 600, 700, 800], { copyright: 'Production Type (SIL OFL 1.1)' }),
  gfEntry('Crimson Pro', 'Editorial / Luxury', SERIF, [400, 500, 600, 700, 800], { copyright: 'Sebastian Kosch (SIL OFL 1.1)' }),
  gfEntry('Bodoni Moda', 'Editorial / Luxury', SERIF, [400, 500, 600, 700, 800], { copyright: 'Indestructible Type (SIL OFL 1.1)' }),

  // Bangla / Multilingual (3)
  gfEntry('Noto Sans Bengali', 'Bangla / Multilingual', BANGLA, [400, 500, 600, 700, 800], { copyright: 'Google LLC (SIL OFL 1.1)', hasItalic: false, languages: ['bangla', 'latin'] }),
  gfEntry('Hind Siliguri', 'Bangla / Multilingual', BANGLA, [400, 500, 600, 700], { copyright: 'Indian Type Foundry (SIL OFL 1.1)', hasItalic: false, languages: ['bangla', 'latin'] }),
  gfEntry('Noto Serif Bengali', 'Bangla / Multilingual', BANGLA, [400, 500, 600, 700], { copyright: 'Google LLC (SIL OFL 1.1)', hasItalic: false, languages: ['bangla', 'latin'] }),
];

export const FONT_CATEGORIES: FontCategory[] = [
  'Modern / Professional',
  'Corporate / Technical',
  'Editorial / Luxury',
  'Bangla / Multilingual',
  'Custom Upload',
];

export function findBuiltInFont(familyOrStack: string): FontCatalogEntry | undefined {
  const q = familyOrStack.toLowerCase();
  return BUILT_IN_FONTS.find(f => f.family.toLowerCase() === q || q.includes(`"${f.family.toLowerCase()}"`));
}
