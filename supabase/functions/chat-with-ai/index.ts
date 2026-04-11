// ─────────────────────────────────────────────────────────────
//  Edge Function: chat-with-ai
//  VAMFO — Agentes de IA Conversacionais
// ─────────────────────────────────────────────────────────────
//  Fluxo:
//   1. JWT auth → user-scoped client
//   2. RPC send_ai_message (quota + salva msg do user)
//   3. service_role: carrega system_prompt (NUNCA exposto ao client)
//   4. service_role: carrega últimas 20 mensagens de contexto
//   5. OpenRouter API (Llama 3)
//   6. service_role: salva resposta da IA em ai_messages
//   7. Retorna resposta ao client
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
    const { persona_id, message, chat_id } = await req.json();

    if (!persona_id || typeof persona_id !== "string") {
      return jsonError("persona_id é obrigatório", 400);
    }
    if (!message || typeof message !== "string" || message.trim().length === 0) {
      return jsonError("message é obrigatório", 400);
    }
    if (message.length > 2000) {
      return jsonError("Mensagem muito longa (max 2000 caracteres)", 400);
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
        persona_locked:    {
          msg: `Esta IA faz parte do plano ${rpcResult?.required_tier ?? "premium"}. Desbloqueie para conversar.`,
          code: 403,
        },
        ai_cannot_chat:    { msg: "Operação não permitida", code: 403 },
        empty_message:     { msg: "Mensagem vazia", code: 400 },
        message_too_long:  { msg: "Mensagem muito longa", code: 400 },
        quota_exceeded:    {
          msg: `Limite diário atingido (${rpcResult?.used}/${rpcResult?.daily_limit}). Use Vamfo Coins para desbloquear.`,
          code: 429,
        },
        chat_not_found:    { msg: "Chat não encontrado", code: 404 },
      };
      const mapped = statusMap[err] ?? { msg: "Erro: " + err, code: 400 };
      return jsonError(mapped.msg, mapped.code, { error_code: err, ...rpcResult });
    }

    const resolvedChatId = rpcResult.chat_id;

    // ── 4. Service-role client ───────────────────────────────
    const serviceClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // ── 5. Carregar system_prompt (NUNCA exposto ao client) ──
    const { data: persona, error: personaError } = await serviceClient
      .from("ai_personas")
      .select("system_prompt, display_name")
      .eq("user_id", persona_id)
      .single();

    if (personaError || !persona?.system_prompt) {
      console.error("Erro ao carregar persona:", personaError);
      return jsonError("Erro ao carregar persona", 500);
    }

    // ── 6. Carregar últimas N mensagens de contexto ──────────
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
      { role: "system", content: persona.system_prompt },
    ];

    // Adicionar histórico (inclui a mensagem do user que acabou de ser salva)
    for (const msg of history ?? []) {
      messages.push({
        role: msg.role === "assistant" ? "assistant" : "user",
        content: msg.content,
      });
    }

    // ── 7. Chamar OpenRouter API ─────────────────────────────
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

    // ── 8. Salvar resposta da IA via service_role ────────────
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

    // ── 9. Retornar ao client ────────────────────────────────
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
