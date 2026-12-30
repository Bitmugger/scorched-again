// Scorched Again — colour palette (#633)
// 12 named primary colours, each with 4 variants (primary + 3 alternates).
// Player data model: primaryIdx (0–11) + variantIdx (0–3) → colour hex.

export const COLOUR_PALETTE = [
  { name: 'Crimson',       primary: '#E32636', alternates: ['#FF6262', '#C91848', '#FF4040'] },
  { name: 'Yellow',        primary: '#FFE119', alternates: ['#FFF580', '#E8C400', '#FFD000'] },
  { name: 'Emerald',       primary: '#20C060', alternates: ['#75F59A', '#00A846', '#35DF55'] },
  { name: 'Violet',        primary: '#A855F7', alternates: ['#D4A0FF', '#9333EA', '#B060FF'] },
  { name: 'White',         primary: '#FFFFFF', alternates: ['#FFF4D6', '#E0F4FF', '#D8D8D8'] },
  { name: 'Orange',        primary: '#FF8C00', alternates: ['#FFB65C', '#FF6500', '#FFAA33'] },
  { name: 'Cyan',          primary: '#00E5FF', alternates: ['#A0F5FF', '#00BCD4', '#40FFFF'] },
  { name: 'Magenta',       primary: '#F020D0', alternates: ['#FF80EC', '#D900B5', '#FF40FF'] },
  { name: 'Lime',          primary: '#A6E22E', alternates: ['#D0FF70', '#78C900', '#C4F000'] },
  { name: 'Electric Blue', primary: '#5364FF', alternates: ['#A0A8FF', '#304FFE', '#7080FF'] },
  { name: 'Coral',         primary: '#FF8F9F', alternates: ['#FFB8B8', '#FF6F91', '#FFA58A'] },
  { name: 'Turquoise',     primary: '#00D6B4', alternates: ['#80FFE0', '#00BFA5', '#40E0C0'] },
];

/** Returns all 4 hex values for a palette entry: [primary, alt0, alt1, alt2]. */
export function paletteVariants(entry) {
  return [entry.primary, ...entry.alternates];
}

/** Resolves a hex colour from primaryIdx + variantIdx. */
export function resolvedColour(primaryIdx, variantIdx) {
  return paletteVariants(COLOUR_PALETTE[primaryIdx])[variantIdx];
}

/**
 * Returns the first primaryIdx not currently in use.
 * usedIndices is an array of integer primaryIdx values to skip.
 * Falls back to 0 if all 12 are in use.
 */
export function firstUnusedPrimaryIdx(usedIndices) {
  for (let i = 0; i < COLOUR_PALETTE.length; i++) {
    if (!usedIndices.includes(i)) return i;
  }
  return 0;
}
