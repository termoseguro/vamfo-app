/**
 * Admin — Precos / Pricing Config
 *
 * Painel central de precos editaveis pelo admin. Tres secoes:
 *
 *   1. CUSTOS DAS ACOES (em coins)
 *      Tabela pricing_config (Boost, Passaporte, Rewind, Reveal, etc).
 *      Editavel via admin_update_pricing(key, value).
 *
 *   2. PACOTES DE COINS (loja interna)
 *      coin_packages: nome, qtd de coins, preco em R$, ordem.
 *      Editavel via admin_update_coin_package().
 *      O preco em R$ aqui e usado SO COMO REFERENCIA / fallback web.
 *      Em iOS/Android, o preco real vem do App Store / Play Store via
 *      RevenueCat. Aviso visual destaca isso.
 *
 *   3. LIMITES DOS PLANOS (Free / Super / Max)
 *      plan_definitions: likes diarios, mensagens IA, piques, bonus.
 *      Editavel via admin_update_plan_definition().
 *      O preco em R$ tambem e referencia — Apple/Google mandam.
 *
 *  IMPORTANTE para o admin:
 *    O preco mensal cobrado pela assinatura (Super R$29,90 / Max R$59,90)
 *    NAO pode ser alterado por aqui. Apple e Google exigem que toda
 *    cobranca recorrente seja gerenciada nos paineis App Store Connect
 *    e Google Play Console. Veja o aviso no topo da secao 3.
 */

import { useCallback, useEffect, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  Alert,
  ActivityIndicator,
  RefreshControl,
  Switch,
} from "react-native";
import { supabase } from "../../lib/supabase";
import PressableScale from "../../components/PressableScale";
import { COLORS, SIZES, TYPOGRAPHY } from "../../lib/theme";

/* ─────────────────────────── tipos ─────────────────────────── */

type PricingRow = {
  key:        string;
  value:      number;
  label_pt:   string;
  category:   string;
  updated_at: string;
};

type CoinPackage = {
  id:          string;
  label_pt:    string;
  coins:       number;
  price_brl:   number;
  is_featured: boolean;
  is_active:   boolean;
  sort_order:  number;
};

type PlanDef = {
  id:                       "free" | "super" | "max";
  label_pt:                 string;
  price_brl:                number | null;
  likes_per_day:            number | null;
  ai_messages_per_day:      number;
  can_see_who_liked:        "none" | "partial" | "full";
  can_undo_swipe:           boolean;
  can_use_incognito:        boolean;
  weekly_free_piques:       number;
  monthly_coins_bonus:      number;
  featured_boosts_per_week: number;
  battle_pass_premium:      boolean;
};

/* ─────────────────────────── tela ──────────────────────────── */

