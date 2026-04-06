// Opções de preenchimento do perfil — labels em PT-BR

export const EDUCATION_OPTIONS = [
  { value: "ensino_medio", label: "Ensino Médio" },
  { value: "superior_incompleto", label: "Superior Incompleto" },
  { value: "superior", label: "Superior Completo" },
  { value: "pos_graduacao", label: "Pós-Graduação" },
  { value: "mestrado", label: "Mestrado" },
  { value: "doutorado", label: "Doutorado" },
];

export const LOOKING_FOR_OPTIONS = [
  { value: "serious", label: "Algo sério" },
  { value: "casual", label: "Casual" },
  { value: "friendship", label: "Amizade" },
  { value: "not_sure", label: "Ainda não sei" },
];

export const ZODIAC_OPTIONS = [
  { value: "aries", label: "Áries" },
  { value: "touro", label: "Touro" },
  { value: "gemeos", label: "Gêmeos" },
  { value: "cancer", label: "Câncer" },
  { value: "leao", label: "Leão" },
  { value: "virgem", label: "Virgem" },
  { value: "libra", label: "Libra" },
  { value: "escorpiao", label: "Escorpião" },
  { value: "sagitario", label: "Sagitário" },
  { value: "capricornio", label: "Capricórnio" },
  { value: "aquario", label: "Aquário" },
  { value: "peixes", label: "Peixes" },
];

export const SMOKING_OPTIONS = [
  { value: "never", label: "Nunca" },
  { value: "sometimes", label: "Às vezes" },
  { value: "often", label: "Frequentemente" },
];

export const DRINKING_OPTIONS = [
  { value: "never", label: "Nunca" },
  { value: "socially", label: "Socialmente" },
  { value: "often", label: "Frequentemente" },
];

export const EXERCISE_OPTIONS = [
  { value: "never", label: "Nunca" },
  { value: "sometimes", label: "Às vezes" },
  { value: "regularly", label: "Regularmente" },
  { value: "daily", label: "Todo dia" },
];

export const PETS_OPTIONS = [
  { value: "dog", label: "Cachorro" },
  { value: "cat", label: "Gato" },
  { value: "both", label: "Ambos" },
  { value: "other", label: "Outro" },
  { value: "none", label: "Nenhum" },
];

export const KIDS_OPTIONS = [
  { value: "have_want_more", label: "Tenho e quero mais" },
  { value: "have_done", label: "Tenho e não quero mais" },
  { value: "want", label: "Não tenho, quero" },
  { value: "dont_want", label: "Não quero" },
  { value: "maybe", label: "Talvez um dia" },
];

export const INTEREST_TAGS = [
  "Música", "Viagem", "Esportes", "Cinema", "Gastronomia",
  "Fotografia", "Leitura", "Games", "Yoga", "Dança",
  "Natureza", "Praia", "Festas", "Café", "Vinho",
  "Cerveja", "Corrida", "Musculação", "Crossfit", "Artes",
  "Tecnologia", "Empreendedorismo", "Pets", "Voluntariado", "Meditação",
  "Séries", "Anime", "K-pop", "Sertanejo", "Funk",
  "Rock", "MPB", "Pagode", "Teatro", "Stand-up",
];

export const LANGUAGE_TAGS = [
  "Português", "Inglês", "Espanhol", "Francês", "Italiano",
  "Alemão", "Japonês", "Coreano", "Mandarim", "Libras",
];

export const PROMPT_SUGGESTIONS = [
  "Meu date ideal é...",
  "Me conquista quem...",
  "Um talento inútil que tenho é...",
  "Meu domingo perfeito é...",
  "Não vivo sem...",
  "O caminho pro meu coração é...",
  "Minha opinião mais polêmica é...",
  "Sou nerd de...",
  "Se eu pudesse jantar com alguém seria...",
  "A música que define minha vida é...",
  "Meu medo mais irracional é...",
  "Duas verdades e uma mentira...",
  "Me faz rir quem...",
  "Minha melhor história de viagem é...",
  "Namorar comigo é tipo...",
];

// Calcula o percentual de preenchimento do perfil
export function calculateProfileCompletion(profile: any): number {
  const fields = [
    // Básico (30%) — 4 campos, 7.5% cada
    { key: "name", weight: 7.5 },
    { key: "bio", weight: 7.5 },
    { key: "gender", weight: 7.5 },
    { key: "preference", weight: 7.5 },
    // Intermediário (40%) — 7 campos, ~5.7% cada
    { key: "birthday", weight: 5.7 },
    { key: "has_photo", weight: 5.7 },
    { key: "height_cm", weight: 5.7 },
    { key: "city", weight: 5.7 },
    { key: "job_title", weight: 5.7 },
    { key: "education", weight: 5.7 },
    { key: "looking_for", weight: 5.9 },
    // Completo (30%) — 10 campos, 3% cada
    { key: "zodiac", weight: 3 },
    { key: "smoking", weight: 3 },
    { key: "drinking", weight: 3 },
    { key: "exercise", weight: 3 },
    { key: "pets", weight: 3 },
    { key: "kids", weight: 3 },
    { key: "languages", weight: 3 },
    { key: "interests", weight: 3 },
    { key: "prompt1_answer", weight: 3 },
    { key: "prompt2_answer", weight: 3 },
  ];

  let total = 0;
  for (const f of fields) {
    const val = profile[f.key];
    if (val !== null && val !== undefined && val !== "" && val !== false) {
      if (Array.isArray(val) && val.length === 0) continue;
      total += f.weight;
    }
  }

  return Math.min(100, Math.round(total));
}
