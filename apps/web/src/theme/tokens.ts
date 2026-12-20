/**
 * Placeholder theme tokens for Phase 1.
 * Full IUBAT varsity polish is applied in Phase 5.
 * Brand colors are third-party/placeholder values until confirmed against official assets.
 */
export const tokens = {
  brand: {
    primary: '#008102',
    accent: '#7A1F2B',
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
} as const;