export default function AdminPricing() {
  const [pricing, setPricing] = useState<PricingRow[]>([]);
  const [packages, setPackages] = useState<CoinPackage[]>([]);
  const [plans, setPlans] = useState<PlanDef[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  /* ── load ── */
  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    const [pricingRes, pkgRes, planRes] = await Promise.all([
      supabase.rpc("get_pricing_config"),
      supabase.from("coin_packages").select("*").order("sort_order"),
      supabase.from("plan_definitions").select("*").order("price_brl", { ascending: true, nullsFirst: true }),
    ]);

    if (pricingRes.data) setPricing(pricingRes.data as PricingRow[]);
    if (pkgRes.data)     setPackages(pkgRes.data as CoinPackage[]);
    if (planRes.data)    setPlans(planRes.data as PlanDef[]);

    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={COLORS.primary} size="large" />
      </View>
    );
  }

  /* ── group pricing por categoria ── */
  const grouped: Record<string, PricingRow[]> = {};
  for (const r of pricing) {
    (grouped[r.category] ??= []).push(r);
  }

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.scroll}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => { setRefreshing(true); load(true); }}
          tintColor={COLORS.primary}
        />
      }
    >
      <View style={styles.inner}>

        {/* ── 1. CUSTOS DAS ACOES ── */}
        <Text style={styles.h1}>Custos das Acoes (em coins)</Text>
        <Text style={styles.h1Sub}>
          Quanto cada acao premium custa em Vamfo Coins. Vale para todos os usuarios.
          Mudancas afetam imediatamente — sem deploy.
        </Text>

        {Object.entries(grouped).map(([cat, rows]) => (
          <View key={cat} style={styles.categoryBlock}>
            <Text style={styles.h2}>{prettyCategory(cat)}</Text>
            {rows.map((row) => (
              <PricingItem
                key={row.key}
                row={row}
                onSaved={(updated) => {
                  setPricing((prev) =>
                    prev.map((r) => (r.key === updated.key ? { ...r, value: updated.value } : r)),
                  );
                }}
              />
            ))}
          </View>
        ))}

        {/* ── 2. PACOTES DE COINS ── */}
        <Text style={[styles.h1, { marginTop: 32 }]}>Pacotes de Coins (Loja)</Text>
        <Text style={styles.h1Sub}>
          Quantidade de coins e preco em R$ de cada pacote. Em iOS/Android, o preco real
          e definido na App Store / Play Store — esse valor vale como fallback no web.
        </Text>

        {packages.map((pkg) => (
          <CoinPackageItem
            key={pkg.id}
            pkg={pkg}
            onSaved={(updated) => {
              setPackages((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
            }}
          />
        ))}

        {/* ── 3. LIMITES DOS PLANOS ── */}
        <Text style={[styles.h1, { marginTop: 32 }]}>Limites dos Planos</Text>
        <Text style={styles.h1Sub}>
          Free / Super / Max — quantos likes por dia, quantas mensagens IA, bonus mensal, etc.
        </Text>

        <View style={styles.warningBox}>
          <Text style={styles.warningTitle}>Aviso sobre preco de assinatura</Text>
          <Text style={styles.warningText}>
            O preco em R$ das assinaturas Super e Max NAO pode ser alterado por aqui.
            Apple e Google exigem que todo preco de cobranca recorrente seja configurado
            no App Store Connect e no Google Play Console. O valor que voce ve abaixo
            (price_brl) e usado apenas como referencia interna e como fallback no web.
          </Text>
        </View>

        {plans.map((plan) => (
          <PlanItem
            key={plan.id}
            plan={plan}
            onSaved={(updated) => {
              setPlans((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
            }}
          />
        ))}
      </View>
    </ScrollView>
  );
}

function prettyCategory(c: string): string {
  switch (c) {
    case "pista":  return "Pista";
    case "radar":  return "Radar";
    case "pique":  return "Pique";
    default:       return c.charAt(0).toUpperCase() + c.slice(1);
  }
}

/* ─────────────────────────── pricing item ───────────────────── */

function PricingItem({
  row,
  onSaved,
}: {
  row: PricingRow;
  onSaved: (r: PricingRow) => void;
}) {
  const [value, setValue] = useState(String(row.value));
  const [saving, setSaving] = useState(false);

  const dirty = value !== String(row.value);

  async function save() {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) {
      Alert.alert("Valor invalido", "Digite um numero >= 0.");
      return;
    }
    setSaving(true);
    const { data, error } = await supabase.rpc("admin_update_pricing", {
      p_key: row.key, p_value: n,
    });
    setSaving(false);
    if (error || (data && (data as any).success === false)) {
      Alert.alert("Erro", error?.message ?? (data as any)?.error ?? "Falha ao salvar.");
      return;
    }
    onSaved({ ...row, value: n });
    Alert.alert("Salvo", `${row.label_pt}: ${n} coins`);
  }

  return (
    <View style={styles.row}>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowLabel}>{row.label_pt}</Text>
        <Text style={styles.rowKey}>{row.key}</Text>
      </View>
      <TextInput
        value={value}
        onChangeText={setValue}
        keyboardType="number-pad"
        style={styles.input}
        placeholderTextColor={COLORS.textDisabled}
      />
      <Text style={styles.inputSuffix}>coins</Text>
      <PressableScale
        style={[styles.saveBtn, !dirty && styles.saveBtnDisabled]}
        onPress={save}
        disabled={!dirty || saving}
      >
        <Text style={styles.saveBtnText}>{saving ? "..." : "Salvar"}</Text>
      </PressableScale>
    </View>
  );
}

