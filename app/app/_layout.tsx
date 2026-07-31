import { Slot, useRouter, useSegments } from "expo-router";
import { useEffect } from "react";
import { Platform } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useFonts } from "expo-font";
import {
  Fraunces_600SemiBold,
  Fraunces_700Bold,
  Fraunces_900Black,
  Fraunces_600SemiBold_Italic,
} from "@expo-google-fonts/fraunces";
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  Inter_800ExtraBold,
} from "@expo-google-fonts/inter";
import { AuthProvider, useAuth } from "../lib/AuthProvider";
import {
  registerForPushNotificationsAsync,
  setupNotificationResponseHandler,
  showLocalNotification,
} from "../lib/notifications";
import { supabase } from "../lib/supabase";
// Import com side-effect: registra TaskManager.defineTask no boot.
// Precisa rodar no top-level antes do app montar.
import { startBackgroundLocation, stopBackgroundLocation } from "../lib/locationTracking";
import { initRevenueCat, logoutRevenueCat } from "../lib/revenuecat";

function RootNavigator() {
  const { session, profile, loading, user } = useAuth();
  const segments = useSegments();
  const router   = useRouter();

  // ── Push notifications (iOS / Android) ──────────────────────
  useEffect(() => {
    if (!user) return;
    registerForPushNotificationsAsync(user.id);
    return setupNotificationResponseHandler(router);
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── RevenueCat: identifica o usuario no SDK (idempotente) ───
  // No web vira no-op. No mobile, garante que toda compra seja
  // associada ao UUID do Supabase, permitindo sync via RPC.
  useEffect(() => {
    if (user) {
      initRevenueCat(user.id);
    } else {
      logoutRevenueCat();
    }
  }, [user?.id]);

  // ── Background location tracking (Radar de Cruzamento) ─────
  // So inicia se: logado, perfil completo, perfil verificado, mobile.
  // Para o tracker no logout.
  useEffect(() => {
    if (Platform.OS === "web") return;
    if (!user || !profile?.is_verified) {
      stopBackgroundLocation();
      return;
    }
    startBackgroundLocation().catch((err) => {
      console.error("[location] start failed:", err);
    });
  }, [user?.id, profile?.is_verified]);

  // ── Web: notificações locais via Realtime ────────────────────
  // No browser o Expo Push Token não funciona, então ouvimos
  // mudanças no banco via Realtime e mostramos notificações locais.
  useEffect(() => {
    if (Platform.OS !== "web" || !user) return;

    const channel = supabase
      .channel("web-notifications")
      .on(
        "postgres_changes",
        {
          event:  "INSERT",
          schema: "public",
          table:  "messages",
          filter: `sender_id=neq.${user.id}`,
        },
        async (payload) => {
          const msg = payload.new as {
            sender_id: string;
            content:   string;
            match_id:  string;
          };

          const { data } = await supabase
            .from("users")
            .select("name")
            .eq("id", msg.sender_id)
            .single();

          showLocalNotification(
            data?.name ?? "Nova mensagem",
            (msg.content ?? "").slice(0, 80),
            { screen: "chat", matchId: msg.match_id }
          );
        }
      )
      .on(
        "postgres_changes",
        {
          event:  "UPDATE",
          schema: "public",
          table:  "matches",
          filter: "status=eq.vamfo",
        },
        async (payload) => {
          const match = payload.new as {
            id:       string;
            user1_id: string;
            user2_id: string;
          };

          // RLS já filtra, mas garante que é um match do usuário
          if (match.user1_id !== user.id && match.user2_id !== user.id) return;

          const otherId =
            match.user1_id === user.id ? match.user2_id : match.user1_id;

          const { data } = await supabase
            .from("users")
            .select("name")
            .eq("id", otherId)
            .single();

          showLocalNotification(
            "Deu VAMFO! 🎉",
            `${data?.name ?? "Alguém"} curtiu você de volta!`,
            { screen: "chat", matchId: match.id }
          );
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Listener de PASSWORD_RECOVERY (link de reset de senha) ──
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        router.replace("/reset-password");
      }
    });
    return () => subscription.unsubscribe();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Routing ─────────────────────────────────────────────────
  useEffect(() => {
    if (loading) return;

    const inAuthGroup    = segments[0] === "(auth)";
    const inOnboarding   = segments[0] === "onboarding";
    const inVerification = segments[0] === "verification";
    const inResetPass    = segments[0] === "reset-password";
    const inSimulator    = segments[0] === "simulator";
    // Termos/Privacidade precisam abrir ANTES do cadastro (consentimento)
    const inLegal        = segments[0] === "legal";
    // Share My Date: o amigo abre /d/<token> SEM ter conta (migration 063)
    const inDateShare    = segments[0] === "d";

    if (!session) {
      // Não logado → login
      if (!inAuthGroup && !inResetPass && !inLegal && !inDateShare) {
        router.replace("/(auth)/login");
      }
    } else if (!profile) {
      // Logado mas SEM perfil → onboarding
      // BUG ANTERIOR: !inAuthGroup impedia o redirect quando o usuário
      // estava na tela de login após fazer sign in (ficava preso).
      // CORRETO: redirecionar para onboarding de QUALQUER rota,
      // exceto das que gerenciam o próprio fluxo de saída.
      if (!inOnboarding && !inVerification && !inResetPass) {
        router.replace("/onboarding");
      }
    } else if (profile.has_completed_tutorial === false) {
      // Perfil existe mas tutorial explicitamente false → simulator.
      // Usa === false (não !value) para que undefined (migration 048
      // ainda não aplicada) seja tratado como "já completou" e não
      // bloqueie users existentes.
      //
      // NÃO redirecionar se user está no onboarding ou verification:
      // o perfil é salvo no step 4 (has_completed_tutorial=false) mas
      // o fluxo continua no step 5 (fotos) → verification. Redirecionar
      // aqui arrancaria o user do fluxo.
      if (!inSimulator && !inOnboarding && !inVerification) {
        router.replace("/simulator");
      }
    } else {
      // Logado, perfil completo, tutorial feito → (tabs)
      //
      // BUG CORRIGIDO (31/07): a condição era só (inAuthGroup || inSimulator).
      // Quem abria a URL raiz já logado (o caso comum: voltar em
      // vamfo.com.br com sessão salva) caía em app/index.tsx — que é
      // apenas um spinner — e NENHUM ramo do roteamento redirecionava.
      // Resultado: carregamento eterno. Falta cobrir a raiz.
      const atRoot = !segments[0];
      if (inAuthGroup || inSimulator || atRoot) {
        router.replace("/(tabs)");
      }
    }
  }, [session, profile, loading, segments]);

  return <Slot />;
}

export default function RootLayout() {
  // Fontes de marca: Fraunces (display/serifa) + Inter (UI).
  // Splash nativo permanece visível enquanto retornamos null.
  const [fontsLoaded] = useFonts({
    Fraunces_600SemiBold,
    Fraunces_700Bold,
    Fraunces_900Black,
    Fraunces_600SemiBold_Italic,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_800ExtraBold,
  });

  if (!fontsLoaded) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <AuthProvider>
          <RootNavigator />
        </AuthProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
