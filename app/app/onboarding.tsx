/**
 * app/app/onboarding.tsx
 *
 * Progressive Onboarding — VAMFO
 * High-end, Premium SaaS aesthetic. One question per screen.
 * Reanimated v4 slide-in transitions (forward = from right, back = from left).
 *
 * Steps:
 *  0 — Nome
 *  1 — Data de nascimento
 *  2 — Gênero + toggle visibilidade
 *  3 — Orientação (multi-select)
 *  4 — Interesse (quem quer ver)
 */

import { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Switch,
  StyleSheet,
  Platform,
  ActivityIndicator,
  Dimensions,
  Animated,
  KeyboardAvoidingView,
  ScrollView,
  Image,
  Alert,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import RAnimated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useAuth } from "../lib/AuthProvider";
import { supabase } from "../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../lib/theme";
import { BirthdayPicker } from "../lib/BirthdayPicker";

const SCREEN_W    = Dimensions.get("window").width;
const TOTAL_STEPS = 6; // 0–4: perfil · 5: fotos

// ─── Haptics (graceful degradation) ──────────────────────────
let Haptics: any = null;
try { Haptics = require("expo-haptics"); } catch (_) {}
const selectionFeedback = () => Haptics?.selectionAsync().catch(() => {});
const lightImpact       = () => Haptics?.impactAsync("light").catch(() => {});

// ─── Slide container ─────────────────────────────────────────
// key={step} forces remount on step change → fresh animation.
// direction determines whether we slide in from right or left.
function StepSlide({
  children,
  direction,
}: {
  children: React.ReactNode;
  direction: "forward" | "back";
}) {
  const startX = direction === "forward" ? SCREEN_W * 0.32 : -SCREEN_W * 0.32;
  const x      = useSharedValue(startX);
  const opacity = useSharedValue(0);

  useEffect(() => {
    x.value      = withSpring(0, { damping: 22, stiffness: 240, mass: 0.75 });
    opacity.value = withTiming(1, { duration: 200 });
  }, []);

  const animStyle = useAnimatedStyle(() => ({
    flex: 1,
    transform: [{ translateX: x.value }],
    opacity: opacity.value,
  }));

  return <RAnimated.View style={animStyle}>{children}</RAnimated.View>;
}

// ─── Shared: Title block ─────────────────────────────────────
function StepTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <View style={sc.titleBlock}>
      <Text style={sc.title}>{title}</Text>
      {subtitle ? <Text style={sc.subtitle}>{subtitle}</Text> : null}
    </View>
  );
}

// ─── Shared: Selection row ────────────────────────────────────
// Opaque full-width row com anel de check à direita.
// Estética Hinge: borda ativada em primary, fundo primarySurface.
function SelectRow({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      style={[sc.row, selected && sc.rowActive]}
      onPress={onPress}
      activeOpacity={0.72}
    >
      <Text style={[sc.rowLabel, selected && sc.rowLabelActive]}>{label}</Text>
      <View style={[sc.checkRing, selected && sc.checkRingActive]}>
        {selected && <Text style={sc.checkMark}>✓</Text>}
      </View>
    </TouchableOpacity>
  );
}

// ─── Step 0: Nome ────────────────────────────────────────────
function StepName({
  value,
  onChange,
}: {
  value: string;
  onChange: (t: string) => void;
}) {
  return (
    <View>
      <StepTitle
        title={"Como quer\nser chamado?"}
        subtitle="Seu nome ou apelido — algo que seja você."
      />
      <TextInput
        style={sc.nameInput}
        value={value}
        onChangeText={onChange}
        placeholder="Seu nome"
        placeholderTextColor={COLORS.textDisabled}
        autoFocus
        autoCapitalize="words"
        maxLength={60}
        returnKeyType="done"
        selectionColor={COLORS.primary}
      />
    </View>
  );
}