/* ─────────────────────────── package item ───────────────────── */

function CoinPackageItem({
  pkg,
  onSaved,
}: {
  pkg: CoinPackage;
  onSaved: (p: CoinPackage) => void;
}) {
  const [label, setLabel] = useState(pkg.label_pt);
  const [coins, setCoins] = useState(String(pkg.coins));
  const [priceBrl, setPriceBrl] = useState(String(pkg.price_brl));
  const [isFeatured, setIsFeatured] = useState(pkg.is_featured);
  const [isActive, setIsActive] = useState(pkg.is_active);
  const [sortOrder, setSortOrder] = useState(String(pkg.sort_order));
  const [saving, setSaving] = useState(false);

  async function save() {
    const c = Number(coins);
    const p = Number(priceBrl);
    const s = Number(sortOrder);
    if (!Number.isFinite(c) || c <= 0 || !Number.isFinite(p) || p < 0 || !Number.isFinite(s)) {
      Alert.alert("Valores invalidos", "Cheque coins / preco / ordem.");
      return;
    }
    setSaving(true);
    const { data, error } = await supabase.rpc("admin_update_coin_package", {
      p_id:          pkg.id,
      p_label_pt:    label,
      p_coins:       c,
      p_price_brl:   p,
      p_is_featured: isFeatured,
      p_is_active:   isActive,
      p_sort_order:  s,
    });
    setSaving(false);
    if (error || (data && (data as any).success === false)) {
      Alert.alert("Erro", error?.message ?? (data as any)?.error ?? "Falha ao salvar.");
      return;
    }
    onSaved({
      ...pkg,
      label_pt:    label,
      coins:       c,
      price_brl:   p,
      is_featured: isFeatured,
      is_active:   isActive,
      sort_order:  s,
    });
    Alert.alert("Salvo", `Pacote ${pkg.id} atualizado.`);
  }

  return (
    <View style={styles.cardBlock}>
      <Text style={styles.cardId}>id: {pkg.id}</Text>

      <Field label="Nome (label_pt)">
        <TextInput value={label} onChangeText={setLabel} style={styles.fullInput} placeholderTextColor={COLORS.textDisabled} />
      </Field>

      <View style={styles.fieldRow}>
        <Field label="Coins" style={{ flex: 1 }}>
          <TextInput value={coins} onChangeText={setCoins} keyboardType="number-pad" style={styles.fullInput} placeholderTextColor={COLORS.textDisabled} />
        </Field>
        <Field label="Preco (R$) — fallback web" style={{ flex: 1 }}>
          <TextInput value={priceBrl} onChangeText={setPriceBrl} keyboardType="decimal-pad" style={styles.fullInput} placeholderTextColor={COLORS.textDisabled} />
        </Field>
      </View>

      <View style={styles.fieldRow}>
        <Field label="Ordem" style={{ flex: 1 }}>
          <TextInput value={sortOrder} onChangeText={setSortOrder} keyboardType="number-pad" style={styles.fullInput} placeholderTextColor={COLORS.textDisabled} />
        </Field>
        <View style={{ flex: 1, gap: 6 }}>
          <ToggleRow label="Destaque" value={isFeatured} onChange={setIsFeatured} />
          <ToggleRow label="Ativo"    value={isActive}   onChange={setIsActive} />
        </View>
      </View>

      <PressableScale style={styles.fullSaveBtn} onPress={save} disabled={saving}>
        <Text style={styles.fullSaveBtnText}>{saving ? "Salvando..." : "Salvar pacote"}</Text>
      </PressableScale>
    </View>
  );
}

