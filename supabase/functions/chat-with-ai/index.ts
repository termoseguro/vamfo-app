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
  models: [
    { id: "nvidia/nemotron-3-super-120b-a12b:free", timeoutMs: 10_000 },
    { id: "google/gemma-4-31b-it:free", timeoutMs: 10_000 },
    { id: "nvidia/nemotron-3-ultra-550b-a55b:free", timeoutMs: 14_000 },
    { id: "openai/gpt-4o-mini", timeoutMs: 12_000 },
  ],
  maxHistoryMessages: 20,
  maxTokens: 300,
  temperature: 0.85,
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

    // ── 2. Parse + validate body ────────────────────────────
    const body = (await req.json().catch(() => ({}))) as RequestBody;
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

    // ── 6. Chama OpenRouter com fallback-chain ──────────────
    const generated = await generateReply(messages);
    if (!generated.ok) {
      return jsonError(generated.error, 502);
    }

    const assistantContent = generated.content;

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
): Promise<{ ok: true; template: string } | { ok: false; error: string }> {
  const { data, error } = await client
    .from("ai_personas")
    .select("system_prompt")
    .eq("user_id", personaId)
    .single();

  if (error || !data?.system_prompt) {
    log("error", "persona_load_failed", { message: error?.message });
    return { ok: false, error: "Erro ao carregar persona" };
  }
  return { ok: true, template: data.system_prompt };
}

async function loadHistory(
  client: SupabaseClient,
  chatId: string
): Promise<
  { ok: true; messages: ChatMessage[] } | { ok: false; error: string }
> {
  const { data, error } = await client
    .from("ai_messages")
    .select("role, content")
    .eq("chat_id", chatId)
    .order("created_at", { ascending: true })
    .limit(CONFIG.maxHistoryMessages + 1);

  if (error) {
    log("error", "history_load_failed", { message: error.message });
    return { ok: false, error: "Erro ao carregar histórico" };
  }

  const messages: ChatMessage[] = (data ?? []).map(
    (m: { role: string; content: string }) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      content: m.content,
    })
  );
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

  for (const { id: model, timeoutMs } of CONFIG.models) {
    const attempt = await callOpenRouter(model, messages, timeoutMs);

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

      log("info", "openrouter_ok", { model });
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
        messages,
        max_tokens: CONFIG.maxTokens,
        temperature: CONFIG.temperature,
        top_p: CONFIG.topP,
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
  ];
  return markers.some((rx) => rx.test(text));
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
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
