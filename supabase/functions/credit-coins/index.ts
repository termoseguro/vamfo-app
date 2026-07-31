// ─────────────────────────────────────────────────────────────
//  credit-coins — valida compra de VamfoCoins e credita
//
//  Fluxo (anti-spoof por construção):
//   1. Valida JWT do usuário manualmente (gateway com verify_jwt
//      desligado — mesmo motivo do chat-with-ai: ES256).
//   2. Consulta a API do RevenueCat (server-to-server, secret key)
//      e confirma que a transaction_id existe para ESTE usuário
//      e para o produto do pacote (convention: vamfo_coins_<id>).
//   3. Só então chama credit_coin_purchase via service_role.
//      A RPC não tem GRANT para authenticated — o client jamais
//      credita coins direto. Idempotência no banco (tx UNIQUE).
//
//  Env necessária (Dashboard → Edge Functions → Secrets):
//   REVENUECAT_SECRET_KEY  — chave secreta do projeto RevenueCat
//  Sem ela: responde not_configured (modo pré-lançamento).
// ─────────────────────────────────────────────────────────────

import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const REVENUECAT_SECRET_KEY = Deno.env.get("REVENUECAT_SECRET_KEY") ?? "";

const PRODUCT_PREFIX = "vamfo_coins_"; // vamfo_coins_starter, _popular, ...

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json(405, { success: false, error: "method_not_allowed" });
  }

  try {
    // ── 1. Autenticação manual do usuário ─────────────────────
    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) {
      return json(401, { success: false, error: "not_authenticated" });
    }
    const userId = userData.user.id;

    // ── 2. Payload ────────────────────────────────────────────
    const { package_id, transaction_id, store } = await req.json().catch(() => ({}));
    if (!package_id || !transaction_id) {
      return json(400, { success: false, error: "invalid_params" });
    }

    if (!REVENUECAT_SECRET_KEY) {
      return json(503, {
        success: false,
        error: "not_configured",
        message: "REVENUECAT_SECRET_KEY ausente — configure nos secrets das Edge Functions.",
      });
    }

    // ── 3. Validação server-to-server no RevenueCat ───────────
    // appUserID = UUID do Supabase (convenção do app/lib/revenuecat.ts)
    const rcRes = await fetch(
      `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`,
      { headers: { Authorization: `Bearer ${REVENUECAT_SECRET_KEY}` } },
    );
    if (!rcRes.ok) {
      console.error(JSON.stringify({ evt: "rc_api_error", status: rcRes.status }));
      return json(502, { success: false, error: "revenuecat_unavailable" });
    }

    const rcData = await rcRes.json();
    const expectedProduct = `${PRODUCT_PREFIX}${package_id}`;
    const nonSubs: Record<string, Array<{ id: string }>> =
      rcData?.subscriber?.non_subscriptions ?? {};

    const purchases = nonSubs[expectedProduct] ?? [];
    const found = purchases.some((p) => p.id === transaction_id);

    if (!found) {
      console.error(JSON.stringify({
        evt: "purchase_not_found",
        userId, package_id, transaction_id,
        products: Object.keys(nonSubs),
      }));
      return json(403, { success: false, error: "purchase_not_verified" });
    }

    // ── 4. Crédito via service_role (RPC sem GRANT p/ client) ─
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    const { data, error } = await admin.rpc("credit_coin_purchase", {
      p_user_id: userId,
      p_package_id: package_id,
      p_transaction_id: transaction_id,
      p_store: store === "play_store" ? "play_store" : "app_store",
    });

    if (error) {
      console.error(JSON.stringify({ evt: "credit_rpc_error", error: error.message }));
      return json(500, { success: false, error: "credit_failed" });
    }

    console.log(JSON.stringify({ evt: "coins_credited", userId, package_id, transaction_id }));
    return json(200, data);
  } catch (e) {
    console.error(JSON.stringify({ evt: "unhandled", error: String(e) }));
    return json(500, { success: false, error: "internal_error" });
  }
});