/* ─────────────────────────── plan item ───────────────────── */

function PlanItem({
  plan,
  onSaved,
}: {
  plan: PlanDef;
  onSaved: (p: PlanDef) => void;
}) {
  const [label, setLabel]                       = useState(plan.label_pt);
  const [priceBrl, setPriceBrl]                 = useState(String(plan.price_brl ?? ""));
  const [likes, setLikes]                       = useState(plan.likes_per_day == null ? "" : String(plan.likes_per_day));
  const [aiMsgs, setAiMsgs]                     = useState(String(plan.ai_messages_per_day));
  const [whoLiked, setWhoLiked]                 = useState<"none" | "partial" | "full">(plan.can_see_who_liked);
  const [canUndo, setCanUndo]                   = useState(plan.can_undo_swipe);
  const [canIncognito, setCanIncognito]         = useState(plan.can_use_incognito);
  const [piques, setPiques]                     = useState(String(plan.weekly_free_piques));
  const [coinsBonus, setCoinsBonus]             = useState(String(plan.monthly_coins_bonus));
  const [boosts, setBoosts]                     = useState(String(plan.featured_boosts_per_week));
  const [bp, setBp]                             = useState(plan.battle_pass_premium);
  const [saving, setSaving]                     = useState(false);

  async function save() {
    const ld = likes === "" ? null : Number(likes);
    const ai = Number(aiMsgs);
    const pq = Number(piques);
    const cb = Number(coinsBonus);
    const bo = Number(boosts);
    const pr = priceBrl === "" ? null : Number(priceBrl);
    if (
      (ld != null && (!Number.isFinite(ld) || ld < 0)) ||
      !Number.isFinite(ai) || !Number.isFinite(pq) || !Number.isFinite(cb) || !Number.isFinite(bo) ||
      (pr != null && (!Number.isFinite(pr) || pr < 0))
    ) {
      Alert.alert("Valores invalidos", "Cheque os campos numericos.");
      return;
    }
    setSaving(true);
    const { data, error } = await supabase.rpc("admin_update_plan_definition", {
      p_id:                       plan.id,
      p_label_pt:                 label,
      p_price_brl:                pr,
      p_likes_per_day:            ld,
      p_ai_messages_per_day:      ai,
      p_can_see_who_liked:        whoLiked,
      p_can_undo_swipe:           canUndo,
      p_can_use_incognito:        canIncognito,
      p_weekly_free_piques:       pq,
      p_monthly_coins_bonus:      cb,
      p_featured_boosts_per_week: bo,
      p_battle_pass_premium:      bp,
    });
    setSaving(false);
    if (error || (data && (data as any).success === false)) {
      Alert.alert("Erro", error?.message ?? (data as any)?.error ?? "Falha ao salvar.");
      return;
    }
    onSaved({
      ...plan,
      label_pt:                 label,
      price_brl:                pr,
      likes_per_day:            ld,
      ai_messages_per_day:      ai,
      can_see_who_liked:        whoLiked,
      can_undo_swipe:           canUndo,
      can_use_incognito:        canIncognito,
      weekly_free_piques:       pq,
      monthly_coins_bonus:      cb,
      featured_boosts_per_week: bo,
      battle_pass_premium:      bp,
    });
    Alert.alert("Salvo", `Plano ${plan.id} atualizado.`);
  }

  return (
    <View style={styles.cardBlock}>
      <Text style={styles.cardId}>plano: {plan.id.toUpperCase()}</Text>

      <Field label="Nome de exibicao">
        <TextInput value={label} onChangeText={setLabel} style={styles.fullInput} placeholderTextColor={COLORS.textDisabled} />
      </Field>

      <Field label="Preco (R$) — REFERENCIA / fallback web">
        <TextInput
          value={priceBrl}
          onChangeText={setPriceBrl}
          keyboardType="decimal-pad"
          placeholder="(vazio = grátis)"
          style={styles.fullInput}
          placeholderTextColor={COLORS.textDisabled}
        />
      </Field>

      <View style={styles.fieldRow}>
        <Field label="Likes por dia (vazio = ilimitado)" style={{ flex: 1 }}>
          <TextInput value={likes} onChangeText={setLikes} keyboardType="number-pad" placeholder="ilimitado" style={styles.fullInput} placeholderTextColor={COLORS.textDisabled} />
        </Field>
        <Field label="Mensagens IA / dia" style={{ flex: 1 }}>
          <TextInput value={aiMsgs} onChangeText={setAiMsgs} keyboardType="number-pad" style={styles.fullInput} placeholderTextColor={COLORS.textDisabled} />
        </Field>
      </View>

      <Field label="Quem me Curtiu">
        <View style={styles.segmented}>
          {(["none", "partial", "full"] as const).map((v) => (
            <PressableScale
              key={v}
              style={[styles.segBtn, whoLiked === v && styles.segBtnActive]}
              onPress={() => setWhoLiked(v)}
            >
              <Text style={[styles.segBtnText, whoLiked === v && styles.segBtnTextActive]}>
                {v === "none" ? "Nenhum" : v === "partial" ? "Borrado" : "Completo"}
              </Text>
            </PressableScale>
          ))}
        </View>
      </Field>

      <View style={styles.fieldRow}>
        <Field label="Piques semanais" style={{ flex: 1 }}>
          <TextInput value={piques} onChangeText={setPiques} keyboardType="number-pad" style={styles.fullInput} placeholderTextColor={COLORS.textDisabled} />
        </Field>
        <Field label="Bonus mensal coins" style={{ flex: 1 }}>
          <TextInput value={coinsBonus} onChangeText={setCoinsBonus} keyboardType="number-pad" style={styles.fullInput} placeholderTextColor={COLORS.textDisabled} />
        </Field>
        <Field label="Boosts/semana" style={{ flex: 1 }}>
          <TextInput value={boosts} onChangeText={setBoosts} keyboardType="number-pad" style={styles.fullInput} placeholderTextColor={COLORS.textDisabled} />
        </Field>
      </View>

      <ToggleRow label="Pode Voltar Atras (rewind ilimitado)" value={canUndo} onChange={setCanUndo} />
      <ToggleRow label="Modo Incognito" value={canIncognito} onChange={setCanIncognito} />
      <ToggleRow label="Battle Pass premium" value={bp} onChange={setBp} />

      <PressableScale style={styles.fullSaveBtn} onPress={save} disabled={saving}>
        <Text style={styles.fullSaveBtnText}>{saving ? "Salvando..." : "Salvar plano"}</Text>
      </PressableScale>
    </View>
  );
}

