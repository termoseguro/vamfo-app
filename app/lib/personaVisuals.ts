import { COLORS } from "./theme";

/**
 * Visual canônico de cada arquétipo IA (slug → cores).
 * Fonte única de verdade — importar daqui em vez de copiar.
 */
export const PERSONA_VISUAL: Record<string, { bg: string; accent: string }> = {
  a01: { bg: "#3D1A2A", accent: "#C2697A" },
  a02: { bg: "#1A1A3D", accent: "#7C3AED" },
  a03: { bg: "#3D2A1A", accent: "#F59E0B" },
};

export const DEFAULT_PERSONA_VISUAL = { bg: "#1A1A20", accent: COLORS.primary };
