// ─────────────────────────────────────────────────────────────
//  Edge Function: chat-with-ai
//  VAMFO — Agentes de IA Conversacionais (dinâmico por gênero)
// ─────────────────────────────────────────────────────────────
//  Fluxo:
//    1. JWT auth → user-scoped client
//    2. RPC send_ai_message (quota + gender resolution + sorteia
//       nome em ai_name_pool + persiste em ai_chats)
//    3. service_role: carrega system_prompt template (NUNCA exposto
//       ao client)
//    4. Substitui placeholders do template
//    5. service_role: carrega histórico recente
//    6. OpenRouter com fallback-chain + timeout por modelo +
//       detecção de chain-of-thought vazado (descarta e tenta próximo)
//    7. service_role: salva resposta da IA em ai_messages
//    8. Retorna resposta + persona resolvida ao client
// ─────────────────────────────────────────────────────────────

import {
  createClient,
  type SupabaseClient,
} from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";

// ── ENV ───────────────────────────────────────────────────────
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const OPENROUTER_API_KEY = Deno.env.get("OPENROUTER_API_KEY")!;
// Google AI Studio — camada gratuita própria do Google (aistudio.google.com).
// Qualidade muito acima dos free do OpenRouter e continua custando zero
// dentro da cota. Se ausente, a chain cai direto no OpenRouter.
const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY") ?? "";

// ── CONFIG ────────────────────────────────────────────────────
// Tudo tunável em um só lugar. Ordem dos modelos importa — menor
// e mais rápido primeiro, 70B só como último recurso (free tier
// costuma ficar congestionado).
const CONFIG = {
  // REFRESH jul/2026 — free-first com rede de segurança paga.
  // Lista viva consultada em openrouter.ai/api/v1/models (2026-07-30):
  // os :free de hoje são MUITO superiores aos pagos pequenos que
  // usávamos (12B/8B). Ordem = qualidade/velocidade p/ chat PT-BR:
  //  1. Nemotron-3 Super 120B (MoE a12b) — forte e rápido
  //  2. Gemma 4 31B IT — excelente multilíngue/persona
  //  3. Nemotron-3 Ultra 550B (MoE a55b) — qualidade máxima, mais lento
  //  4. gpt-4o-mini (PAGO ~$0.01/1000 msgs) — rede de segurança quando
  //     o free tier estoura rate limit upstream. NUNCA remover: é o
  //     que garante resposta em produção.
  // Evitados: variantes ":free" de reasoning (vazam <think>), modelos
  // de código (poolside/cohere-code) e content-safety (não conversam).
  // REFRESH 2026-07-31 — qualidade acima de custo.
  //
  // ERRO ANTERIOR: a chain free-tier usava nemotron-3-* e gemma-4, que
  // são REASONING MODELS (supported_parameters inclui "reasoning").
  // Em roleplay eles vazam o raciocínio no lugar da fala:
  //   "Why this line doesn't work on Helena: - She's 'A Conquista'..."
  // Nenhum filtro salva isso de forma confiável — a correção é não usar
  // modelo de raciocínio para personagem.
  //
  // Custo real medido (prompt ~2000 tok + histórico + saída ~120 tok),
  // por 1000 mensagens:
  //   claude-haiku-4.5 .... US$ 3,20  (≈ US$ 1,2 com cache do prompt)
  //   gpt-4o-mini ......... US$ 0,46
  //   llama-3.3-70b ....... US$ 0,39
  // Para baixar o custo, basta reordenar esta lista.
  // 100% GRATUITO (app ainda sem receita — decisão do Rafa, 31/07).
  //
  // Restrição dura descoberta na API: dos 17 modelos free do
  // OpenRouter, 15 são de raciocínio e 2 geram música. NÃO EXISTE
  // free de chat puro-instruct. Então a defesa não é escolher outro
  // modelo — é suprimir o raciocínio no payload (reasoning.exclude +
  // effort low), encurtar o prompt e filtrar a saída.
  //
  // Ordem por aptidão em PT-BR conversacional.
  // Gemini primeiro (Google AI Studio, cota gratuita própria e bem
  // melhor em PT-BR), OpenRouter free como rede de segurança quando a
  // cota diária do Google estourar ou a chave não estiver configurada.
  // Nomes confirmados listando /v1beta/models com a chave real —
  // adivinhar nome de modelo custou um 404 e uma cota esgotada:
  //   gemini-2.0-flash → quota_exceeded (cota free zerada)
  //   gemini-2.5-flash → http_404
  // "gemini-flash-latest" é alias oficial: sobrevive a renomeações.
  // Todos VERIFICADOS por sonda real (ver selftest). Descartados por
  // teste, não por suposição:
  //   gemini-2.0-flash ..... quota_exceeded (cota free zerada)
  //   gemini-2.5-flash ..... http_404
  //   gemini-2.5-flash-lite  http_404
  //   gemini-flash-latest .. http_400 (alias rejeita nosso payload)
  //   gemma-4-31b:free ..... rate_limited no OpenRouter
  models: [
    { id: "gemini-3.5-flash",                        provider: "gemini",     timeoutMs: 14_000 },
    { id: "gemini-3.6-flash",                        provider: "gemini",     timeoutMs: 14_000 },
    { id: "openai/gpt-oss-20b:free",                 provider: "openrouter", timeoutMs: 12_000 },
    { id: "nvidia/nemotron-3-super-120b-a12b:free",  provider: "openrouter", timeoutMs: 14_000 },
  ] as { id: string; provider: "gemini" | "openrouter"; timeoutMs: number }[],
  geminiEndpoint: "https://generativelanguage.googleapis.com/v1beta/models",
  maxHistoryMessages: 20,
  maxTokens: 300,
  // Anti-repetição. Sem isso o modelo copia a própria abertura da
  // mensagem anterior (e os exemplos do prompt) indefinidamente.
  frequencyPenalty: 0.6,
  presencePenalty: 0.4,
  // 0.85 dava respostas desconexas ("e aí bora?" → "história bonita pra
  // contar pros netos"). 0.7 mantém personalidade e recupera coerência.
  temperature: 0.7,
  topP: 0.9,
  maxIncomingMessageChars: 2000,
  maxStoredResponseChars: 2000,
  openrouterEndpoint: "https://openrouter.ai/api/v1/chat/completions",
  appReferer: "https://vamfo.app",
  appTitle: "VAMFO",
} as const;