// ─── Step 1: Data de nascimento ───────────────────────────────
// 18+ obrigatório. O picker nativo já restringe os anos, mas no web
// o <input type=date> aceita digitação livre — validamos aqui E no
// banco (trigger da migration 057). Defesa em profundidade.
export function ageFromBirthday(value: string): number | null {
  if (!value) return null;
  const birth = new Date(value);
  if (isNaN(birth.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const m = now.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) age--;
  return age;
}

function StepBirthday({
  value,
  onChange,
}: {
  value: string;
  onChange: (d: string) => void;
}) {
  const age = ageFromBirthday(value);
  const underage = age !== null && age < 18;

  return (
    <View>
      <StepTitle
        title={"Quando\nvocê nasceu?"}
        subtitle="Sua idade será exibida no perfil."
      />
      <BirthdayPicker value={value} onChange={onChange} />
      {underage && (
        <View style={sc.ageWarn}>
          <Text style={sc.ageWarnText}>
            O VAMFO é exclusivo para maiores de 18 anos.
          </Text>
        </View>
      )}
    </View>
  );
}

// ─── Step 2: Gênero ───────────────────────────────────────────
const GENDER_OPTIONS = [
  { value: "male",       label: "Homem" },
  { value: "female",     label: "Mulher" },
  { value: "non_binary", label: "Não-binário" },
];

function StepGender({
  gender,
  setGender,
  showGender,
  setShowGender,
}: {
  gender: string;
  setGender: (v: string) => void;
  showGender: boolean;
  setShowGender: (v: boolean) => void;
}) {
  return (
    <View>
      <StepTitle title={"Como você\nse identifica?"} />
      {GENDER_OPTIONS.map((opt) => (
        <SelectRow
          key={opt.value}
          label={opt.label}
          selected={gender === opt.value}
          onPress={() => { selectionFeedback(); setGender(opt.value); }}
        />
      ))}

      {/* Toggle — visibilidade do gênero */}
      <View style={sc.toggleRow}>
        <View style={sc.toggleTextBlock}>
          <Text style={sc.toggleLabel}>Mostrar no meu perfil</Text>
          <Text style={sc.toggleCaption}>Outros usuários verão seu gênero.</Text>
        </View>
        <Switch
          value={showGender}
          onValueChange={(v) => { selectionFeedback(); setShowGender(v); }}
          trackColor={{ false: COLORS.border, true: COLORS.primary }}
          thumbColor="#FFFFFF"
          ios_backgroundColor={COLORS.border}
        />
      </View>
    </View>
  );
}

// ─── Step 3: Orientação sexual (multi-select) ─────────────────
const ORIENTATION_OPTIONS = [
  { value: "straight",  label: "Heterossexual" },
  { value: "gay",       label: "Gay" },
  { value: "lesbian",   label: "Lésbica" },
  { value: "bisexual",  label: "Bissexual" },
  { value: "pansexual", label: "Pansexual" },
];

function StepOrientation({
  orientation,
  setOrientation,
  skipped,
  setSkipped,
}: {
  orientation: string[];
  setOrientation: (v: string[]) => void;
  skipped: boolean;
  setSkipped: (v: boolean) => void;
}) {
  function toggle(val: string) {
    selectionFeedback();
    setSkipped(false);
    setOrientation(
      orientation.includes(val)
        ? orientation.filter((v) => v !== val)
        : [...orientation, val]
    );
  }

  function toggleSkip() {
    selectionFeedback();
    setSkipped(!skipped);
    if (!skipped) setOrientation([]);
  }

  return (
    <View>
      <StepTitle
        title={"Com quem você\nse conecta?"}
        subtitle="Opcional — rótulos são seus, não nossos. Você pode selecionar mais de um, ou nenhum."
      />
      {ORIENTATION_OPTIONS.map((opt) => (
        <SelectRow
          key={opt.value}
          label={opt.label}
          selected={orientation.includes(opt.value)}
          onPress={() => toggle(opt.value)}
        />
      ))}
      <SelectRow
        label="Prefiro não rotular"
        selected={skipped}
        onPress={toggleSkip}
      />
    </View>
  );
}

// ─── Step 4: Interesse ────────────────────────────────────────
// "other" no banco = "quero ver todos" (ver discovery: v_my_preference = 'other')
const INTEREST_OPTIONS = [
  { value: "female",     label: "Mulheres" },
  { value: "male",       label: "Homens" },
  { value: "non_binary", label: "Não-binários" },
  { value: "other",      label: "Todos" },
];

function StepInterest({
  preference,
  setPreference,
}: {
  preference: string;
  setPreference: (v: string) => void;
}) {
  return (
    <View>
      <StepTitle title={"Quero\nconhecer..."} />
      {INTEREST_OPTIONS.map((opt) => (
        <SelectRow
          key={opt.value}
          label={opt.label}
          selected={preference === opt.value}
          onPress={() => { selectionFeedback(); setPreference(opt.value); }}
        />
      ))}
    </View>
  );
}

// ─── Step 5: Fotos ────────────────────────────────────────────
// 3 slots exibidos no onboarding (posições 1–3).
// Posição 1 é obrigatória para liberar o CTA.
// Cada slot tem proporção 4:5 — mesmo aspect-ratio dos cards da Pista.
const PHOTO_SLOTS = [1, 2, 3];

type OnboardingPhoto = {
  position: number;
  localUri: string;   // URI local (pré-upload)
  path:     string;   // path no Supabase Storage (pós-upload)
};

function StepPhotos({
  userId,
  photos,
  onPhotosChange,
}: {
  userId:          string;
  photos:          OnboardingPhoto[];
  onPhotosChange:  (p: OnboardingPhoto[]) => void;
}) {
  const [uploading, setUploading] = useState<number | null>(null);

  function getSlotPhoto(pos: number) {
    return photos.find((p) => p.position === pos) ?? null;
  }

  async function pickPhoto(position: number) {
    // ── Permissão ─────────────────────────────────────────────────
    // CRÍTICO: No web (iOS Safari/Chrome), qualquer `await` antes de
    // launchImageLibraryAsync quebra a cadeia de gesto do usuário e
    // o Safari bloqueia o file picker silenciosamente.
    // Solução: verificar permissão SOMENTE em nativo.
    if (Platform.OS !== "web") {
      try {
        const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
        // "limited" = acesso parcial (iOS 14+) — ainda permite abrir galeria
        if (status !== "granted" && status !== "limited") {
          Alert.alert(
            "Permissão necessária",
            "Para adicionar fotos, vá em Ajustes > VAMFO e permita o acesso à Fotos.",
            [{ text: "OK" }]
          );
          return;
        }
      } catch {
        // ignora — Expo Go pode não ter o módulo
      }
    }

    // ── Abre galeria ──────────────────────────────────────────────
    // allowsEditing + aspect só funciona em nativo; no web é ignorado
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: Platform.OS !== "web",
      aspect: [4, 5],
      quality: 0.85,
    });

    if (result.canceled) return;
    const asset = result.assets[0];
    const uri   = asset.uri;

    setUploading(position);
    try {
      // ── Obter blob ────────────────────────────────────────────────
      // No web iOS, `fetch(blobUri)` pode falhar em Safari.
      // Se o ImagePicker retornou o File nativo, usamos diretamente.
      let blob: Blob;
      const webFile = (asset as any).file as File | undefined;
      if (webFile) {
        blob = webFile;
      } else {
        const response = await fetch(uri);
        blob = await response.blob();
      }

      const filePath = `${userId}/ob_photo_${position}_${Date.now()}.jpg`;

      // Remove foto antiga do storage se existia
      const existing = getSlotPhoto(position);
      if (existing?.path) {
        await supabase.storage.from("profile-photos").remove([existing.path]);
        // Remove do banco também
        await supabase.from("profile_photos")
          .delete()
          .eq("user_id", userId)
          .eq("position", position);
      }

      const { error: uploadErr } = await supabase.storage
        .from("profile-photos")
        .upload(filePath, blob, { contentType: "image/jpeg" });

      if (uploadErr) {
        Alert.alert("Erro no upload", uploadErr.message);
        return;
      }

      await supabase.from("profile_photos").insert({
        user_id:    userId,
        photo_path: filePath,
        position,
      });

      const updated = photos.filter((p) => p.position !== position);
      onPhotosChange([...updated, { position, localUri: uri, path: filePath }]);
    } catch (e: any) {
      Alert.alert("Erro", "Não foi possível enviar a foto. Tente novamente.");
    } finally {
      setUploading(null);
    }
  }

  async function removePhoto(position: number) {
    const photo = getSlotPhoto(position);
    if (!photo) return;
    await supabase.storage.from("profile-photos").remove([photo.path]);
    await supabase.from("profile_photos")
      .delete()
      .eq("user_id", userId)
      .eq("position", position);
    onPhotosChange(photos.filter((p) => p.position !== position));
  }

  return (
    <View>
      <StepTitle
        title={"Suas melhores\nfotos."}
        subtitle="Você vai 3x mais matches com uma foto de rosto nítida."
      />

      <View style={ph.grid}>
        {PHOTO_SLOTS.map((pos) => {
          const photo     = getSlotPhoto(pos);
          const isLoading = uploading === pos;
          const isMain    = pos === 1;

          return (
            <View key={pos} style={ph.slotWrap}>
              <TouchableOpacity
                style={[ph.slot, isMain && ph.slotMain]}
                onPress={() => !isLoading && pickPhoto(pos)}
                activeOpacity={0.75}
              >
                {isLoading ? (
                  <ActivityIndicator color={COLORS.primary} size="large" />
                ) : photo ? (
                  <Image source={{ uri: photo.localUri }} style={ph.img} />
                ) : (
                  <View style={ph.empty}>
                    <Text style={ph.plus}>+</Text>
                    {isMain && (
                      <Text style={ph.mainLabel}>Foto principal</Text>
                    )}
                  </View>
                )}

                {/* Badge "Principal" na foto 1 quando preenchida */}
                {photo && isMain && (
                  <View style={ph.mainBadge}>
                    <Text style={ph.mainBadgeText}>Principal</Text>
                  </View>
                )}
              </TouchableOpacity>

              {/* Botão remover */}
              {photo && !isLoading && (
                <TouchableOpacity
                  style={ph.removeBtn}
                  onPress={() => removePhoto(pos)}
                  hitSlop={4}
                >
                  <Text style={ph.removeBtnText}>×</Text>
                </TouchableOpacity>
              )}
            </View>
          );
        })}
      </View>

      <Text style={ph.hint}>
        Toque em um slot para adicionar. A foto principal é obrigatória.
      </Text>
    </View>
  );
}

