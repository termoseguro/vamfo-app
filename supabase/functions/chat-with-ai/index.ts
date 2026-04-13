// ─────────────────────────────────────────────────────────────
//  Edge Function: chat-with-ai
//  VAMFO — Agentes de IA Conversacionais (dinâmico por gênero)
// ─────────────────────────────────────────────────────────────
//  Fluxo (Fase 7):
//   1. JWT auth → user-scoped client
//   2. RPC send_ai_message (quota + gender resolution + sortida
//      do nome em ai_name_pool + persistência em ai_chats)
//   3. service_role: carrega system_prompt template (NUNCA exposto
//      ao client)
//   4. Substitui placeholders do template:
//        {{AI_NAME}}, {{AI_GENDER_PT}}, {{USER_NAME}},
//        {{USER_GENDER_PT}}, {{ARCHETYPE}}
//      (todas as variáveis vêm do retorno da RPC — sem segundo
//       round-trip ao banco)
//   5. service_role: carrega últimas N mensagens de contexto
//   6. OpenRouter API (Llama 3)
//   7. service_role: salva resposta da IA em ai_messages
//   8. Retorna resposta + dados da persona resolvida ao client
// ─────────────────────────────────────────────────────────────

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const OPENROUTER_API_KEY = Deno.env.get("OPENROUTER_API_KEY")!;

// Modelo usado via OpenRouter
const AI_MODEL = "meta-llama/llama-3.1-8b-instruct";
const MAX_HISTORY = 20;
const MAX_TOKENS = 256;

// Tradução do enum gender_type para PT-BR — usada na substituição
// dos placeholders {{AI_GENDER_PT}} e {{USER_GENDER_PT}}.
const GENDER_PT: Record<string, string> = {
  male: "homem",
  female: "mulher",
  non_binary: "pessoa não-binária",
  other: "pessoa",
};