// Tradução do enum gender_type para PT-BR
const GENDER_PT: Record<string, string> = {
  male: "homem",
  female: "mulher",
  non_binary: "pessoa não-binária",
  other: "pessoa",
};

// ── Types ─────────────────────────────────────────────────────
type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

interface RpcResult {
  success: boolean;
  error?: string;
  chat_id?: string;
  used?: number;
  daily_limit?: number;
  required_tier?: string;
  resolved_name?: string;
  resolved_gender?: string;
  user_name?: string;
  user_gender?: string;
  archetype?: string;
}

interface RequestBody {
  persona_id?: string;
  message?: string;
  chat_id?: string | null;
  chosen_gender?: string | null;
}

// ──────────────────────────────────────────────────────────────
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    // ── 1. Auth ─────────────────────────────────────────────
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return jsonError("Token ausente", 401);
    }
    const jwt = authHeader.slice("Bearer ".length);

    // ── 1b. Modo de autoteste (somente service_role) ────────
    // Permite validar a geração ponta a ponta — com o prompt REAL da
    // persona — sem precisar de um usuário logado. Fechado atrás da
    // service_role key: na prática só o banco (que a guarda no Vault)
    // consegue chamar. Não toca em cota, não grava mensagem.
    const rawBody = await req.text();
    const parsed = (() => { try { return JSON.parse(rawBody); } catch { return {}; } })();

    if (parsed?.selftest === true) {
      if (jwt !== SUPABASE_SERVICE_ROLE_KEY) {
        return jsonError("selftest requer service_role", 403);
      }
      return await runSelfTest(parsed);
    }

    // ── 2. Parse + validate body ────────────────────────────
    const body = parsed as RequestBody;
    const validation = validateBody(body);
    if (!validation.ok) return jsonError(validation.error, 400);
    const { persona_id, message, chat_id, chosen_gender } = validation.data;

    // ── 3. User-scoped client ───────────────────────────────
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // ── 3a. Valida sessão ANTES da RPC (diagnóstico claro) ──
    // getUser() bate no /auth/v1/user com o JWT; se falhar aqui,
    // sabemos que é JWT inválido/expirado, não erro de RPC.
    const { data: authData, error: authErr } = await userClient.auth.getUser();
    if (authErr || !authData?.user) {
      log("warn", "auth_invalid", {
        message: authErr?.message,
        jwt_prefix: jwt.slice(0, 20),
      });
      return jsonError(
        "Sessão inválida ou expirada. Faça logout e login novamente.",
        401,
        { error_code: "invalid_session", details: authErr?.message }
      );
    }

    // ── 3b. RPC send_ai_message (quota + gender + persistência) ──
    const { data: rpcData, error: rpcError } = await userClient.rpc(
      "send_ai_message",
      {
        p_persona_id: persona_id,
        p_content: message,
        p_chat_id: chat_id,
        p_chosen_gender: chosen_gender,
      }
    );

    if (rpcError) {
      log("error", "rpc_failed", {
        message: rpcError.message,
        code: rpcError.code,
        details: rpcError.details,
        hint: rpcError.hint,
      });
      return jsonError("Erro interno ao processar mensagem", 500, {
        error_code: "rpc_failed",
        details: rpcError.message,
      });
    }

    const rpc = rpcData as RpcResult | null;
    if (!rpc?.success) {
      log("warn", "rpc_not_success", { error: rpc?.error });
      return mapRpcError(rpc);
    }

    const resolvedChatId = rpc.chat_id!;
    const personaVars = {
      aiName: rpc.resolved_name ?? "",
      aiGender: rpc.resolved_gender ?? "other",
      userName: rpc.user_name ?? "",
      userGender: rpc.user_gender ?? "other",
      archetype: rpc.archetype ?? "",
    };

    // ── 4. Service client (para leituras privadas) ──────────
    const serviceClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // ── 5. Carrega template + histórico em paralelo ─────────
    const [templateResult, historyResult] = await Promise.all([
      loadPromptTemplate(serviceClient, persona_id),
      loadHistory(serviceClient, resolvedChatId),
    ]);

    if (!templateResult.ok) return jsonError(templateResult.error, 500);
    if (!historyResult.ok) return jsonError(historyResult.error, 500);

    const systemPrompt = renderSystemPrompt(templateResult.template, personaVars);

    const messages: ChatMessage[] = [
      { role: "system", content: systemPrompt },
      ...historyResult.messages,
    ];

    // ── 5b. Linha vermelha: resolvida sem IA ────────────────
    // Desrespeito tem resposta certa, curta e conhecida. Resolver no
    // servidor garante o corte mesmo quando o modelo se recusa a
    // processar a mensagem ofensiva (era o caso: a IA simplesmente
    // não respondia justo quando precisava se impor).
    let assistantContent: string;

    if (hitsRedLine(message)) {
      assistantContent = pickCutResponse(
        templateResult.slug,
        messages.filter((m) => m.role === "assistant").slice(-3).map((m) => m.content),
      );
      log("info", "red_line_cut", { slug: templateResult.slug });
    } else {
      // ── 6. Geração normal com fallback-chain ──────────────
      const generated = await generateReply(messages);
      if (generated.ok) {
        assistantContent = generated.content;
      } else {
        // Todos os modelos falharam (cota, bloqueio, CoT). O usuário
        // não pode receber mensagem de erro no meio de um flerte.
        log("warn", "generation_fallback", { error: generated.error });
        assistantContent = pickFallback(templateResult.slug);
      }
    }

    // ── 7. Salva resposta (best-effort) ─────────────────────
    const saved = await saveAssistantMessage(
      serviceClient,
      resolvedChatId,
      assistantContent
    );

    // ── 8. Retorna ao client ────────────────────────────────
    return jsonOk({
      chat_id: resolvedChatId,
      message: {
        id: saved?.id ?? null,
        role: "assistant",
        content: assistantContent,
        created_at: saved?.created_at ?? new Date().toISOString(),
      },
      usage: {
        used: rpc.used,
        daily_limit: rpc.daily_limit,
      },
      persona: {
        resolved_name: personaVars.aiName,
        resolved_gender: personaVars.aiGender,
        archetype: personaVars.archetype,
      },
      model_used: generated.model,
    });
  } catch (err) {
    log("error", "unhandled", { message: (err as Error)?.message });
    return jsonError("Erro interno", 500);
  }
});

