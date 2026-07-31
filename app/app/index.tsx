/**
 * app/index.tsx — rota raiz
 *
 * Só um spinner enquanto o _layout decide o destino (login,
 * onboarding, simulator ou tabs).
 *
 * REDE DE SEGURANÇA (31/07): esta tela já causou "carregamento
 * eterno" em produção — o roteamento não cobria a raiz e ninguém
 * saía daqui. O bug foi corrigido no _layout, mas uma tela que só
 * gira para sempre é frágil por natureza: se algo travar de novo
 * (rede lenta, sessão corrompida), o usuário fica sem saída.
 * Depois de 6s oferecemos um caminho manual em vez de um spinner
 * infinito.
 */

import { useEffect, useState } from "react";
import { ActivityIndicator, View, Text, TouchableOpacity, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { COLORS, SIZES, TYPOGRAPHY } from "../lib/theme";

export default function Index() {
  const router = useRouter();
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setStuck(true), 6000);
    return () => clearTimeout(t);
  }, []);

  return (
    <View style={s.root}>
      <ActivityIndicator size="large" color={COLORS.primary} />

      {stuck && (
        <View style={s.escape}>
          <Text style={s.text}>
            Está demorando mais que o normal.
          </Text>
          <TouchableOpacity
            style={s.btn}
            onPress={() => router.replace("/(tabs)")}
            activeOpacity={0.85}
          >
            <Text style={s.btnText}>Entrar no app</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={s.link}
            onPress={() => router.replace("/(auth)/login")}
            activeOpacity={0.7}
          >
            <Text style={s.linkText}>Fazer login novamente</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: COLORS.background,
    paddingHorizontal: SIZES.padding.lg,
  },
  escape: { marginTop: 28, alignItems: "center" },
  text: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: "center",
    marginBottom: 16,
  },
  btn: {
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius.xl,
    paddingVertical: 13,
    paddingHorizontal: 30,
  },
  btnText: {
    color: "#FFF",
    fontSize: 15,
    fontWeight: TYPOGRAPHY.weight.bold,
  },
  link: { paddingVertical: 14 },
  linkText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    textDecorationLine: "underline",
  },
});