Deno.serve(async (req: Request) => {
  // CORS preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    // ── 1. Auth ──────────────────────────────────────────────
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return jsonError("Token ausente", 401);
    }
    const jwt = authHeader.replace("Bearer ", "");

    // ── 2. Parse body ────────────────────────────────────────
    const { persona_id, message, chat_id, chosen_gender } = await req.json();

    if (!persona_id || typeof persona_id !== "string") {
      return jsonError("persona_id é obrigatório", 400);
    }
    if (!message || typeof message !== "string" || message.trim().length === 0) {
      return jsonError("message é obrigatório", 400);
    }
    if (message.length > 2000) {
      return jsonError("Mensagem muito longa (max 2000 caracteres)", 400);
    }

    // chosen_gender é opcional (só obrigatório quando user.preference='other')
    // Validamos só o tipo aqui — backend faz a validação semântica
    if (
      chosen_gender !== undefined &&
      chosen_gender !== null &&
      !["male", "female", "non_binary"].includes(chosen_gender)
    ) {
      return jsonError("chosen_gender inválido", 400);
    }

    // ── 3. User-scoped client → RPC send_ai_message ─────────
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
    });

    const { data: rpcResult, error: rpcError } = await userClient.rpc(
      "send_ai_message",
      {
        p_persona_id: persona_id,
        p_content: message.trim(),
        p_chat_id: chat_id ?? null,
        p_chosen_gender: chosen_gender ?? null,
      }
    );

    if (rpcError) {
      console.error("send_ai_message RPC error:", rpcError);
      return jsonError("Erro interno ao processar mensagem", 500);
    }

    if (!rpcResult?.success) {
      const err = rpcResult?.error ?? "unknown";
      const statusMap: Record<string, { msg: string; code: number }> = {
        not_authenticated: { msg: "Não autenticado", code: 401 },
        persona_not_found: { msg: "Persona não encontrada", code: 404 },
        persona_locked: {
          msg: `Esta IA faz parte do plano ${rpcResult?.required_tier ?? "premium"}. Desbloqueie para conversar.`,
          code: 403,
        },
        ai_cannot_chat: { msg: "Operação não permitida", code: 403 },
        empty_message: { msg: "Mensagem vazia", code: 400 },
        message_too_long: { msg: "Mensagem muito longa", code: 400 },
        quota_exceeded: {
          msg: `Limite diário atingido (${rpcResult?.used}/${rpcResult?.daily_limit}). Use Vamfo Coins para desbloquear.`,
          code: 429,
        },
        chat_not_found: { msg: "Chat não encontrado", code: 404 },
        gender_choice_required: {
          msg: "Escolha o gênero do agente para esta conversa",
          code: 400,
        },
        invalid_gender_choice: {
          msg: "Gênero inválido para o agente",
          code: 400,
        },
        no_name_pool: {
          msg: "Nenhum nome disponível no pool. Avisar admin.",
          code: 500,
        },
        user_not_found: { msg: "Usuário não encontrado", code: 404 },
      };
      const mapped = statusMap[err] ?? { msg: "Erro: " + err, code: 400 };
      return jsonError(mapped.msg, mapped.code, { error_code: err, ...rpcResult });
    }

    const resolvedChatId = rpcResult.chat_id;

    // Variáveis de substituição vindas direto da RPC (zero round-trips extras)
    const aiName = String(rpcResult.resolved_name ?? "");
    const aiGender = String(rpcResult.resolved_gender ?? "other");
    const userName = String(rpcResult.user_name ?? "");
    const userGender = String(rpcResult.user_gender ?? "other");
    const archetype = String(rpcResult.archetype ?? "");

    // ── 4. Service-role client ───────────────────────────────
    const serviceClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // ── 5. Carregar system_prompt template (NUNCA exposto ao client) ──
    const { data: persona, error: personaError } = await serviceClient
      .from("ai_personas")
      .select("system_prompt")
      .eq("user_id", persona_id)
      .single();

    if (personaError || !persona?.system_prompt) {
      console.error("Erro ao carregar persona:", personaError);
      return jsonError("Erro ao carregar persona", 500);
    }

    // ── 6. Substituir placeholders no template ───────────────
    const renderedSystemPrompt = renderSystemPrompt(persona.system_prompt, {
      aiName,
      aiGender,
      userName,
      userGender,
      archetype,
    });

    // ── 7. Carregar últimas N mensagens de contexto ──────────
    const { data: history, error: histError } = await serviceClient
      .from("ai_messages")
      .select("role, content")
      .eq("chat_id", resolvedChatId)
      .order("created_at", { ascending: true })
      .limit(MAX_HISTORY + 1); // +1 pra incluir a msg que acabamos de salvar

    if (histError) {
      console.error("Erro ao carregar histórico:", histError);
      return jsonError("Erro ao carregar histórico", 500);
    }

    // Montar array de mensagens para a API
    const messages: Array<{ role: string; content: string }> = [
      { role: "system", content: renderedSystemPrompt },
    ];

    // Adicionar histórico (inclui a mensagem do user que acabou de ser salva)
    for (const msg of history ?? []) {
      messages.push({
        role: msg.role === "assistant" ? "assistant" : "user",
        content: msg.content,
      });
    }

    // ── 8. Chamar OpenRouter API ─────────────────────────────
    const aiResponse = await fetch(
      "https://openrouter.ai/api/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${OPENROUTER_API_KEY}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "https://vamfo.app",
          "X-Title": "VAMFO",
        },
        body: JSON.stringify({
          model: AI_MODEL,
          messages,
          max_tokens: MAX_TOKENS,
          temperature: 0.85,
          top_p: 0.9,
        }),
      }
    );

    if (!aiResponse.ok) {
      const errBody = await aiResponse.text();
      console.error("OpenRouter error:", aiResponse.status, errBody);
      return jsonError("Erro ao gerar resposta da IA", 502);
    }

    const aiData = await aiResponse.json();
    const assistantContent =
      aiData?.choices?.[0]?.message?.content?.trim() ?? "";

    if (!assistantContent) {
      console.error("OpenRouter retornou resposta vazia:", aiData);
      return jsonError("IA retornou resposta vazia", 502);
    }

    // ── 9. Salvar resposta da IA via service_role ────────────
    const { data: savedMsg, error: saveError } = await serviceClient
      .from("ai_messages")
      .insert({
        chat_id: resolvedChatId,
        role: "assistant",
        content: assistantContent.substring(0, 2000), // safety truncate
      })
      .select("id, created_at")
      .single();

    if (saveError) {
      console.error("Erro ao salvar resposta da IA:", saveError);
      // Resposta já foi gerada — retornar mesmo assim
    }

    // ── 10. Retornar ao client ───────────────────────────────
    return new Response(
      JSON.stringify({
        success: true,
        chat_id: resolvedChatId,
        message: {
          id: savedMsg?.id ?? null,
          role: "assistant",
          content: assistantContent,
          created_at: savedMsg?.created_at ?? new Date().toISOString(),
        },
        usage: {
          used: rpcResult.used,
          daily_limit: rpcResult.daily_limit,
        },
        // Persona resolvida — frontend usa pra renderizar header/silhueta
        persona: {
          resolved_name: aiName,
          resolved_gender: aiGender,
          archetype,
        },
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  } catch (err) {
    console.error("Unhandled error:", err);
    return jsonError("Erro interno", 500);
  }
});

// ── Helpers ────────────────────────────────────────────────────

/**
 * Substitui placeholders {{VAR}} no template do system_prompt.
 *
 * Função pura, sem efeitos colaterais. Mantida no mesmo arquivo
 * pra deploy ser atomic — qualquer mudança no formato dos
 * placeholders deve atualizar tanto isto quanto a migration 047.
 *
 * Os PT-BR mappings cobrem só os 4 valores do enum gender_type;
 * fallback para "pessoa" se vier algo inesperado (defesa contra
 * dados malformados).
 */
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
  return template
    .replaceAll("{{AI_NAME}}", vars.aiName)
    .replaceAll("{{AI_GENDER_PT}}", GENDER_PT[vars.aiGender] ?? "pessoa")
    .replaceAll("{{USER_NAME}}", vars.userName)
    .replaceAll("{{USER_GENDER_PT}}", GENDER_PT[vars.userGender] ?? "pessoa")
    .replaceAll("{{ARCHETYPE}}", vars.archetype);
}

function jsonError(
  message: string,
  status: number,
  extra?: Record<string, unknown>
): Response {
  return new Response(
    JSON.stringify({ success: false, error: message, ...extra }),
    {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    }
  );
}