const ph = StyleSheet.create({
  grid: {
    flexDirection: "row",
    gap: 10,
    marginBottom: 16,
  },
  slotWrap: {
    flex: 1,
    position: "relative",
  },
  slot: {
    width: "100%",
    aspectRatio: 4 / 5,
    borderRadius: SIZES.radius.xl,
    overflow: "hidden",
    backgroundColor: COLORS.surface,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    justifyContent: "center",
    alignItems: "center",
  },
  slotMain: {
    borderColor: COLORS.primary,
    borderWidth: 1.5,
  },
  img: {
    width: "100%",
    height: "100%",
  },
  empty: {
    alignItems: "center",
    gap: 4,
  },
  plus: {
    fontSize: 32,
    color: COLORS.textDisabled,
    lineHeight: 36,
    fontWeight: TYPOGRAPHY.weight.medium,
  },
  mainLabel: {
    fontSize: 11,
    color: COLORS.primary,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    letterSpacing: 0.3,
  },
  mainBadge: {
    position: "absolute",
    bottom: 8,
    left: 8,
    backgroundColor: "rgba(0,0,0,0.55)",
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  mainBadgeText: {
    fontSize: 10,
    color: "#FFF",
    fontWeight: TYPOGRAPHY.weight.bold,
    letterSpacing: 0.3,
  },
  removeBtn: {
    position: "absolute",
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "rgba(0,0,0,0.60)",
    justifyContent: "center",
    alignItems: "center",
  },
  removeBtnText: {
    fontSize: 17,
    color: "#FFF",
    lineHeight: 21,
    fontWeight: TYPOGRAPHY.weight.bold,
  },
  hint: {
    fontSize: 12,
    color: COLORS.textDisabled,
    textAlign: "center",
    lineHeight: 18,
  },
});

// ─── Controller ───────────────────────────────────────────────
export default function Onboarding() {
  const { user, refreshProfile } = useAuth();
  const router  = useRouter();
  const insets  = useSafeAreaInsets();

  const [step,      setStep]      = useState(0);
  const [direction, setDirection] = useState<"forward" | "back">("forward");
  const [saving,    setSaving]    = useState(false);

  // Form state
  const [name,        setName]        = useState("");
  const [birthday,    setBirthday]    = useState("");
  const [gender,      setGender]      = useState("");
  const [showGender,  setShowGender]  = useState(true);
  const [orientation, setOrientation] = useState<string[]>([]);
  const [orientationSkipped, setOrientationSkipped] = useState(false);
  const [preference,  setPreference]  = useState("");
  const [photos,      setPhotos]      = useState<OnboardingPhoto[]>([]);

  // ── Progress bar (old RN Animated — interpola string de %) ──
  const progressAnim = useRef(new Animated.Value(1 / TOTAL_STEPS)).current;

  useEffect(() => {
    Animated.timing(progressAnim, {
      toValue: (step + 1) / TOTAL_STEPS,
      duration: 380,
      useNativeDriver: false,
    }).start();
  }, [step]);

  const progressWidthPct = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ["0%", "100%"],
  });

  // ── Validation ───────────────────────────────────────────────
  function canContinue(): boolean {
    switch (step) {
      case 0: return name.trim().length >= 2;
      case 1: {
        const age = ageFromBirthday(birthday);
        return age !== null && age >= 18; // 18+ obrigatório (B1)
      }
      case 2: return gender !== "";
      case 3: return orientation.length > 0 || orientationSkipped; // rótulo é opcional
      case 4: return preference !== "";
      case 5: return photos.some((p) => p.position === 1); // foto principal obrigatória
      default: return false;
    }
  }

  // ── Navigation ───────────────────────────────────────────────
  function goNext() {
    lightImpact();
    if (step === 4) {
      // Salva perfil ao avançar do step 4 → 5 (fotos)
      handleSaveProfile().then((ok) => {
        if (!ok) return; // Não avança se falhou
        setDirection("forward");
        setStep(5);
      });
      return;
    }
    if (step === 5) {
      // Fotos já foram salvas em tempo real — vai para verificação
      handleFinish();
      return;
    }
    setDirection("forward");
    setStep((s) => s + 1);
  }

  function goBack() {
    if (step === 0) return;
    setDirection("back");
    setStep((s) => s - 1);
  }

  // ── Save perfil (step 4 → 5) ─────────────────────────────────
  async function handleSaveProfile(): Promise<boolean> {
    if (!user) return false;
    setSaving(true);
    // IMPORTANTE: não enviar email (coluna não existe em public.users — fica em auth.users)
    // Não enviar profile_completion (gerenciado por trigger do banco — retorna 400 se enviado)
    const { error } = await supabase.from("users").upsert(
      {
        id:          user.id,
        name:        name.trim(),
        birthday,
        gender,
        show_gender: showGender,
        orientation,
        preference,
      },
      { onConflict: "id" }
    );
    if (error) {
      setSaving(false);
      Alert.alert("Erro ao salvar perfil", error.message);
      return false;
    }
    // NÃO chamar refreshProfile() aqui.
    // Se profile ficar não-nulo enquanto ainda estamos no onboarding,
    // o _layout.tsx redirecionaria para /(tabs) antes de chegar no step 5.
    setSaving(false);
    return true;
  }

  // ── Finalizar fluxo (step 5) ──────────────────────────────────
  async function handleFinish() {
    // Atualiza o contexto de perfil DEPOIS de navegar para não acionar
    // o routing do layout enquanto ainda estamos no onboarding.
    router.replace("/verification");
    refreshProfile(); // fire-and-forget: atualiza o contexto em background
  }

  // ── Render ───────────────────────────────────────────────────
  return (
    <KeyboardAvoidingView
      style={[s.root, { paddingTop: insets.top }]}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      {/* ── Progress bar ── */}
      <View style={s.progressTrack}>
        <Animated.View style={[s.progressFill, { width: progressWidthPct }]} />
      </View>

      {/* ── Top nav: back · step counter ── */}
      <View style={s.topNav}>
        <TouchableOpacity
          onPress={goBack}
          style={[s.backBtn, step === 0 && s.invisible]}
          disabled={step === 0}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Text style={s.backIcon}>←</Text>
        </TouchableOpacity>

        <Text style={s.stepCount}>
          {step < 5 ? `${step + 1} / 5` : "Fotos"}
        </Text>

        {/* Spacer para centralizar o contador */}
        <View style={s.backBtn} />
      </View>

      {/* ── Step content — remontado a cada step ── */}
      <StepSlide key={`${step}-${direction}`} direction={direction}>
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={s.stepContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {step === 0 && (
            <StepName value={name} onChange={setName} />
          )}
          {step === 1 && (
            <StepBirthday value={birthday} onChange={setBirthday} />
          )}
          {step === 2 && (
            <StepGender
              gender={gender}
              setGender={setGender}
              showGender={showGender}
              setShowGender={setShowGender}
            />
          )}
          {step === 3 && (
            <StepOrientation
              orientation={orientation}
              setOrientation={setOrientation}
              skipped={orientationSkipped}
              setSkipped={setOrientationSkipped}
            />
          )}
          {step === 4 && (
            <StepInterest preference={preference} setPreference={setPreference} />
          )}
          {step === 5 && user && (
            <StepPhotos
              userId={user.id}
              photos={photos}
              onPhotosChange={setPhotos}
            />
          )}
        </ScrollView>
      </StepSlide>

      {/* ── Footer: botão CTA ── */}
      <View style={[s.footer, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
        <TouchableOpacity
          style={[s.cta, (!canContinue() || (saving && step < 5)) && s.ctaDisabled]}
          onPress={goNext}
          disabled={!canContinue() || (saving && step < 5)}
          activeOpacity={0.85}
        >
          {saving && step === 4 ? (
            <ActivityIndicator color="#FFF" size="small" />
          ) : (
            <Text style={s.ctaText}>
              {step < 4 ? "Continuar" :
               step === 4 ? "Adicionar fotos →" :
               "Entrar na Pista"}
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

// ─── Shared component styles ──────────────────────────────────
const sc = StyleSheet.create({
  titleBlock: {
    marginTop: SIZES.padding.sm,
    marginBottom: SIZES.padding.xl,
  },
  title: {
    fontSize: 36,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
    lineHeight: 44,
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 15,
    color: COLORS.textSecondary,
    marginTop: 10,
    lineHeight: 22,
  },

  // Input de nome — bottom-border apenas (clean & minimal)
  nameInput: {
    fontSize: 26,
    fontWeight: TYPOGRAPHY.weight.medium,
    color: COLORS.text,
    borderBottomWidth: 1.5,
    borderBottomColor: COLORS.border,
    paddingVertical: 14,
    paddingHorizontal: 2,
    letterSpacing: 0.2,
  },

  // Selection row
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 18,
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.lg,
    marginBottom: 10,
    borderWidth: 1.5,
    borderColor: COLORS.border,
  },
  rowActive: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primarySurface,
  },
  rowLabel: {
    fontSize: 17,
    fontWeight: TYPOGRAPHY.weight.medium,
    color: COLORS.text,
  },
  rowLabelActive: {
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: COLORS.primaryLight,
  },

  // Check ring à direita da row
  checkRing: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    justifyContent: "center",
    alignItems: "center",
  },
  checkRingActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  checkMark: {
    fontSize: 12,
    color: "#FFF",
    fontWeight: TYPOGRAPHY.weight.bold,
    lineHeight: 15,
  },

  // Aviso de idade mínima (18+)
  ageWarn: {
    backgroundColor: COLORS.errorSurface,
    borderWidth: 1,
    borderColor: COLORS.error,
    borderRadius: SIZES.radius.sm,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginTop: 14,
  },
  ageWarnText: {
    color: COLORS.error,
    fontSize: 13,
    lineHeight: 19,
  },

  // Toggle row
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 20,
    paddingHorizontal: 4,
  },
  toggleTextBlock: {
    flex: 1,
    marginRight: 16,
  },
  toggleLabel: {
    fontSize: 15,
    fontWeight: TYPOGRAPHY.weight.medium,
    color: COLORS.text,
  },
  toggleCaption: {
    fontSize: 12,
    color: COLORS.textDisabled,
    marginTop: 2,
  },
});

// ─── Screen-level styles ─────────────────────────────────────
const s = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.background,
  },

  // Progress bar
  progressTrack: {
    height: 2,
    backgroundColor: COLORS.border,
    width: "100%",
  },
  progressFill: {
    height: 2,
    backgroundColor: COLORS.primary,
  },

  // Top navigation
  topNav: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SIZES.padding.md,
    height: 52,
  },
  backBtn: {
    width: 40,
    height: 40,
    justifyContent: "center",
    alignItems: "flex-start",
  },
  invisible: {
    opacity: 0,
    pointerEvents: "none" as any,
  },
  backIcon: {
    fontSize: 24,
    color: COLORS.text,
    lineHeight: 28,
  },
  stepCount: {
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weight.medium,
    color: COLORS.textSecondary,
    letterSpacing: 0.3,
  },

  // Step scroll content
  stepContent: {
    paddingHorizontal: SIZES.padding.lg,
    paddingTop: SIZES.padding.md,
    paddingBottom: SIZES.padding.xxl,
    flexGrow: 1,
  },

  // Footer CTA
  footer: {
    paddingHorizontal: SIZES.padding.lg,
    paddingTop: SIZES.padding.sm,
    backgroundColor: COLORS.background,
  },
  cta: {
    height: SIZES.component.buttonLg,
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius.xl,
    alignItems: "center",
    justifyContent: "center",
  },
  ctaDisabled: {
    opacity: 0.3,
  },
  ctaText: {
    fontSize: 17,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: "#FFF",
    letterSpacing: 0.2,
  },
});