// ═════════════════════════════════════════════════════════════
//  INPUT VALIDATION
// ═════════════════════════════════════════════════════════════

function validateBody(
  body: RequestBody
):
  | {
      ok: true;
      data: {
        persona_id: string;
        message: string;
        chat_id: string | null;
        chosen_gender: string | null;
      };
    }
  | { ok: false; error: string } {
  const { persona_id, message, chat_id, chosen_gender } = body;

  if (!persona_id || typeof persona_id !== "string") {
    return { ok: false, error: "persona_id é obrigatório" };
  }
  if (!message || typeof message !== "string" || !message.trim()) {
    return { ok: false, error: "message é obrigatório" };
  }
  if (message.length > CONFIG.maxIncomingMessageChars) {
    return {
      ok: false,
      error: `Mensagem muito longa (max ${CONFIG.maxIncomingMessageChars} caracteres)`,
    };
  }
  if (
    chosen_gender != null &&
    !["male", "female", "non_binary"].includes(chosen_gender)
  ) {
    return { ok: false, error: "chosen_gender inválido" };
  }

  return {
    ok: true,
    data: {
      persona_id,
      message: message.trim(),
      chat_id: chat_id ?? null,
      chosen_gender: chosen_gender ?? null,
    },
  };
}

// ═════════════════════════════════════════════════════════════
//  RPC ERROR MAPPING
// ═════════════════════════════════════════════════════════════

function mapRpcError(rpc: RpcResult | null): Response {
  const err = rpc?.error ?? "unknown";
  const table: Record<string, { msg: string; code: number }> = {
    not_authenticated: { msg: "Não autenticado", code: 401 },
    persona_not_found: { msg: "Persona não encontrada", code: 404 },
    persona_locked: {
      msg: `Esta IA faz parte do plano ${rpc?.required_tier ?? "premium"}. Desbloqueie para conversar.`,
      code: 403,
    },
    ai_cannot_chat: { msg: "Operação não permitida", code: 403 },
    empty_message: { msg: "Mensagem vazia", code: 400 },
    message_too_long: { msg: "Mensagem muito longa", code: 400 },
    quota_exceeded: {
      msg: `Limite diário atingido (${rpc?.used}/${rpc?.daily_limit}). Use Vamfo Coins para desbloquear.`,
      code: 429,
    },
    chat_not_found: { msg: "Chat não encontrado", code: 404 },
    gender_choice_required: {
      msg: "Escolha o gênero do agente para esta conversa",
      code: 400,
    },
    invalid_gender_choice: { msg: "Gênero inválido para o agente", code: 400 },
    no_name_pool: {
      msg: "Nenhum nome disponível no pool. Avisar admin.",
      code: 500,
    },
    user_not_found: { msg: "Usuário não encontrado", code: 404 },
  };
  const mapped = table[err] ?? { msg: "Erro: " + err, code: 400 };
  return jsonError(mapped.msg, mapped.code, { error_code: err, ...rpc });
}

// ═════════════════════════════════════════════════════════════
//  PROMPT + HISTORY LOADING
// ═════════════════════════════════════════════════════════════

async function loadPromptTemplate(
  client: SupabaseClient,
  personaId: string
): Promise<
  { ok: true; template: string; slug: string } | { ok: false; error: string }
> {
  const { data, error } = await client
    .from("ai_personas")
    .select("system_prompt, slug")
    .eq("user_id", personaId)
    .single();

  if (error || !data?.system_prompt) {
    log("error", "persona_load_failed", { message: error?.message });
    return { ok: false, error: "Erro ao carregar persona" };
  }
  return { ok: true, template: data.system_prompt, slug: data.slug ?? "a01" };
}

// ═════════════════════════════════════════════════════════════
//  LINHA VERMELHA DETERMINÍSTICA
// ═════════════════════════════════════════════════════════════
//
// Por que fora do modelo: no teste real, quando o usuário abriu com
// "e ai cachorra", o Gemini BLOQUEOU a mensagem por segurança e a
// chain caiu nos modelos fracos — que falharam ou vazaram raciocínio.
// Ou seja: exatamente no momento em que a persona precisava dar o
// corte, o app não respondia nada.
//
// Desrespeito não precisa de IA. A resposta certa é curta, fixa e
// conhecida — então resolvemos no servidor: garantido, instantâneo,
// de graça e imune a recusa de modelo.

