import { useEffect, useState, useCallback } from "react";
import { useAuth } from "./AuthProvider";
import { supabase } from "./supabase";

export type ProfileStats = {
  aura: number;
  coins: number;
  hype: number;
};

const DEFAULT: ProfileStats = { aura: 0, coins: 0, hype: 0 };

export function useProfileStats() {
  const { user } = useAuth();
  const [stats, setStats] = useState<ProfileStats>(DEFAULT);
  const [loading, setLoading] = useState(true);

  const fetch = useCallback(async () => {
    if (!user) return;
    try {
      const [userRes, walletRes, jornadaRes] = await Promise.all([
        supabase
          .from("users")
          .select("current_season_aura, aura_score")
          .eq("id", user.id)
          .single(),
        supabase
          .from("wallet")
          .select("vamfo_coins_balance")
          .eq("user_id", user.id)
          .single(),
        supabase.rpc("get_my_jornada_status"),
      ]);

      setStats({
        aura:  Number(userRes.data?.current_season_aura ?? userRes.data?.aura_score ?? 0),
        coins: Number(walletRes.data?.vamfo_coins_balance ?? 0),
        hype:  Number(jornadaRes.data?.current_xp ?? 0),
      });
    } catch {
      // tabela ainda não existe — mostra zeros
    }
    setLoading(false);
  }, [user]);

  useEffect(() => {
    fetch();
    if (!user) return;

    // Realtime: carteira
    const walletSub = supabase
      .channel(`stats-wallet-${user.id}`)
      .on("postgres_changes", {
        event: "UPDATE", schema: "public", table: "wallet",
        filter: `user_id=eq.${user.id}`,
      }, (p) => {
        setStats((prev) => ({
          ...prev,
          coins: Number((p.new as any).vamfo_coins_balance ?? prev.coins),
        }));
      })
      .subscribe();

    // Realtime: aura
    const userSub = supabase
      .channel(`stats-user-${user.id}`)
      .on("postgres_changes", {
        event: "UPDATE", schema: "public", table: "users",
        filter: `id=eq.${user.id}`,
      }, (p) => {
        setStats((prev) => ({
          ...prev,
          aura: Number((p.new as any).current_season_aura ?? prev.aura),
        }));
      })
      .subscribe();

    // Realtime: hype (jornada)
    const jornadaSub = supabase
      .channel(`stats-jornada-${user.id}`)
      .on("postgres_changes", {
        event: "*", schema: "public", table: "user_jornada",
        filter: `user_id=eq.${user.id}`,
      }, () => fetch())
      .subscribe();

    return () => {
      supabase.removeChannel(walletSub);
      supabase.removeChannel(userSub);
      supabase.removeChannel(jornadaSub);
    };
  }, [user, fetch]);

  return { stats, loading, refresh: fetch };
}
