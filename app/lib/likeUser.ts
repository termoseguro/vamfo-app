/**
 * lib/likeUser.ts
 * ─────────────────────────────────────────────────────────────
 * Wrapper único da RPC like_user.
 *
 * A migration 056 trocou a assinatura para
 *   like_user(p_liked_id uuid, p_blind boolean, p_comment text)
 * Se ela ainda não foi aplicada no banco, o PostgREST devolve
 * PGRST202 (função não encontrada no schema cache). Nesse caso
 * refazemos a chamada na assinatura antiga (sem comentário) —
 * mesmo padrão de resiliência de touch_last_seen/has_completed_tutorial.
 */

import { supabase } from "./supabase";

export type LikeResult = {
  success?: boolean;
  is_match?: boolean;
  match_id?: string;
  blind_mode?: boolean;
  error?: string;
} | null;

export async function likeUser(
  likedId: string,
  opts?: { blind?: boolean; comment?: string | null }
): Promise<{ data: LikeResult; error: { message: string } | null }> {
  const blind = opts?.blind ?? false;
  const comment = opts?.comment?.trim() || null;

  const { data, error } = await supabase.rpc("like_user", {
    p_liked_id: likedId,
    p_blind: blind,
    p_comment: comment,
  });

  // Migration 056 ausente → assinatura antiga (perde só o comentário)
  if (error && (error.code === "PGRST202" || /like_user/.test(error.message))) {
    const retry = await supabase.rpc("like_user", {
      p_liked_id: likedId,
      p_blind: blind,
    });
    return { data: retry.data as LikeResult, error: retry.error };
  }

  return { data: data as LikeResult, error };
}
