/**
 * aiSuggestions.ts — Ice-breakers + Quick replies por persona
 *
 * Sugestões pré-programadas (princípio Lulu/UX innovation rule do Rafa)
 * que ajudam a quebrar o gelo no chat com cada arquétipo de IA.
 *
 * SLUGS:
 *  • a01 "A Conquista"  — fria→quente em 4 níveis, monossilábica no início
 *  • a02 "A Parceira"   — acolhedora, amigo(a), conselheira
 *  • a03 "A Ousada"     — provocante, dirty talk leve, irreverente
 *
 * Cada conjunto tem 6 sugestões — o front sorteia 3 aleatórias.
 */

export type PersonaSlug = "a01" | "a02" | "a03" | string;

// ─── Ice-breakers (empty state, primeira mensagem) ──────────────
//
// Devem ser respostas que JOGAM o user pra dentro da vibe da persona.
// Pra a01 (difícil) — algo que pode soar mediano de propósito.
// Pra a02 (amiga) — algo vulnerável/honesto.
// Pra a03 (ousada) — algo provocante.

export const ICE_BREAKERS: Record<string, string[]> = {
  a01: [
    "Oi.",
    "Beleza? Tudo certo aí?",
    "Confessa: tu nem tinha reparado em mim.",
    "Achei tua vibe interessante. E aí?",
    "Vou ser direto(a): por que eu deveria responder?",
    "Conta uma coisa de ti que ninguém esperaria.",
  ],
  a02: [
    "Oi! Conta como tá sendo a semana.",
    "Cara, vou desabafar contigo, posso?",
    "Tô precisando de um conselho rápido…",
    "Me ajuda a decidir uma coisa?",
    "Como você lida quando rola match e a pessoa some?",
    "Tô chegando de um date meio estranho. Quer ouvir?",
  ],
  a03: [
    "Oi gostoso(a). Tava te esperando.",
    "Confessa: tu não tem coragem de me dizer o que tá pensando.",
    "Me provoca alguma coisa que valha a pena.",
    "Tô com um humor perigoso hoje. Cuidado.",
    "Quer me fazer rir ou me fazer pensar?",
    "Vou te avisando: não sou fácil, mas se for bom, vale.",
  ],
};

// Default fallback caso a persona não tenha sugestões mapeadas
const DEFAULT_ICE_BREAKERS = [
  "Oi! Conta um pouco de você.",
  "Manda um papo pra começar.",
  "O que tá rolando aí?",
];

// ─── Quick replies (depois de cada mensagem da IA) ──────────────
//
// Apenas 3 réplicas curtas que o user pode tocar pra responder rápido.
// O front escolhe 3 do bucket da persona aleatoriamente.

export const QUICK_REPLIES: Record<string, string[]> = {
  a01: [
    "Conta mais.",
    "Hmm, interessante.",
    "Tô curioso(a).",
    "Por que tu acha isso?",
    "Sério mesmo?",
    "Ok, me provoca de volta.",
    "E aí, tá esperando o quê?",
    "Tu é difícil mesmo, hein.",
  ],
  a02: [
    "Pode falar, tô ouvindo.",
    "Bom ponto.",
    "Concordo total.",
    "Me ajuda a entender.",
    "Tô precisando dessa.",
    "Sério, valeu.",
    "Como faço pra mudar isso?",
    "Conta mais.",
  ],
  a03: [
    "Adorei essa.",
    "Para de provocar 😏",
    "Eu topo o desafio.",
    "Continua...",
    "Tô gostando do rumo.",
    "Me surpreende.",
    "Tu é fogo.",
    "Vem, vamos ver onde vai parar.",
  ],
};

const DEFAULT_QUICK_REPLIES = [
  "Conta mais.",
  "Hmm.",
  "Interessante.",
];

// ─── Helpers ────────────────────────────────────────────────────

function shuffleAndPick<T>(list: T[], n: number): T[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, n);
}

export function getIceBreakers(slug: PersonaSlug, count = 3): string[] {
  const bucket = ICE_BREAKERS[slug] ?? DEFAULT_ICE_BREAKERS;
  return shuffleAndPick(bucket, count);
}

export function getQuickReplies(slug: PersonaSlug, count = 3): string[] {
  const bucket = QUICK_REPLIES[slug] ?? DEFAULT_QUICK_REPLIES;
  return shuffleAndPick(bucket, count);
}