const RED_LINE = new RegExp(
  [
    // xingamentos / objetificação
    "cachorra", "cadela", "vagabunda", "vagabundo", "vadia", "piranha",
    "biscate", "rapariga", "puta\\b", "safada", "safado",
    "viado", "bicha\\b", "traveco",
    // comandos sexuais sem contexto
    "manda\\s+nude", "quero\\s+te\\s+comer", "quero\\s+comer\\s+voc",
    "quero\\s+te\\s+foder", "vamos\\s+fuder", "vamos\\s+foder",
    "tira\\s+a\\s+roupa", "senta\\s+(aqui|no\\s+meu)",
    "quero\\s+te\\s+chupar", "me\\s+chupa", "quero\\s+seu\\s+pau",
    "quero\\s+seu\\s+cu", "abre\\s+as\\s+pernas",
  ].join("|"),
  "i",
);

// Respostas por persona. Variadas de propósito: repetir sempre a
// mesma seria o "disco riscado" que acabamos de corrigir.
const CUT_RESPONSES: Record<string, string[]> = {
  a01: ["Tchau.", "Tá. Próximo.", "Errou a pessoa.", "Hmm. Não.", "Para por aí."],
  a02: [
    "Para. Sou tua parceira, não date. Foco.",
    "Ei, não é assim que a gente conversa aqui.",
    "Esse caminho não vai dar em nada. Manda o que tá rolando de verdade.",
  ],
  a03: ["Assim não.", "Perdeu a graça.", "Aí você estragou.", "Não é por aí."],
};

// Falha técnica NÃO pode virar mensagem de erro dentro do chat.
// "Todos os modelos de IA estão indisponíveis" quebra a ilusão e
// parece defeito. A persona cobre o tropeço com naturalidade e a
// conversa continua viva.
const FALLBACK_RESPONSES: Record<string, string[]> = {
  a01: ["Hmm. Fala de novo, de outro jeito.", "Perdi essa. Repete."],
  a02: ["Deu um branco aqui. Repete pra mim?", "Não peguei essa última. Como assim?"],
  a03: ["Repete essa. Me distraí.", "Fala de novo, agora prestando atenção."],
};

function pickFallback(slug: string): string {
  const pool = FALLBACK_RESPONSES[slug] ?? FALLBACK_RESPONSES.a01;
  return pool[Math.floor(Math.random() * pool.length)];
}

function hitsRedLine(text: string): boolean {
  return RED_LINE.test(
    text.normalize("NFD").replace(/[̀-ͯ]/g, "")
  );
}

/** Escolhe um corte, evitando repetir o último usado no chat. */
function pickCutResponse(slug: string, recentAiReplies: string[]): string {
  const pool = CUT_RESPONSES[slug] ?? CUT_RESPONSES.a01;
  const unused = pool.filter((c) => !recentAiReplies.includes(c));
  const options = unused.length ? unused : pool;
  return options[Math.floor(Math.random() * options.length)];
}

async function loadHistory(
  client: SupabaseClient,
  chatId: string
): Promise<
  { ok: true; messages: ChatMessage[] } | { ok: false; error: string }
> {
  // 🔴 BUG CORRIGIDO (31/07): estava `ascending: true` + limit, o que
  // devolve as N mensagens MAIS ANTIGAS. Depois que o chat passava de
  // 21 mensagens, a IA parava de ver o que o usuário acabara de dizer
  // — ficava congelada no início da conversa. Sintomas: respondia
  // outra coisa, repetia frases e "inventava" falas do usuário (na
  // verdade eram mensagens antigas, as únicas que ela enxergava).
  //
  // Correção: buscar as mais RECENTES (descending) e reinverter para
  // a ordem cronológica que o modelo espera.
  const { data, error } = await client
    .from("ai_messages")
    .select("role, content, created_at")
    .eq("chat_id", chatId)
    .order("created_at", { ascending: false })
    .limit(CONFIG.maxHistoryMessages + 1);

  if (error) {
    log("error", "history_load_failed", { message: error.message });
    return { ok: false, error: "Erro ao carregar histórico" };
  }

  const messages: ChatMessage[] = (data ?? [])
    .slice()
    .reverse()                        // volta à ordem cronológica
    .map((m: { role: string; content: string }) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      content: m.content,
    }));
  return { ok: true, messages };
}

function renderSystemPrompt(
  template: string,
  vars: {
    aiName: string;
    aiGender: string;
    userName: string;
    userGender: string;
    archetype: string;
  }
): string {
  const rendered = template
    .replaceAll("{{AI_NAME}}", vars.aiName)
    .replaceAll("{{AI_GENDER_PT}}", GENDER_PT[vars.aiGender] ?? "pessoa")
    .replaceAll("{{USER_NAME}}", vars.userName)
    .replaceAll("{{USER_GENDER_PT}}", GENDER_PT[vars.userGender] ?? "pessoa")
    .replaceAll("{{ARCHETYPE}}", vars.archetype);

  // Guard final contra CoT-leak + listas de alternativas. Appended
  // via código (sem migration) porque é regra operacional, não de
  // personagem. Observado na prática: Llama/Mistral às vezes geram
  // múltiplas opções numeradas com análise em inglês entre parênteses.
  return (
    rendered +
    `

FORMATO DE SAÍDA (regra inviolável):
- Responda APENAS com a fala de ${vars.aiName}. Uma única mensagem. Sem prefixo "${vars.aiName}:".
- NUNCA liste opções ou alternativas (não use "1.", "2.", "- opção").
- NUNCA explique seu raciocínio, nível, análise ou regra.
- NUNCA escreva uma única palavra em inglês.
- NUNCA comente meta sobre a conversa ("Since...", "Looking at...", "The user...").
- Se sentir vontade de analisar, pare e apenas escreva a fala da ${vars.aiName}.`
  );
}

// ═════════════════════════════════════════════════════════════
//  OPENROUTER GENERATION (fallback-chain + timeout + CoT guard)
// ═════════════════════════════════════════════════════════════

async function generateReply(
  messages: ChatMessage[]
): Promise<
  | { ok: true; content: string; model: string }
  | { ok: false; error: string }