/* ─────────────────────────── helpers ─────────────────────── */

function Field({
  label,
  children,
  style,
}: {
  label:    string;
  children: React.ReactNode;
  style?:   any;
}) {
  return (
    <View style={[{ marginBottom: 10 }, style]}>
      <Text style={styles.fieldLabel}>{label}</Text>
      {children}
    </View>
  );
}

function ToggleRow({
  label,
  value,
  onChange,
}: {
  label:    string;
  value:    boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <View style={styles.toggleRow}>
      <Text style={styles.toggleLabel}>{label}</Text>
      <Switch
        value={value}
        onValueChange={onChange}
        trackColor={{ false: COLORS.border, true: COLORS.primary }}
        thumbColor="#fff"
      />
    </View>
  );
}

/* ─────────────────────────── styles ───────────────────── */

const styles = StyleSheet.create({
  root:   { flex: 1, backgroundColor: COLORS.background },
  scroll: { padding: SIZES.padding.md, paddingBottom: 64 },
  inner:  { maxWidth: 720, width: "100%", alignSelf: "center" },
  center: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: COLORS.background },

  h1: {
    fontSize: SIZES.font.lg,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    color: COLORS.text,
    marginTop: SIZES.padding.sm,
  },
  h1Sub: {
    fontSize: SIZES.font.xs,
    color: COLORS.textSecondary,
    marginBottom: SIZES.padding.md,
    lineHeight: 17,
  },
  h2: {
    fontSize: SIZES.font.xs,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.textSecondary,
    textTransform: "uppercase",
    letterSpacing: TYPOGRAPHY.letterSpacing.wider,
    marginTop: SIZES.padding.md,
    marginBottom: SIZES.gap.sm,
  },

  categoryBlock: {
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.lg,
    borderWidth: 1, borderColor: COLORS.border,
    padding: SIZES.padding.md,
    marginBottom: SIZES.padding.sm,
  },

  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderSubtle,
  },
  rowLabel: {
    fontSize: SIZES.font.sm,
    color: COLORS.text,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },
  rowKey: {
    fontSize: 10,
    color: COLORS.textDisabled,
    fontFamily: "monospace",
  },
  input: {
    width: 70,
    backgroundColor: COLORS.surfaceHigh,
    borderRadius: SIZES.radius.sm,
    borderWidth: 1, borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: COLORS.text,
    fontSize: SIZES.font.sm,
    fontWeight: TYPOGRAPHY.weight.bold,
    textAlign: "center",
  },
  inputSuffix: {
    fontSize: 11,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weight.medium,
  },
  saveBtn: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: SIZES.radius.md,
  },
  saveBtnDisabled: {
    backgroundColor: COLORS.surfaceHigh,
  },
  saveBtnText: {
    color: "#fff",
    fontWeight: TYPOGRAPHY.weight.bold,
    fontSize: SIZES.font.xs,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },

  warningBox: {
    backgroundColor: COLORS.warningSurface,
    borderRadius: SIZES.radius.lg,
    borderWidth: 1,
    borderColor: COLORS.warning,
    padding: SIZES.padding.md,
    marginBottom: SIZES.padding.md,
  },
  warningTitle: {
    color: COLORS.warning,
    fontSize: SIZES.font.sm,
    fontWeight: TYPOGRAPHY.weight.extraBold,
    marginBottom: 6,
  },
  warningText: {
    color: COLORS.text,
    fontSize: SIZES.font.xs,
    lineHeight: 17,
  },

  cardBlock: {
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.lg,
    borderWidth: 1, borderColor: COLORS.border,
    padding: SIZES.padding.md,
    marginBottom: SIZES.padding.sm,
  },
  cardId: {
    fontSize: 10,
    color: COLORS.textDisabled,
    textTransform: "uppercase",
    letterSpacing: 1,
    marginBottom: 8,
    fontFamily: "monospace",
  },

  fieldLabel: {
    fontSize: 11,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weight.bold,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  fieldRow: {
    flexDirection: "row",
    gap: 8,
  },
  fullInput: {
    backgroundColor: COLORS.surfaceHigh,
    borderRadius: SIZES.radius.sm,
    borderWidth: 1, borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 10,
    color: COLORS.text,
    fontSize: SIZES.font.sm,
  },
  fullSaveBtn: {
    marginTop: 12,
    backgroundColor: COLORS.primary,
    paddingVertical: 12,
    borderRadius: SIZES.radius.md,
    alignItems: "center",
  },
  fullSaveBtnText: {
    color: "#fff",
    fontWeight: TYPOGRAPHY.weight.extraBold,
    fontSize: SIZES.font.sm,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },

  segmented: {
    flexDirection: "row",
    gap: 6,
  },
  segBtn: {
    flex: 1,
    backgroundColor: COLORS.surfaceHigh,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius.sm,
    paddingVertical: 10,
    alignItems: "center",
  },
  segBtnActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  segBtnText: {
    fontSize: 12,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },
  segBtnTextActive: { color: "#fff" },

  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 6,
  },
  toggleLabel: {
    fontSize: SIZES.font.sm,
    color: COLORS.text,
    flex: 1,
  },
});
