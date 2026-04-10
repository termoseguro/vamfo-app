/**
 * Admin Layout — Guarda a rota /admin
 * Redireciona qualquer não-admin para home.
 * Navegação horizontal entre os 4 módulos.
 */

import { useEffect, useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Platform,
  ScrollView,
} from "react-native";
import { Slot, useRouter, useSegments } from "expo-router";
import { useAuth } from "../../lib/AuthProvider";
import { supabase } from "../../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../../lib/theme";

const NAV_ITEMS = [
  { label: "Dashboard",      route: "/admin",              seg: "admin"        },
  { label: "Usuários",       route: "/admin/users",        seg: "users"        },
  { label: "Verificações",   route: "/admin/verification", seg: "verification" },
  { label: "Segurança",      route: "/admin/security",     seg: "security"     },
  { label: "Economia",       route: "/admin/economia",     seg: "economia"     },
  { label: "Precos",         route: "/admin/pricing",      seg: "pricing"      },
  { label: "ResenhIA",       route: "/admin/resenhia",     seg: "resenhia"     },
];

export default function AdminLayout() {
  const { user, loading: authLoading } = useAuth();
  const router  = useRouter();
  const segments = useSegments();

  const [checking, setChecking] = useState(true);
  const [isAdmin,  setIsAdmin]  = useState(false);

  useEffect(() => {
    if (authLoading) return;
    if (!user) { router.replace("/(auth)/login"); return; }

    supabase.rpc("is_admin_user")
      .then(({ data, error }) => {
        if (error || !data) { router.replace("/(tabs)"); return; }
        setIsAdmin(true);
        setChecking(false);
      })
      .catch(() => { router.replace("/(tabs)"); });
  }, [user, authLoading]);

  if (authLoading || checking) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={COLORS.primary} size="large" />
      </View>
    );
  }

  if (!isAdmin) return null;

  // Aba ativa: último segmento do path
  const activeRoute = "/" + segments.join("/");

  return (
    <View style={styles.root}>
      {/* ── Top bar ── */}
      <View style={styles.topBar}>
        <TouchableOpacity onPress={() => router.replace("/(tabs)")} style={styles.backBtn}>
          <Text style={styles.backText}>← App</Text>
        </TouchableOpacity>
        <Text style={styles.topBarTitle}>Admin</Text>
        <View style={{ width: 64 }} />
      </View>

      {/* ── Nav tabs ── */}
      <View style={styles.navWrapper}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.nav}
        >
          {NAV_ITEMS.map((item) => {
            const active = activeRoute === item.route ||
              (item.route !== "/admin" && activeRoute.startsWith(item.route));
            return (
              <TouchableOpacity
                key={item.route}
                style={[styles.navItem, active && styles.navItemActive]}
                onPress={() => router.push(item.route as any)}
              >
                <Text style={[styles.navLabel, active && styles.navLabelActive]}>
                  {item.label}
                </Text>
                {active && <View style={styles.navUnderline} />}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      {/* ── Page content ── */}
      <Slot />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  center: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: COLORS.background },

  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingTop: Platform.OS === "ios" ? 52 : 28,
    paddingBottom: SIZES.padding.sm,
    paddingHorizontal: SIZES.padding.md,
  },
  backBtn: { paddingVertical: 4, paddingHorizontal: 4 },
  backText: { color: COLORS.primary, fontSize: SIZES.font.sm, fontWeight: TYPOGRAPHY.weight.semiBold },
  topBarTitle: {
    fontSize: SIZES.font.md,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    letterSpacing: TYPOGRAPHY.letterSpacing.wider,
    textTransform: "uppercase",
  },

  navWrapper: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  nav: {
    paddingHorizontal: SIZES.padding.sm,
    gap: 4,
  },
  navItem: {
    paddingHorizontal: SIZES.padding.md,
    paddingVertical: SIZES.padding.sm + 2,
    position: "relative",
  },
  navItemActive: {},
  navLabel: {
    fontSize: SIZES.font.sm,
    fontWeight: TYPOGRAPHY.weight.medium,
    color: COLORS.textSecondary,
  },
  navLabelActive: {
    color: COLORS.primary,
    fontWeight: TYPOGRAPHY.weight.bold,
  },
  navUnderline: {
    position: "absolute",
    bottom: 0,
    left: SIZES.padding.md,
    right: SIZES.padding.md,
    height: 2,
    backgroundColor: COLORS.primary,
    borderRadius: 1,
  },
});