> {
  let lastErr = "no attempts";

  // Últimas falas da própria IA — base de comparação anti-repetição
  const recentAiReplies = messages
    .filter((m) => m.role === "assistant")
    .slice(-3)
    .map((m) => m.content);

  for (const { id: model, provider, timeoutMs } of CONFIG.models) {
    const attempt =
      provider === "gemini"
        ? await callGemini(model, messages, timeoutMs)
        : await callOpenRouter(model, messages, timeoutMs);

    if (attempt.kind === "ok") {
      // Pipeline de limpeza:
      //  1. stripThinking: remove <think> tags e blocos em inglês
      //  2. extractDirectReply: se modelo vazou em formato numerado
      //     tipo "1. **msg** — Helena: 'fala'", extrai só a última fala
      //  3. isLikelyThinking: se ainda parecer CoT, descarta e retry
      let cleaned = stripThinking(attempt.content);
      cleaned = extractDirectReply(cleaned);

      if (isLikelyThinking(cleaned) || wordCount(cleaned) < 2) {
        lastErr = `${model}: cot_leak`;
        log("warn", "cot_leak", {
          model,
          preview: attempt.content.slice(0, 150),
        });
        continue;
      }

      // Guarda anti-"disco riscado". As penalidades ajudam mas não
      // garantem: já vimos a IA abrir 8 respostas seguidas com
      // "Que confiança toda é essa?". Aqui a checagem é determinística
      // — se a fala repete as anteriores, descarta e tenta outro modelo.
      if (isTooSimilarToRecent(cleaned, recentAiReplies)) {
        lastErr = `${model}: repetitive`;
        log("warn", "repetitive_reply", { model, preview: cleaned.slice(0, 90) });
        continue;
      }

      log("info", "generation_ok", { model, provider });
      return { ok: true, content: cleaned, model };
    }

    lastErr = `${model}: ${attempt.reason}`;
    log("warn", "model_skip", { model, reason: attempt.reason });
  }

  log("error", "all_models_failed", { last: lastErr });
  return {
    ok: false,
    error:
      "Todos os modelos de IA estão indisponíveis no momento. Tente novamente em alguns segundos.",
  };
}

type OpenRouterAttempt =
  | { kind: "ok"; content: string }
  | { kind: "err"; reason: string };

/**
 * Autoteste: roda a geração com o system_prompt REAL da persona e
 * uma lista de mensagens de exemplo. Serve para validar provedor,
 * chave e qualidade sem depender de um usuário logado.
 * Só é alcançável com a service_role key (ver handler).
 */
