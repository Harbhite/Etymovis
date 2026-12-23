import type { EtymologyTree } from '../types';

export const FAMILY_COLORS: Record<string, string> = {
  PIE: '#4A5D45',
  'Proto-Germanic': '#964B3B',
  Latin: '#C27B66',
  Greek: '#3B5B66',
  'Old English': '#5E7153',
  English: '#D4A373',
  Germanic: '#7C677F',
  Semitic: '#B07D4F',
  Sanskrit: '#8F5B3C',
  Other: '#A68A78',
};

export const getLanguageFamily = (language = ''): string => {
  const l = language.toLowerCase();
  if (l.includes('pie') || l.includes('proto-indo')) return 'PIE';
  if (l.includes('proto-germanic')) return 'Proto-Germanic';
  if (l.includes('latin') || l.includes('french') || l.includes('romance') || l.includes('italian') || l.includes('spanish')) return 'Latin';
  if (l.includes('greek') || l.includes('aegean') || l.includes('pre-greek')) return 'Greek';
  if (l.includes('old english') || l.includes('anglo-saxon')) return 'Old English';
  if (l.includes('english')) return 'English';
  if (l.includes('german') || l.includes('norse') || l.includes('dutch') || l.includes('gothic')) return 'Germanic';
  if (l.includes('semitic') || l.includes('arabic') || l.includes('hebrew') || l.includes('aramaic')) return 'Semitic';
  if (l.includes('sanskrit') || l.includes('vedic') || l.includes('indic')) return 'Sanskrit';
  return 'Other';
};

export const getFamilyColor = (language = ''): string =>
  FAMILY_COLORS[getLanguageFamily(language)] || FAMILY_COLORS.Other;

export const matchesEtymologyQuery = (node: EtymologyTree, query: string): boolean => {
  if (!query) return false;
  const q = query.trim().toLowerCase();
  if (!q) return false;
  return [node.word, node.language, node.meaning, node.era, node.context].some(
    (v) => typeof v === 'string' && v.toLowerCase().includes(q)
  );
};

export const truncateText = (text: string, max = 22): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

export const getThemePalette = (isDarkMode: boolean) => ({
  bg: isDarkMode ? '#1a1918' : '#F9F8F4',
  surface: isDarkMode ? '#272522' : '#FFFFFF',
  textPrimary: isDarkMode ? '#F9F8F4' : '#2A2622',
  textMuted: isDarkMode ? '#B7AEA5' : '#6B635B',
  border: isDarkMode ? 'rgba(255,255,255,0.16)' : 'rgba(42,38,34,0.14)',
  subtleLine: isDarkMode ? 'rgba(255,255,255,0.12)' : 'rgba(42,38,34,0.12)',
  accent: isDarkMode ? '#C27B66' : '#4A5D45',
  shadow: isDarkMode ? 'rgba(0,0,0,0.45)' : 'rgba(42,38,34,0.08)',
});

/** Collects unique language families present in the tree for clean compact legends. */
export const collectFamilies = (root: EtymologyTree | null): Array<{ name: string; color: string }> => {
  if (!root) return [];
  const seen = new Set<string>();
  const walk = (n: EtymologyTree) => {
    seen.add(getLanguageFamily(n.language));
    if (Array.isArray(n.children)) {
      n.children.forEach(walk);
    }
  };
  walk(root);
  return Array.from(seen).map((name) => ({ name, color: FAMILY_COLORS[name] || FAMILY_COLORS.Other }));
};

/** Checks if a node has any children safely. */
export const countTreeNodes = (node: EtymologyTree | null): number => {
  if (!node) return 0;
  return 1 + (Array.isArray(node.children) ? node.children.reduce((s, c) => s + countTreeNodes(c), 0) : 0);
};
