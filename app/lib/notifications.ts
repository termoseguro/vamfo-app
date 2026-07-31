/**
 * lib/notifications.ts
 *
 * Push Notifications — VAMFO
 *
 * iOS / Android:
 *   - Registra Expo Push Token no banco via upsert_push_token
 *   - O banco despacha pushes via Edge Function send-push
 *   - Toque na notificação navega para a tela certa
 *
 * Web:
 *   - getExpoPushTokenAsync não funciona no browser
 *   - Notificações locais (tab aberta) via showLocalNotification
 *   - Chamadas pelo listener Realtime do _layout
 */

import { Platform } from "react-native";
import { supabase } from "./supabase";

// ── Imports opcionais (graceful degradation) ──────────────────
let Notifications: typeof import("expo-notifications") | null = null;
let Device:        typeof import("expo-device")        | null = null;

try { Notifications = require("expo-notifications"); } catch (_) {}
try { Device        = require("expo-device");        } catch (_) {}

// ── Foreground handler: mostra alerta mesmo com app aberto ───
// Só em nativo: no web o expo-notifications loga
// "Listening to push token changes is not yet fully supported on web"
// e o handler não tem efeito algum — é ruído puro no console.
if (Notifications && Platform.OS !== "web") {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      // shouldShowAlert foi depreciado; a API atual separa banner e lista
      shouldShowBanner: true,
      shouldShowList:   true,
      shouldPlaySound:  true,
      shouldSetBadge:   true,
    }),
  });
}

// ─────────────────────────────────────────────────────────────
//  registerForPushNotificationsAsync
//  Registra o dispositivo e salva o token no banco.
//  No web ou no simulador: retorna sem fazer nada.
// ─────────────────────────────────────────────────────────────
export async function registerForPushNotificationsAsync(userId: string): Promise<void> {
  if (!Notifications || !Device) return;
  if (Platform.OS === "web") return;

  // Simulador não tem push token real
  if (!Device.isDevice) return;

  // Canal Android (obrigatório para Android 8+)
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("default", {
      name:              "VAMFO",
      importance:        Notifications.AndroidImportance.MAX,
      vibrationPattern:  [0, 200, 100, 200],
      lightColor:        "#C2697A",
      enableVibrate:     true,
      showBadge:         true,
    });
  }

  // Solicita permissão
  const { status: existing } = await Notifications.getPermissionsAsync();
  let finalStatus = existing;

  if (existing !== "granted") {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }

  if (finalStatus !== "granted") return;

  // Obtém o Expo Push Token
  let token: string;
  try {
    const result = await Notifications.getExpoPushTokenAsync();
    token = result.data;
  } catch (err) {
    // Pode falhar em builds de desenvolvimento sem credenciais configuradas
    console.warn("[VAMFO Push] Não foi possível obter token:", err);
    return;
  }

  // Salva no banco
  const { error } = await supabase.rpc("upsert_push_token", {
    p_token:    token,
    p_platform: Platform.OS,
  });

  if (error) {
    console.warn("[VAMFO Push] Erro ao salvar token:", error.message);
  }
}

// ─────────────────────────────────────────────────────────────
//  setupNotificationResponseHandler
//  Ouve toques em notificações e navega para a tela correta.
//  Retorna função de cleanup para usar em useEffect.
// ─────────────────────────────────────────────────────────────
export function setupNotificationResponseHandler(
  router: { push: (href: any) => void }
): () => void {
  // No web o listener não tem efeito e o expo-notifications loga
  // "Listening to push token changes is not yet fully supported on web"
  // toda vez que a tela monta. Era a origem do ruído no console.
  if (!Notifications || Platform.OS === "web") return () => {};

  const sub = Notifications.addNotificationResponseReceivedListener((response) => {
    const data = (response.notification.request.content.data ?? {}) as Record<string, string>;

    if (data.screen === "chat" && data.matchId) {
      router.push(`/chat/${data.matchId}` as any);
    } else if (data.screen === "matches") {
      router.push("/(tabs)/matches");
    }
  });

  return () => sub.remove();
}

// ─────────────────────────────────────────────────────────────
//  showLocalNotification
//  Exibe notificação local imediata (web + app em foreground).
//  Usado pelo listener Realtime no _layout para web.
// ─────────────────────────────────────────────────────────────
export async function showLocalNotification(
  title: string,
  body:  string,
  data?: Record<string, string>
): Promise<void> {
  if (!Notifications) return;

  try {
    await Notifications.scheduleNotificationAsync({
      content: { title, body, data: data ?? {}, sound: true },
      trigger:  null, // imediata
    });
  } catch (_) {
    // Falha silenciosa — sem permissão concedida no browser, etc.
  }
}
