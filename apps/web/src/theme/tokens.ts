/**
 * IUBAT theme tokens (Section 20).
 *
 * Sampled directly from apps/web/src/Iubat-logo.png (336x295 indexed PNG):
 * - Dominant green pixel:  #008100 (5,376 px; cluster avg #057F06) — 5.07:1 vs white
 * - Dominant red pixel:    #FF0001 (2,388 px; cluster avg #F50405) — letter "I" in logo
 * - Yellow pixel ("T"):    #FBFB0C (cluster avg) — recorded in DECISIONS.md, unused in UI
 *
 * Proposed UI tokens (pending product-owner confirmation):
 * - brand.primary:     #008100 (exact dominant green from the logo)
 * - brand.primaryText: #3FC24A (lighter green tint for small text on dark surfaces, 8.14:1 vs #08130C)
 * - brand.accent:      #9B111E (deep maroon-crimson derived from the logo's red hue, 8.42:1 vs white)
 * Full IUBAT varsity polish is applied in Phase 5.
 */
export const tokens = {
  brand: {
    primary: '#008100',
    primaryText: '#3FC24A',
    accent: '#9B111E',
    logoRed: '#FF0001',
    danger: '#E5484D',
    success: '#2FB67C',
  },
  dark: {
    bg: '#08130C',
    surface: '#0F1E15',
    surfaceAlt: '#16291D',
    text: '#EAF5EE',
    muted: '#8DA799',
    border: '#1F3A2A',
  },
  light: {
    bg: '#F5F9F6',
    surface: '#FFFFFF',
    surfaceAlt: '#EAF3EC',
    text: '#0E1A12',
    muted: '#5A6F61',
    border: '#D3E2D8',
  },
  radius: {
    card: '28px',
    bubble: '18px',
    pill: '999px',
  },
  font: {
    display: "'Roboto Slab', serif",
    body: 'Inter, system-ui, sans-serif',
  },
} as const;