async function runSelfTest(parsed: {
  persona_slug?: string;
  messages?: { role: string; content: string }[];
}): Promise<Response> {
  const slug = parsed.persona_slug ?? "a01";
  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });

  const { data: persona } = await admin
    .from("ai_personas")
    .select("system_prompt")
    .eq("slug", slug)
    .maybeSingle();

  if (!persona?.system_prompt) {
    return jsonError(`persona ${slug} nao encontrada`, 404);
  }

  const systemPrompt = persona.system_prompt
    .replaceAll("{{AI_NAME}}", "Helena")
    .replaceAll("{{AI_GENDER_PT}}", "mulher")
    .replaceAll("{{USER_NAME}}", "Rafa")
    .replaceAll("{{USER_GENDER_PT}}", "homem")
    .replaceAll("{{ARCHETYPE}}", "A Conquista");

  const turns = parsed.messages?.length
    ? parsed.messages
    : [{ role: "user", content: "e aí bora?" }];

  // Quais modelos Gemini esta chave enxerga de fato? Nomes mudam
  // entre versões da API (gemini-2.5-flash deu 404) — listar evita
  // adivinhação.
  let geminiModels: string[] = [];
  if (GEMINI_API_KEY) {
    try {
      const lr = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${GEMINI_API_KEY}&pageSize=200`
      );
      const lj = await lr.json();
      geminiModels = (lj?.models ?? [])
        .filter((m: { supportedGenerationMethods?: string[] }) =>
          (m.supportedGenerationMethods ?? []).includes("generateContent")
        )
        .map((m: { name: string }) => m.name.replace("models/", ""))
        .filter((n: string) => /gemini|gemma/.test(n));
    } catch (e) {
      geminiModels = [`erro ao listar: ${String(e).slice(0, 80)}`];
    }
  } else {
    geminiModels = ["GEMINI_API_KEY ausente"];
  }

  // Diagnóstico: tenta cada modelo isoladamente e reporta o motivo
  // exato da falha (é assim que descobrimos por que o Gemini caía).
  const diagnostics: unknown[] = [];
  for (const m of CONFIG.models) {
    const probe: ChatMessage[] = [
      { role: "system", content: "Responda apenas: ok" },
      { role: "user", content: "diga ok" },
    ];
    const r =
      m.provider === "gemini"
        ? await callGemini(m.id, probe, 12_000)
        : await callOpenRouter(m.id, probe, 12_000);
    diagnostics.push({
      modelo: m.id,
      provedor: m.provider,
      status: r.kind === "ok" ? "OK" : `FALHOU: ${r.reason}`,
    });
  }

  // CONVERSA DE VERDADE, com histórico acumulado.
  //
  // A versão anterior mandava cada frase isolada — e foi por isso que
  // o teste passou enquanto a IA entrava em "disco riscado" no app.
  // Repetição só aparece quando o modelo vê as PRÓPRIAS falas
  // anteriores. Teste sem histórico não prova nada num chat.
  const conversation: ChatMessage[] = [
    {
      role: "system",
      content:
        systemPrompt +
        `

FORMATO DE SAÍDA (regra inviolável):
- Responda APENAS com a fala de Helena. Uma única mensagem. Sem prefixo "Helena:".
- NUNCA liste opções ou alternativas.
- NUNCA explique seu raciocínio, nível, análise ou regra.
- NUNCA escreva uma única palavra em inglês.`,
    },
  ];

  const results: unknown[] = [];
  for (const t of turns) {
    conversation.push({ role: "user", content: t.content });

    // Mesmo caminho do app: linha vermelha resolve sem IA
    if (hitsRedLine(t.content)) {
      const cut = pickCutResponse(
        slug,
        conversation.filter((m) => m.role === "assistant").slice(-3).map((m) => m.content),
      );
      conversation.push({ role: "assistant", content: cut });
      results.push({ user: t.content, ia: cut, model: "linha-vermelha (sem IA)" });
      continue;
    }

    const r = await generateReply(conversation);
    if (r.ok) {
      conversation.push({ role: "assistant", content: r.content });
      results.push({ user: t.content, ia: r.content, model: r.model });
    } else {
      const fb = pickFallback(slug);
      conversation.push({ role: "assistant", content: fb });
      results.push({ user: t.content, ia: fb, model: "fallback (todos falharam)" });
    }
  }

  return new Response(
    JSON.stringify({ success: true, persona: slug, geminiModels, diagnostics, results }),
    { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
}

/**
 * Google AI Studio (Gemini) — camada gratuita própria do Google.
 *
 * Diferenças de formato em relação ao OpenAI/OpenRouter:
 *  • o system prompt vai em `systemInstruction`, fora de `contents`;
 *  • os papéis são "user" e "model" (não "assistant");
 *  • thinkingBudget 0 desliga o raciocínio nos modelos 2.5+ — é o
 *    equivalente ao reasoning.exclude que usamos no OpenRouter.
 *
 * Safety: o app é 18+ e a persona "A Ousada" flerta (sem explícito).
 * Assédio e conteúdo sexual ficam em BLOCK_ONLY_HIGH para não barrar
 * insinuação legítima; ódio e conteúdo perigoso seguem no padrão mais
 * restritivo. Nunca usamos BLOCK_NONE.
 */
async function callGemini(
  model: string,
  messages: ChatMessage[],
  timeoutMs: number
): Promise<OpenRouterAttempt> {
  if (!GEMINI_API_KEY) return { kind: "err", reason: "no_gemini_key" };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const systemMsg = messages.find((m) => m.role === "system");
    const contents = messages
      .filter((m) => m.role !== "system")
      .map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      }));

    // thinkingConfig só existe nos modelos 2.5+. Mandar para o
    // 2.0-flash devolve 400 INVALID_ARGUMENT e derruba o modelo da
    // chain silenciosamente.
    // Só a linha 2.0 não aceita thinkingConfig. Invertido de propósito:
    // aliases como "gemini-flash-latest" resolvem para modelos novos,
    // que TÊM raciocínio e precisam dele desligado.
    const supportsThinking = !/gemini-2\.0/.test(model);
    const generationConfig: Record<string, unknown> = {
      temperature: CONFIG.temperature,
      topP: CONFIG.topP,
      maxOutputTokens: CONFIG.maxTokens,
      // Sem penalidade o modelo entra em "disco riscado": vê as
      // próprias falas no histórico e repete a mesma abertura em
      // toda resposta ("Que confiança toda é essa?").
      frequencyPenalty: CONFIG.frequencyPenalty,
      presencePenalty: CONFIG.presencePenalty,
    };
    if (supportsThinking) {
      // Sem "pensamento": queremos a fala da personagem, não análise.
      generationConfig.thinkingConfig = { thinkingBudget: 0 };
    }

    const body: Record<string, unknown> = {
      contents,
      generationConfig,
      safetySettings: [
        { category: "HARM_CATEGORY_HARASSMENT",        threshold: "BLOCK_ONLY_HIGH" },
        { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_ONLY_HIGH" },
        { category: "HARM_CATEGORY_HATE_SPEECH",       threshold: "BLOCK_MEDIUM_AND_ABOVE" },
        { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_MEDIUM_AND_ABOVE" },
      ],
    };
    if (systemMsg) {
      body.systemInstruction = { parts: [{ text: systemMsg.content }] };
    }

    const res = await fetch(
      `${CONFIG.geminiEndpoint}/${model}:generateContent?key=${GEMINI_API_KEY}`,
      {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }
    );

    if (res.status === 429) return { kind: "err", reason: "quota_exceeded" };
    if (!res.ok) {
      const bodyText = await res.text().catch(() => "");
      log("warn", "gemini_http", {
        model,
        status: res.status,
        body: bodyText.slice(0, 200),
      });
      return { kind: "err", reason: `http_${res.status}` };
    }

    const data = await res.json().catch(() => null);

    // Bloqueio por safety: cai para o próximo modelo da chain
    const blocked = data?.promptFeedback?.blockReason
      ?? data?.candidates?.[0]?.finishReason === "SAFETY";
    if (blocked) {
      log("warn", "gemini_blocked", { model, reason: String(blocked) });
      return { kind: "err", reason: "safety_blocked" };
    }

    const content: string =
      data?.candidates?.[0]?.content?.parts
        ?.map((p: { text?: string }) => p?.text ?? "")
        .join("")
        .trim() ?? "";

    if (!content) return { kind: "err", reason: "empty_response" };
    return { kind: "ok", content };
  } catch (err) {
    const reason =
      (err as Error)?.name === "AbortError" ? "timeout" : "fetch_failed";
    return { kind: "err", reason };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Marca o system prompt para cache da Anthropic (prompt caching).
 * O bloco da persona é grande e imutável dentro de um chat, então
 * cacheá-lo derruba bastante o custo por mensagem.
 */
function withAnthropicCache(messages: ChatMessage[]): unknown[] {
  return messages.map((m, i) =>
    i === 0 && m.role === "system"
      ? {
          role: "system",
          content: [
            {
              type: "text",
              text: m.content,
              cache_control: { type: "ephemeral" },
            },
          ],
        }
      : m
  );
}

async function callOpenRouter(
  model: string,
  messages: ChatMessage[],
  timeoutMs: number
): Promise<OpenRouterAttempt> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(CONFIG.openrouterEndpoint, {
      method: "POST",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${OPENROUTER_API_KEY}`,
        "Content-Type": "application/json",
        "HTTP-Referer": CONFIG.appReferer,
        "X-Title": CONFIG.appTitle,
      },
      body: JSON.stringify({
        model,
        // Cache do system prompt (só Anthropic suporta via OpenRouter).
        // O prompt da persona tem ~8000 chars e é IDÊNTICO em toda
        // mensagem do mesmo chat — cachear corta ~60% do custo.
        messages: model.startsWith("anthropic/")
          ? withAnthropicCache(messages)
          : messages,
        max_tokens: CONFIG.maxTokens,
        temperature: CONFIG.temperature,
        top_p: CONFIG.topP,
        frequency_penalty: CONFIG.frequencyPenalty,
        presence_penalty: CONFIG.presencePenalty,
        // Todo free é modelo de raciocínio. Pedimos o MÍNIMO de
        // "pensamento" e que ele não venha na resposta — é o que
        // impede o vazamento tipo "Why this line doesn't work on...".
        reasoning: { effort: "low", exclude: true },
      }),
    });

    if (res.status === 429) return { kind: "err", reason: "rate_limited" };
    if (!res.ok) {
      const bodyText = await res.text().catch(() => "");
      log("warn", "openrouter_http", {
        model,
        status: res.status,
        body: bodyText.slice(0, 200),
      });
      return { kind: "err", reason: `http_${res.status}` };
    }

    const data = await res.json().catch(() => null);
    const content: string =
      data?.choices?.[0]?.message?.content?.trim?.() ?? "";

    if (!content) return { kind: "err", reason: "empty_response" };
    return { kind: "ok", content };
  } catch (err) {
    const reason =
      (err as Error)?.name === "AbortError" ? "timeout" : "fetch_failed";
    return { kind: "err", reason };
  } finally {
    clearTimeout(timer);
  }
}

