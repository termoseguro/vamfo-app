// ─────────────────────────────────────────────────────────
//  VAMFO Design System — theme.ts
//  App de encontros premium • Dark Mode • Vida Noturna
// ─────────────────────────────────────────────────────────

export const COLORS = {
  // ── Fundos ────────────────────────────────────────────
  /** Canvas principal — quase preto */
  background: "#0E0E12",
  /** Superfície de cards, modais e sheets */
  surface: "#1A1A20",
  /** Superfície elevada (menus, bottom sheets) */
  surfaceHigh: "#242430",

  // ── Marca — extraída da logo VAMFO ───────────────────
  /** Rosa-vinho sofisticado da logo */
  primary: "#C2697A",
  /** Versão clara para hover / gradiente suave */
  primaryLight: "#D98898",
  /** Versão escura para pressed / sombra colorida */
  primaryDark: "#A04F5E",
  /** Tom translúcido para glows e overlays */
  primaryGlow: "rgba(194, 105, 122, 0.18)",

  // ── Tipografia ────────────────────────────────────────
  /** Texto principal */
  text: "#F2F2F5",
  /** Texto secundário / subtítulos */
  textSecondary: "#9B9BAD",
  /** Texto desabilitado / placeholders */
  textDisabled: "#5A5A6E",

  // ── Bordas e separadores ──────────────────────────────
  border: "#2C2C3A",
  borderSubtle: "#1F1F2B",

  // ── Feedback do sistema ───────────────────────────────
  error: "#E05C6C",
  errorSurface: "#2D1519",
  success: "#4ADE9A",
  successSurface: "#101F17",
  warning: "#F5A623",
  warningSurface: "#241A0A",
  info: "#4B8BF5",
  infoSurface: "#0D1728",

  // ── Cor secundária ────────────────────────────────────
  /** Roxo para funcionalidades IA e elementos secundários */
  secondary: "#7C3AED",
  /** Superfície translúcida da cor primária (badges, chips) */
  primarySurface: "rgba(194, 105, 122, 0.12)",

  // ── Utilitários ───────────────────────────────────────
  /** Preto puro para overlays e scrims */
  overlay: "rgba(0, 0, 0, 0.72)",
  /** Branco com baixa opacidade para divisores */
  divider: "rgba(255, 255, 255, 0.07)",
  transparent: "transparent",
} as const;

// ─────────────────────────────────────────────────────────
//  Gradientes prontos para uso
// ─────────────────────────────────────────────────────────
export const GRADIENTS = {
  /** Gradiente primário para botões CTA */
  primary: ["#C2697A", "#A04F5E"] as const,
  /** Gradiente para banners e hero sections */
  hero: ["#1A1A20", "#0E0E12"] as const,
  /** Glow sutil de fundo em cards destacados */
  glow: ["rgba(194,105,122,0.14)", "rgba(194,105,122,0)"] as const,
  /** Scrim de legibilidade sobre fotos (usar com locations SCRIM_LOCATIONS) */
  scrim: [
    "transparent",
    "rgba(0,0,0,0.12)",
    "rgba(0,0,0,0.42)",
    "rgba(0,0,0,0.72)",
    "rgba(0,0,0,0.92)",
  ] as const,
  /** Fundo do momento de match — vinho profundo → quase preto */
  match: ["#2A1218", "#14090C", "#0E0E12"] as const,
} as const;

/** Paradas do gradiente scrim (de cima para baixo do trecho) */
export const SCRIM_LOCATIONS = [0, 0.25, 0.5, 0.75, 1] as const;

// ─────────────────────────────────────────────────────────
//  Tamanhos e espaçamentos
// ─────────────────────────────────────────────────────────
export const SIZES = {
  // Border radius
  radius: {
    xs:   4,
    sm:   8,
    md:   12,
    lg:   16,
    xl:   24,
    xxl:  32,
    full: 9999,
  },

  // Padding e margens
  padding: {
    xs:  4,
    sm:  8,
    md:  16,
    lg:  24,
    xl:  32,
    xxl: 48,
  },

  // Gap (Flexbox / Grid)
  gap: {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 24,
  },

  // Alturas de componentes
  component: {
    buttonSm:  36,
    button:    52,
    buttonLg:  60,
    input:     52,
    tabBar:    64,
    headerBar: 56,
    avatarSm:  36,
    avatar:    56,
    avatarLg:  80,
    avatarXl:  120,
    card:      220,
  },

  // Tipografia
  font: {
    xs:      11,
    sm:      13,
    md:      15,
    lg:      17,
    xl:      20,
    xxl:     24,
    display: 32,
    hero:    40,
  },

  // Elevação / sombra (para Android)
  elevation: {
    none: 0,
    sm:   2,
    md:   6,
    lg:   12,
    xl:   20,
  },

  // Ícones
  icon: {
    sm: 16,
    md: 22,
    lg: 28,
    xl: 36,
  },
} as const;

// ─────────────────────────────────────────────────────────
//  Tipografia — pesos e famílias
// ─────────────────────────────────────────────────────────
/**
 * Famílias carregadas em app/_layout.tsx via expo-font.
 * display  = Fraunces (serifa editorial — títulos, nomes, momentos de marca)
 * sans     = Inter (UI, corpo, labels)
 * IMPORTANTE: ao usar family, NÃO combinar com fontWeight — no Android
 * o peso é ignorado em fonte custom; cada peso é uma família própria.
 */
export const FONTS = {
  display:          "Fraunces_600SemiBold",
  displayBold:      "Fraunces_700Bold",
  displayBlack:     "Fraunces_900Black",
  displayItalic:    "Fraunces_600SemiBold_Italic",
  sans:             "Inter_400Regular",
  sansMedium:       "Inter_500Medium",
  sansSemiBold:     "Inter_600SemiBold",
  sansBold:         "Inter_700Bold",
  sansExtraBold:    "Inter_800ExtraBold",
} as const;

export const TYPOGRAPHY = {
  weight: {
    regular:   "400" as const,
    medium:    "500" as const,
    semiBold:  "600" as const,
    bold:      "700" as const,
    extraBold: "800" as const,
  },
  family: FONTS,
  lineHeight: {
    tight:   1.2,
    normal:  1.5,
    relaxed: 1.75,
  },
  letterSpacing: {
    tight:  -0.5,
    normal:  0,
    wide:    0.5,
    wider:   1.2,
  },
} as const;

// ─────────────────────────────────────────────────────────
//  Animações
// ─────────────────────────────────────────────────────────
export const ANIMATION = {
  durationFast:   150,
  durationNormal: 300,
  durationSlow:   500,
} as const;

// ─────────────────────────────────────────────────────────
//  Re-export conveniente
// ─────────────────────────────────────────────────────────
const theme = {
  COLORS,
  GRADIENTS,
  SIZES,
  TYPOGRAPHY,
  ANIMATION,
} as const;

export default theme;
