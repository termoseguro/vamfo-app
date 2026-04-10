/**
 * locationTracking.ts
 * ─────────────────────────────────────────────────────────────
 * Background location tracking via expo-task-manager.
 *
 * Estrategia:
 *  • TaskManager.defineTask roda fora do componente (modulo top-level)
 *  • startLocationUpdatesAsync com distanceInterval = 500m
 *  • Cada update chama RPC log_user_location, que tem deduplicacao
 *    no servidor (so grava se moveu >= 500m da ultima posicao)
 *  • Web e ambientes sem suporte fazem early-return silencioso
 *
 * Privacidade/bateria:
 *  • Usa Balanced accuracy (nao High) — economia de bateria
 *  • deferredUpdatesInterval para batching no Android
 *  • Foreground service notification no Android (obrigatorio)
 */

import { Platform } from "react-native";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import { supabase } from "./supabase";

export const LOCATION_TASK_NAME = "vamfo-background-location";

// ── Define a task uma unica vez no top-level do modulo ──────
// IMPORTANTE: defineTask precisa rodar antes do app montar.
// Web nao suporta TaskManager — checa antes para evitar crash.
if (Platform.OS !== "web" && !TaskManager.isTaskDefined(LOCATION_TASK_NAME)) {
  TaskManager.defineTask(LOCATION_TASK_NAME, async ({ data, error }) => {
    if (error) {
      console.error("[location-task] error:", error);
      return;
    }
    if (!data) return;

    const { locations } = data as { locations: Location.LocationObject[] };
    if (!locations?.length) return;

    // Pega a posicao mais recente do batch
    const latest = locations[locations.length - 1];
    const lat = latest.coords.latitude;
    const lng = latest.coords.longitude;

    try {
      // O servidor decide se grava (filtro 500m do lado server tambem)
      const { error: rpcErr } = await supabase.rpc("log_user_location", {
        p_lat: lat,
        p_lng: lng,
      });
      if (rpcErr) console.error("[location-task] log_user_location error:", rpcErr);
    } catch (err) {
      console.error("[location-task] crash:", err);
    }
  });
}

// ─────────────────────────────────────────────────────────────
//  startBackgroundLocation
//  Pede permissoes (foreground + background) e inicia o tracker.
//  Retorna true se conseguiu iniciar, false caso contrario.
// ─────────────────────────────────────────────────────────────
export async function startBackgroundLocation(): Promise<boolean> {
  if (Platform.OS === "web") return false;

  // 1. Permissao foreground (obrigatoria antes da background)
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== "granted") return false;

  // 2. Permissao background (Always)
  const bg = await Location.requestBackgroundPermissionsAsync();
  if (bg.status !== "granted") {
    // Sem background, faz so um log foreground e desiste
    try {
      const pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      await supabase.rpc("log_user_location", {
        p_lat: pos.coords.latitude,
        p_lng: pos.coords.longitude,
      });
    } catch {
      /* ignore */
    }
    return false;
  }

  // 3. Verifica se ja esta rodando — evita duplicar
  const alreadyRunning = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK_NAME);
  if (alreadyRunning) return true;

  // 4. Inicia o tracker em background
  await Location.startLocationUpdatesAsync(LOCATION_TASK_NAME, {
    accuracy: Location.Accuracy.Balanced, // ~100m, economia de bateria
    distanceInterval: 500,                 // metros — so reporta a cada 500m
    timeInterval: 5 * 60 * 1000,           // 5 min — fallback temporal
    deferredUpdatesInterval: 5 * 60 * 1000,
    deferredUpdatesDistance: 500,
    pausesUpdatesAutomatically: true,      // iOS: pausa quando parado
    showsBackgroundLocationIndicator: false,
    foregroundService: {
      notificationTitle: "VAMFO está ativo",
      notificationBody: "Detectando cruzamentos para o radar.",
      notificationColor: "#C2697A",
    },
    activityType: Location.ActivityType.Fitness,
  });

  return true;
}

// ─────────────────────────────────────────────────────────────
//  stopBackgroundLocation
//  Para o tracker (ex: logout).
// ─────────────────────────────────────────────────────────────
export async function stopBackgroundLocation(): Promise<void> {
  if (Platform.OS === "web") return;
  try {
    const running = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK_NAME);
    if (running) {
      await Location.stopLocationUpdatesAsync(LOCATION_TASK_NAME);
    }
  } catch (err) {
    console.error("[location-task] stop error:", err);
  }
}

// ─────────────────────────────────────────────────────────────
//  isBackgroundLocationRunning
//  Helper para a UI saber se o tracker esta ativo.
// ─────────────────────────────────────────────────────────────
export async function isBackgroundLocationRunning(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  try {
    return await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK_NAME);
  } catch {
    return false;
  }
}