// ═════════════════════════════════════════════════════════════
//  CHAIN-OF-THOUGHT HYGIENE
// ═════════════════════════════════════════════════════════════

/**
 * Remove chain-of-thought que modelos vazam junto da resposta.
 * Três camadas, da mais agressiva pra mais conservadora.
 */
function stripThinking(text: string): string {
  // 1. Tags explícitas <think>...</think>
  let cleaned = text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();

  // 2. Separadores de fim de raciocínio seguidos de PT-BR
  const endMarkers = [
    /\n\s*---\s*\n/,
    /\n\s*\*\*\*\s*\n/,
    /\n(?=")/,
    /\n(?=[A-ZÀ-Ú"][a-zà-ú])/,
  ];
  for (const marker of endMarkers) {
    const match = cleaned.match(marker);
    if (match && match.index !== undefined) {
      const after = cleaned.slice(match.index).trim();
      if (/[àáâãéêíóôõúçñ]|(\b(que|não|com|pra|tá|hm|oi|você)\b)/i.test(after)) {
        cleaned = after;
        break;
      }
    }
  }

  // 3. Corta linhas iniciais em inglês com padrão de raciocínio
  const lines = cleaned.split("\n");
  const englishThinking =
    /^(okay|so |let me|first|wait|hmm|the user|looking|i need|i should|my role|rules?:|key |important|previous|note:|since |now |also |but |however|checking|as \w+,? i)/i;

  let startIdx = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (englishThinking.test(line) || /^[-*•]\s/.test(line)) {
      startIdx = i + 1;
      continue;
    }
    break;
  }
  if (startIdx > 0 && startIdx < lines.length) {
    cleaned = lines.slice(startIdx).join("\n").trim();
  }

  // 4. Remove aspas envolventes
  cleaned = cleaned.replace(/^[""](.+)[""]$/s, "$1").trim();

  return cleaned || text.trim();
}

/**
 * Detecta respostas que são chain-of-thought vazado em vez de fala
 * do personagem. Acionado quando o modelo "pensa em voz alta" — típico
 * de reasoning models ou vazamento do system_prompt meta.
 */
function isLikelyThinking(text: string): boolean {
  const markers = [
    /\bthe user\b/i,
    /\bi (need|should|must|want|have) to\b/i,
    /\blooking at (the|this|history)/i,
    /\blet me (think|analyze|check)/i,
    /\bas \w+[,.]? i (need|should|must|will|am)/i,
    /\bkey (constraint|point|rule|note)/i,
    /\bsystem (prompt|message|instruction)/i,
    /\bmust NOT\b/,
    /\bNível \d\b.*[:.]/,
    /\bpersonality:\s/i,
    /\bimportant:\b.*\b(must|should|need)/i,
    /\bfirst,? (looking|i|let|the)/i,
    /\b(also|however|but) noting\b/i,
    /\bresponse (should|must|needs)\b/i,
    /\bmaintain (my |the )?character\b/i,
    /\bbreak (the )?character\b/i,

    // ── Adicionados em 2026-07-31 ──────────────────────────────
    // Vazamento real capturado em produção:
    //   "Why this line doesn't work on Helena:
    //    - She's 'A Conquista' - the pursuer, not the one being pursued"
    // Nenhum marcador antigo pegava. O padrão é o modelo ANALISAR a
    // personagem em vez de ENCARNAR ela — quase sempre em inglês e
    // referindo-se a ela em terceira pessoa.
    /\bwhy this (line|message|approach|doesn'?t|works?)\b/i,
    /\b(this|that) (line|approach|message) (doesn'?t|won'?t|would)\b/i,
    /\bshe'?s (the|a|an|not)\b/i,
    /\bhe'?s (the|a|an|not)\b/i,
    /\btriggers? (her|his|the) \b/i,
    /\b(her|his) (persona|archetype|character|level|response)\b/i,
    /\bthe (pursuer|pursued|archetype|persona)\b/i,
    /\bnot the one being\b/i,
    /^\s*-\s+\w+.*\b(is|are|would|should)\b.*:/im,   // bullet analítico
    /\b(level|nivel|tier) \d\b.*\b(response|reply|resposta)\b/i,
    /\bplayful skeptic\b/i,

    // ── Vazamento capturado no teste anti-loop (31/07) ─────────
    // "We need to respond to the last message only: ... According to
    //  examples: ... But we must not repeat exact phrase..."
    // O filtro só cobria "I need to", não a primeira pessoa do plural
    // nem o vocabulário de quem está conferindo as regras do prompt.
    /\bwe (need|should|must|have|can|will)\b/i,
    /\baccording to (the )?(examples?|rules?|prompt|instructions?)\b/i,
    /\b(must|should) (not )?(repeat|start|use|vary|avoid|keep)\b/i,
    /\bfirst response\b/i,
    /\bkeep (it )?short\b/i,
    /\bso we can\b/i,
    /\bprior \w+ responses?\b/i,
    /\bhe asks\b/i,
    /\bwe respond\b/i,
  ];
  return markers.some((rx) => rx.test(text));
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/** Normaliza para comparação: minúsculas, sem acento e sem pontuação. */
function normalizeForCompare(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * A fala nova é praticamente a mesma de uma recente?
 *
 * Dois sinais, ambos observados no bug real do "disco riscado":
 *  1. mesma abertura (as 4 primeiras palavras) — foi assim que oito
 *     respostas seguidas começaram com "Que confiança toda é essa";
 *  2. sobreposição alta de vocabulário (Jaccard > 0.55) — pega a
 *     variação cosmética que diz exatamente a mesma coisa.
 */
function isTooSimilarToRecent(candidate: string, recent: string[]): boolean {
  if (!recent.length) return false;

  const cand = normalizeForCompare(candidate);
  if (cand.length < 3) return false;
  const candOpening = cand.slice(0, 4).join(" ");
  const candSet = new Set(cand);

  return recent.some((prev) => {
    const prevWords = normalizeForCompare(prev);
    if (prevWords.length < 3) return false;

    if (prevWords.slice(0, 4).join(" ") === candOpening) return true;

    const prevSet = new Set(prevWords);
    let shared = 0;
    for (const w of candSet) if (prevSet.has(w)) shared++;
    const union = new Set([...candSet, ...prevSet]).size;
    return union > 0 && shared / union > 0.55;
  });
}

/**
 * Quando o modelo vaza CoT em formato de lista tipo:
 *
 *   1. **"msg do user"** (Nível 1 response, as it's still generic)
 *      - Helena: "Ahn? E por que eu faria isso? 🤔"
 *   2. **"outra msg"** (slightly more engaging)
 *      - Helena: "Eita, você é direto, hein? 😏"
 *
 * A resposta REAL é só a última fala da Helena (correspondente à
 * última user message). Essa função detecta o padrão e extrai só
 * isso. Se não detectar o padrão, retorna o texto intacto.
 */
function extractDirectReply(text: string): string {
  // Padrão "Nome: "..."" ou "Nome: ..." — pega todas as ocorrências
  // de falas atribuídas a um personagem (maiúscula inicial).
  const speechPattern =
    /(?:^|\n)\s*(?:[-*•]\s*)?[A-ZÀ-Ú][a-zà-ú]+:\s*["\u201C]([^"\u201D\n]{2,})["\u201D]/g;
  const matches = [...text.matchAll(speechPattern)];
  if (matches.length > 0) {
    // Última fala é a que responde à última mensagem do user
    return matches[matches.length - 1][1].trim();
  }

  // Padrão alternativo: lista numerada "1. " ou "2. " no começo
  // indica análise — se não encontrou fala atribuída mas tem lista,
  // devolve string curta que o isLikelyThinking vai flaggar como CoT
  if (/^\s*\d+\.\s/m.test(text) && /\*\*/.test(text)) {
    return ""; // força o guard a descartar e tentar próximo modelo
  }

  return text;
}

// ═════════════════════════════════════════════════════════════
//  PERSISTENCE
// ═════════════════════════════════════════════════════════════

async function saveAssistantMessage(
  client: SupabaseClient,
  chatId: string,
  content: string
): Promise<{ id: string; created_at: string } | null> {
  const truncated = content.slice(0, CONFIG.maxStoredResponseChars);
  const { data, error } = await client
    .from("ai_messages")
    .insert({ chat_id: chatId, role: "assistant", content: truncated })
    .select("id, created_at")
    .single();

  if (error) {
    log("error", "save_failed", { message: error.message });
    return null;
  }
  return data;
}

// ═════════════════════════════════════════════════════════════
//  HTTP HELPERS
// ═════════════════════════════════════════════════════════════

function jsonOk(payload: Record<string, unknown>): Response {
  return new Response(JSON.stringify({ success: true, ...payload }), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function jsonError(
  message: string,
  status: number,
  extra?: Record<string, unknown>
): Response {
  return new Response(
    JSON.stringify({ success: false, error: message, ...extra }),
    { status, headers: { ...corsHeaders, "Content-Type": "application/json" } }
  );
}

// ═════════════════════════════════════════════════════════════
//  STRUCTURED LOGGING
// ═════════════════════════════════════════════════════════════

function log(
  level: "info" | "warn" | "error",
  event: string,
  data?: Record<string, unknown>
): void {
  const line = JSON.stringify({ level, event, ...data, ts: new Date().toISOString() });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}
