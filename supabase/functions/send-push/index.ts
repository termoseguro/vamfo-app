// ─────────────────────────────────────────────────────────────
//  Edge Function: send-push
//  VAMFO — Dispatcher de Push Notifications via Expo Push API
//
//  Chamado pelos triggers pg_net do banco com service_role key.
//
//  Body esperado (JSON):
//  {
//    "target_user_id": "uuid",
//    "title":          "string",
//    "body":           "string",
//    "data":           { "screen": "chat", "matchId": "uuid" }
//  }
//
//  Fluxo:
//  1. Valida Authorization (service_role key)
//  2. Busca push_tokens do usuário alvo
//  3. Envia batch para Expo Push API
//  4. Remove tokens inválidos (DeviceNotRegistered)
// ─────────────────────────────────────────────────────────────

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";

const SUPABASE_URL             = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const EXPO_PUSH_URL            = "https://exp.host/--/api/v2/push/send";

type PushPayload = {
  target_user_id: string;
  title:          string;
  body:           string;
  data?:          Record<string, unknown>;
};

type ExpoMessage = {
  to:    string;
  title: string;
  body:  string;
  data?: Record<string, unknown>;
  sound: "default";
  badge?: number;
};

type ExpoTicket = {
  status: "ok" | "error";
  id?:    string;
  message?: string;
  details?: { error?: string };
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // ── 1. Auth — aceita apenas service_role ─────────────────────
  //
  // Aceita a service_role key OU um segredo dedicado (PUSH_SHARED_SECRET).
  // O segundo caminho existe porque o Supabase passou a ter dois formatos
  // de chave (JWT legado e sb_secret_*): se a chave que o banco guarda no
  // Vault não for idêntica à do runtime, a comparação falha. O segredo
  // dedicado é imune a rotação/formato de chave.
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return jsonError("Missing authorization", 401);
  }
  const token = authHeader.slice("Bearer ".length).trim();
  const sharedSecret = Deno.env.get("PUSH_SHARED_SECRET") ?? "";

  const authorized =
    (SUPABASE_SERVICE_ROLE_KEY && token === SUPABASE_SERVICE_ROLE_KEY) ||
    (sharedSecret && token === sharedSecret);

  if (!authorized) {
    // Diagnóstico sem vazar segredo: só formato e tamanho.
    console.error(JSON.stringify({
      evt: "auth_mismatch",
      recebido_len: token.length,
      recebido_fmt: token.startsWith("eyJ") ? "jwt" : token.slice(0, 10),
      env_service_len: SUPABASE_SERVICE_ROLE_KEY?.length ?? 0,
      env_service_fmt: SUPABASE_SERVICE_ROLE_KEY?.startsWith("eyJ") ? "jwt"
        : (SUPABASE_SERVICE_ROLE_KEY ?? "").slice(0, 10),
      shared_secret_configurado: !!sharedSecret,
    }));
    // O detalhe fica só no log da função (Dashboard → Edge Functions →
    // Logs). Nunca na resposta HTTP: formato de chave é informação útil
    // para quem estiver sondando.
    return jsonError("Unauthorized", 403);
  }

  // ── 2. Parse body ─────────────────────────────────────────────
  let payload: PushPayload;
  try {
    payload = await req.json();
  } catch {
    return jsonError("Invalid JSON body", 400);
  }

  const { target_user_id, title, body, data } = payload;
  if (!target_user_id || !title || !body) {
    return jsonError("target_user_id, title and body are required", 400);
  }

  // ── 3. Busca tokens do usuário alvo ───────────────────────────
  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });

  const { data: rows, error: fetchErr } = await admin
    .from("push_tokens")
    .select("token")
    .eq("user_id", target_user_id);

  if (fetchErr) {
    console.error("push_tokens fetch error:", fetchErr.message);
    return jsonError("DB error", 500);
  }

  const tokens: string[] = (rows ?? []).map((r: { token: string }) => r.token);

  // Sem tokens — não há dispositivo registrado, mas não é erro
  if (tokens.length === 0) {
    return jsonOk({ sent: 0 });
  }

  // ── 4. Monta mensagens para Expo Push API ─────────────────────
  const messages: ExpoMessage[] = tokens.map((to) => ({
    to,
    title,
    body,
    sound: "default",
    data: data ?? {},
  }));

  // ── 5. Envia batch ────────────────────────────────────────────
  const expoRes = await fetch(EXPO_PUSH_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Accept": "application/json" },
    body: JSON.stringify(messages),
  });

  if (!expoRes.ok) {
    console.error("Expo Push API HTTP error:", expoRes.status);
    return jsonError("Expo API error", 502);
  }

  const expoBody = await expoRes.json();
  const tickets: ExpoTicket[] = expoBody.data ?? [];

  // ── 6. Limpa tokens inválidos ─────────────────────────────────
  const invalidTokens: string[] = [];
  tickets.forEach((ticket, i) => {
    if (
      ticket.status === "error" &&
      ticket.details?.error === "DeviceNotRegistered"
    ) {
      invalidTokens.push(tokens[i]);
    }
  });

  if (invalidTokens.length > 0) {
    // remove_push_token é SECURITY DEFINER e só acessível pelo service_role
    await Promise.all(
      invalidTokens.map((t) =>
        admin.rpc("remove_push_token", { p_token: t })
      )
    );
  }

  const sent = tickets.filter((t) => t.status === "ok").length;
  return jsonOk({ sent, total: tokens.length, removed: invalidTokens.length });
});

// ── Helpers ───────────────────────────────────────────────────

function jsonOk(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function jsonError(message: string, status: number): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
