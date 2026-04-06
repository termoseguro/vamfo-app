/**
 * app/app/edit-profile.tsx
 *
 * Edição de Perfil — VAMFO
 * Design premium, alinhado ao design system.
 * Mesma lógica de save/load — visual completamente atualizado.
 */

import { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Switch,
  ScrollView,
  StyleSheet,
  Alert,
  ActivityIndicator,
  Animated,
  Platform,
  KeyboardAvoidingView,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useAuth } from "../lib/AuthProvider";
import { supabase } from "../lib/supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "../lib/theme";
import { PhotoUploader } from "../lib/PhotoUploader";
import { BirthdayPicker } from "../lib/BirthdayPicker";
import { HeightPicker } from "../lib/HeightPicker";
import {
  EDUCATION_OPTIONS,
  LOOKING_FOR_OPTIONS,
  ZODIAC_OPTIONS,
  SMOKING_OPTIONS,
  DRINKING_OPTIONS,
  EXERCISE_OPTIONS,
  PETS_OPTIONS,
  KIDS_OPTIONS,
  INTEREST_TAGS,
  LANGUAGE_TAGS,
  PROMPT_SUGGESTIONS,
  calculateProfileCompletion,
} from "../lib/profileOptions";

type Photo = { id: string; photo_path: string; position: number };

// ─── Haptics ──────────────────────────────────────────────────
let Haptics: any = null;
try { Haptics = require("expo-haptics"); } catch (_) {}
const selectionFeedback = () => Haptics?.selectionAsync().catch(() => {});

// ─── SelectRow — full-width row with check ring ───────────────
// Used for single/multi select with few options (gender, orientation, preference)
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
      style={[ep.row, selected && ep.rowActive]}
      onPress={() => { selectionFeedback(); onPress(); }}
      activeOpacity={0.72}
    >
      <Text style={[ep.rowLabel, selected && ep.rowLabelActive]}>{label}</Text>
      <View style={[ep.checkRing, selected && ep.checkRingActive]}>
        {selected && <Text style={ep.checkMark}>✓</Text>}
      </View>
    </TouchableOpacity>
  );
}

// ─── ChipSelector — horizontal wrap for lifestyle/tag fields ──
function ChipSelector({
  options,
  selected,
  onSelect,
  multi = false,
  maxMulti = 8,
}: {
  options: { value: string; label: string }[] | string[];
  selected: string | string[];
  onSelect: (val: any) => void;
  multi?: boolean;
  maxMulti?: number;
}) {
  const items =
    typeof options[0] === "string"
      ? (options as string[]).map((o) => ({ value: o, label: o }))
      : (options as { value: string; label: string }[]);

  return (
    <View style={ep.chipRow}>
      {items.map((opt) => {
        const isSelected = multi
          ? (selected as string[]).includes(opt.value)
          : selected === opt.value;

        return (
          <TouchableOpacity
            key={opt.value}
            style={[ep.chip, isSelected && ep.chipActive]}
            onPress={() => {
              selectionFeedback();
              if (multi) {
                const arr = selected as string[];
                if (isSelected) {
                  onSelect(arr.filter((v) => v !== opt.value));
                } else if (arr.length < maxMulti) {
                  onSelect([...arr, opt.value]);
                }
              } else {
                onSelect(isSelected ? "" : opt.value);
              }
            }}
            activeOpacity={0.72}
          >
            <Text style={[ep.chipText, isSelected && ep.chipTextActive]}>
              {opt.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

// ─── Section header ───────────────────────────────────────────
function SectionHeader({ title }: { title: string }) {
  return (
    <View style={ep.sectionHeader}>
      <Text style={ep.sectionEyebrow}>{title.toUpperCase()}</Text>
      <View style={ep.sectionLine} />
    </View>
  );
}

// ─── Field label ──────────────────────────────────────────────
function FieldLabel({ label, optional }: { label: string; optional?: boolean }) {
  return (
    <View style={ep.labelRow}>
      <Text style={ep.fieldLabel}>{label}</Text>
      {optional && <Text style={ep.fieldOptional}>opcional</Text>}
    </View>
  );
}

// ─────────────────────────────────────────────────────────────
//  MAIN COMPONENT
// ─────────────────────────────────────────────────────────────
export default function EditProfile() {
  const { user, profile, refreshProfile } = useAuth();
  const router  = useRouter();
  const insets  = useSafeAreaInsets();

  const [photos,  setPhotos]  = useState<Photo[]>([]);
  const [saving,  setSaving]  = useState(false);

  // ── Form state ────────────────────────────────────────────────
  const [name,           setName]           = useState("");
  const [nameChangesLeft, setNameChangesLeft] = useState<number>(1);
  const [bio,            setBio]            = useState("");
  const [birthday,       setBirthday]       = useState("");
  const [heightCm,       setHeightCm]       = useState("");
  const [city,           setCity]           = useState("");
  const [neighborhood,   setNeighborhood]   = useState("");
  const [jobTitle,       setJobTitle]       = useState("");

  // Identidade (migration 034)
  const [gender,      setGender]      = useState("");
  const [showGender,  setShowGender]  = useState(true);
  const [orientation, setOrientation] = useState<string[]>([]);

  // Preferências
  const [preference,  setPreference]  = useState("");
  const [education,   setEducation]   = useState("");
  const [lookingFor,  setLookingFor]  = useState("");

  // Estilo de vida
  const [zodiac,    setZodiac]    = useState("");
  const [smoking,   setSmoking]   = useState("");
  const [drinking,  setDrinking]  = useState("");
  const [exercise,  setExercise]  = useState("");
  const [pets,      setPets]      = useState("");
  const [kids,      setKids]      = useState("");

  // Interesses
  const [languages,  setLanguages]  = useState<string[]>([]);
  const [interests,  setInterests]  = useState<string[]>([]);

  // Prompts
  const [prompt1Q, setPrompt1Q] = useState("");
  const [prompt1A, setPrompt1A] = useState("");
  const [prompt2Q, setPrompt2Q] = useState("");
  const [prompt2A, setPrompt2A] = useState("");

  // ── Progress bar ──────────────────────────────────────────────
  const progressAnim = useRef(new Animated.Value(0)).current;

  // ── Load profile ──────────────────────────────────────────────
  useEffect(() => {
    if (!profile) return;
    setName(profile.name ?? "");
    setBio(profile.bio ?? "");
    setBirthday(profile.birthday ?? "");
    setHeightCm(profile.height_cm?.toString() ?? "");
    setCity(profile.city ?? "");
    setNeighborhood(profile.neighborhood ?? "");
    setJobTitle(profile.job_title ?? "");
    setGender(profile.gender ?? "");
    setShowGender(profile.show_gender ?? true);
    setOrientation(profile.orientation ?? []);
    setPreference(profile.preference ?? "");
    setEducation(profile.education ?? "");
    setLookingFor(profile.looking_for ?? "");
    setZodiac(profile.zodiac ?? "");
    setSmoking(profile.smoking ?? "");
    setDrinking(profile.drinking ?? "");
    setExercise(profile.exercise ?? "");
    setPets(profile.pets ?? "");
    setKids(profile.kids ?? "");
    setLanguages(profile.languages ?? []);
    setInterests(profile.interests ?? []);
    setPrompt1Q(profile.prompt1_question ?? "");
    setPrompt1A(profile.prompt1_answer ?? "");
    setPrompt2Q(profile.prompt2_question ?? "");
    setPrompt2A(profile.prompt2_answer ?? "");
    fetchPhotos();
  }, [profile]);

  async function fetchPhotos() {
    const [photosRes, nameRes] = await Promise.all([
      supabase.from("profile_photos").select("*").eq("user_id", user!.id).order("position"),
      supabase.from("users").select("name_changes_left").eq("id", user!.id).single(),
    ]);
    setPhotos(photosRes.data ?? []);
    setNameChangesLeft(nameRes.data?.name_changes_left ?? 1);
  }

  function getCompletion() {
    return calculateProfileCompletion({
      name: profile?.name,
      bio: profile?.bio,
      gender: profile?.gender,
      preference: profile?.preference,
      birthday,
      has_photo: photos.length > 0,
      height_cm: heightCm,
      city,
      job_title: jobTitle,
      education,
      looking_for: lookingFor,
      zodiac,
      smoking,
      drinking,
      exercise,
      pets,
      kids,
      languages,
      interests,
      prompt1_answer: prompt1A,
      prompt2_answer: prompt2A,
    });
  }

  const completion = getCompletion();

  useEffect(() => {
    Animated.timing(progressAnim, {
      toValue: completion / 100,
      duration: 500,
      useNativeDriver: false,
    }).start();
  }, [completion]);

  const progressWidth = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ["0%", "100%"],
  });

  // ── Save ──────────────────────────────────────────────────────
  async function handleSave() {
    setSaving(true);

    // Name change via RPC (validated server-side)
    const currentName = profile?.name ?? "";
    if (name.trim() !== currentName && name.trim() !== "") {
      const { data: nameRes } = await supabase.rpc("change_name", { p_name: name });
      if (!nameRes?.success) {
        const msgs: Record<string, string> = {
          invalid_length:  "O nome deve ter entre 2 e 50 caracteres.",
          invalid_chars:   "O nome não pode conter links ou @.",
          verified_locked: "Perfil verificado — o nome fica fixo para garantir autenticidade.",
          no_changes_left: "Limite de alterações de nome atingido.",
        };
        Alert.alert("Nome", msgs[nameRes?.error] ?? "Não foi possível alterar o nome.");
        setSaving(false);
        return;
      }
      setNameChangesLeft(nameRes.changes_left ?? 0);
    }

    // Profile completion reward
    await supabase.rpc("reward_profile_completion", { p_completion: completion });

    const { error } = await supabase.from("users").update({
      bio:              bio || null,
      birthday:         birthday || null,
      height_cm:        heightCm ? parseInt(heightCm) : null,
      city:             city || null,
      neighborhood:     neighborhood || null,
      job_title:        jobTitle || null,
      gender:           gender || null,
      show_gender:      showGender,
      orientation,
      preference:       preference || null,
      education:        education || null,
      looking_for:      lookingFor || null,
      zodiac:           zodiac || null,
      smoking:          smoking || null,
      drinking:         drinking || null,
      exercise:         exercise || null,
      pets:             pets || null,
      kids:             kids || null,
      languages,
      interests,
      prompt1_question: prompt1Q || null,
      prompt1_answer:   prompt1A || null,
      prompt2_question: prompt2Q || null,
      prompt2_answer:   prompt2A || null,
    }).eq("id", user!.id);

    if (error) {
      Alert.alert("Erro", error.message);
      setSaving(false);
      return;
    }

    await refreshProfile();
    setSaving(false);
    router.back();
  }

  // ── Render ────────────────────────────────────────────────────
  return (
    <KeyboardAvoidingView
      style={[ep.root, { paddingTop: insets.top }]}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
    >
      {/* Header */}
      <View style={ep.header}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={ep.backBtn}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Text style={ep.backIcon}>←</Text>
        </TouchableOpacity>
        <Text style={ep.headerTitle}>Editar Perfil</Text>
        <TouchableOpacity
          style={[ep.saveBtn, saving && ep.saveBtnDim]}
          onPress={handleSave}
          disabled={saving}
        >
          {saving ? (
            <ActivityIndicator color={COLORS.primary} size="small" />
          ) : (
            <Text style={ep.saveBtnText}>Salvar</Text>
          )}
        </TouchableOpacity>
      </View>

      {/* Progress bar */}
      <View style={ep.progressTrack}>
        <Animated.View style={[ep.progressFill, { width: progressWidth }]} />
      </View>

      {/* Completion badge */}
      <View style={ep.completionRow}>
        <Text style={ep.completionText}>
          Perfil <Text style={ep.completionPct}>{completion}%</Text> completo
        </Text>
        {completion < 100 && (
          <Text style={ep.completionHint}>
            {completion < 70 ? "70% = 50 coins" : "100% = +150 coins"}
          </Text>
        )}
      </View>

      <ScrollView
        style={ep.scroll}
        contentContainerStyle={[
          ep.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 16) + 32 },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >

        {/* ── FOTOS ── */}
        <SectionHeader title="Fotos" />
        <Text style={ep.sectionHint}>Até 6 fotos. A primeira aparece nos cards.</Text>
        <PhotoUploader
          userId={user!.id}
          photos={photos}
          onPhotosChanged={fetchPhotos}
        />

        {/* ── IDENTIDADE ── */}
        <SectionHeader title="Identidade" />

        <FieldLabel label="Nome" />
        {profile?.is_verified ? (
          <View style={ep.lockedField}>
            <Text style={ep.lockedText}>{name}</Text>
            <Text style={ep.lockedHint}>Fixo após verificação — garante autenticidade.</Text>
          </View>
        ) : nameChangesLeft > 0 ? (
          <>
            <TextInput
              style={ep.input}
              placeholder="Seu nome"
              placeholderTextColor={COLORS.textDisabled}
              maxLength={50}
              value={name}
              onChangeText={setName}
              autoCapitalize="words"
              selectionColor={COLORS.primary}
            />
            <Text style={ep.inputHint}>
              {nameChangesLeft} alteração disponível. Após verificação, fica fixo.
            </Text>
          </>
        ) : (
          <View style={ep.lockedField}>
            <Text style={ep.lockedText}>{name}</Text>
            <Text style={ep.lockedHint}>Limite de alterações atingido.</Text>
          </View>
        )}

        <FieldLabel label="Bio" optional />
        <TextInput
          style={[ep.input, ep.inputMultiline]}
          placeholder="Escreva algo sobre você..."
          placeholderTextColor={COLORS.textDisabled}
          multiline
          maxLength={300}
          value={bio}
          onChangeText={setBio}
          selectionColor={COLORS.primary}
        />
        <Text style={ep.charCount}>{bio.length} / 300</Text>

        <FieldLabel label="Gênero" />
        {[
          { value: "male",       label: "Homem" },
          { value: "female",     label: "Mulher" },
          { value: "non_binary", label: "Não-binário" },
        ].map((opt) => (
          <SelectRow
            key={opt.value}
            label={opt.label}
            selected={gender === opt.value}
            onPress={() => setGender(opt.value)}
          />
        ))}

        <View style={ep.toggleRow}>
          <View style={ep.toggleTextBlock}>
            <Text style={ep.toggleLabel}>Mostrar gênero no perfil</Text>
            <Text style={ep.toggleCaption}>Outros usuários verão seu gênero.</Text>
          </View>
          <Switch
            value={showGender}
            onValueChange={(v) => { selectionFeedback(); setShowGender(v); }}
            trackColor={{ false: COLORS.border, true: COLORS.primary }}
            thumbColor="#FFFFFF"
            ios_backgroundColor={COLORS.border}
          />
        </View>

        <FieldLabel label="Orientação" optional />
        <Text style={ep.sectionHint}>Selecione todas que se aplicam.</Text>
        {[
          { value: "straight",  label: "Heterossexual" },
          { value: "gay",       label: "Gay" },
          { value: "lesbian",   label: "Lésbica" },
          { value: "bisexual",  label: "Bissexual" },
          { value: "pansexual", label: "Pansexual" },
        ].map((opt) => (
          <SelectRow
            key={opt.value}
            label={opt.label}
            selected={orientation.includes(opt.value)}
            onPress={() =>
              setOrientation(
                orientation.includes(opt.value)
                  ? orientation.filter((v) => v !== opt.value)
                  : [...orientation, opt.value]
              )
            }
          />
        ))}

        {/* ── BÁSICO ── */}
        <SectionHeader title="Sobre você" />

        <FieldLabel label="Data de nascimento" />
        <BirthdayPicker value={birthday} onChange={setBirthday} />

        <FieldLabel label="Altura" optional />
        <HeightPicker value={heightCm} onChange={setHeightCm} />

        <FieldLabel label="Cidade" optional />
        <TextInput
          style={ep.input}
          placeholder="Ex: São Paulo"
          placeholderTextColor={COLORS.textDisabled}
          maxLength={100}
          value={city}
          onChangeText={setCity}
          selectionColor={COLORS.primary}
        />

        <FieldLabel label="Bairro" optional />
        <TextInput
          style={ep.input}
          placeholder="Ex: Pinheiros"
          placeholderTextColor={COLORS.textDisabled}
          maxLength={100}
          value={neighborhood}
          onChangeText={setNeighborhood}
          selectionColor={COLORS.primary}
        />

        <FieldLabel label="Profissão" optional />
        <TextInput
          style={ep.input}
          placeholder="Ex: Designer"
          placeholderTextColor={COLORS.textDisabled}
          maxLength={100}
          value={jobTitle}
          onChangeText={setJobTitle}
          selectionColor={COLORS.primary}
        />

        {/* ── PREFERÊNCIAS ── */}
        <SectionHeader title="Preferências" />

        <FieldLabel label="Quero conhecer" />
        {[
          { value: "female", label: "Mulheres" },
          { value: "male",   label: "Homens" },
          { value: "all",    label: "Todos" },
        ].map((opt) => (
          <SelectRow
            key={opt.value}
            label={opt.label}
            selected={preference === opt.value}
            onPress={() => setPreference(opt.value)}
          />
        ))}

        <FieldLabel label="O que busca" optional />
        <ChipSelector
          options={LOOKING_FOR_OPTIONS}
          selected={lookingFor}
          onSelect={setLookingFor}
        />

        <FieldLabel label="Escolaridade" optional />
        <ChipSelector
          options={EDUCATION_OPTIONS}
          selected={education}
          onSelect={setEducation}
        />

        {/* ── ESTILO DE VIDA ── */}
        <SectionHeader title="Estilo de Vida" />

        <FieldLabel label="Signo" optional />
        <ChipSelector options={ZODIAC_OPTIONS} selected={zodiac} onSelect={setZodiac} />

        <FieldLabel label="Fuma" optional />
        <ChipSelector options={SMOKING_OPTIONS} selected={smoking} onSelect={setSmoking} />

        <FieldLabel label="Bebe" optional />
        <ChipSelector options={DRINKING_OPTIONS} selected={drinking} onSelect={setDrinking} />

        <FieldLabel label="Exercício" optional />
        <ChipSelector options={EXERCISE_OPTIONS} selected={exercise} onSelect={setExercise} />

        <FieldLabel label="Pets" optional />
        <ChipSelector options={PETS_OPTIONS} selected={pets} onSelect={setPets} />

        <FieldLabel label="Filhos" optional />
        <ChipSelector options={KIDS_OPTIONS} selected={kids} onSelect={setKids} />

        {/* ── INTERESSES ── */}
        <SectionHeader title="Interesses" />

        <FieldLabel label="Idiomas" optional />
        <ChipSelector
          options={LANGUAGE_TAGS.map((l) => ({ value: l, label: l }))}
          selected={languages}
          onSelect={setLanguages}
          multi
          maxMulti={5}
        />

        <FieldLabel label="Interesses" optional />
        <Text style={ep.sectionHint}>Até 8 tags.</Text>
        <ChipSelector
          options={INTEREST_TAGS.map((i) => ({ value: i, label: i }))}
          selected={interests}
          onSelect={setInterests}
          multi
          maxMulti={8}
        />

        {/* ── PROMPTS ── */}
        <SectionHeader title="Prompts" />
        <Text style={ep.sectionHint}>
          Escolha uma pergunta e escreva sua resposta — ajuda outros a te conhecerem.
        </Text>

        <FieldLabel label="Prompt 1" optional />
        <ChipSelector
          options={PROMPT_SUGGESTIONS.slice(0, 8).map((p) => ({ value: p, label: p }))}
          selected={prompt1Q}
          onSelect={setPrompt1Q}
        />
        {prompt1Q !== "" && (
          <TextInput
            style={[ep.input, ep.inputPrompt]}
            placeholder="Sua resposta..."
            placeholderTextColor={COLORS.textDisabled}
            multiline
            maxLength={300}
            value={prompt1A}
            onChangeText={setPrompt1A}
            selectionColor={COLORS.primary}
          />
        )}

        <FieldLabel label="Prompt 2" optional />
        <ChipSelector
          options={PROMPT_SUGGESTIONS.slice(8).map((p) => ({ value: p, label: p }))}
          selected={prompt2Q}
          onSelect={setPrompt2Q}
        />
        {prompt2Q !== "" && (
          <TextInput
            style={[ep.input, ep.inputPrompt]}
            placeholder="Sua resposta..."
            placeholderTextColor={COLORS.textDisabled}
            multiline
            maxLength={300}
            value={prompt2A}
            onChangeText={setPrompt2A}
            selectionColor={COLORS.primary}
          />
        )}

        {/* ── CTA SALVAR ── */}
        <TouchableOpacity
          style={[ep.cta, saving && ep.ctaDim]}
          onPress={handleSave}
          disabled={saving}
          activeOpacity={0.85}
        >
          {saving ? (
            <ActivityIndicator color="#FFF" size="small" />
          ) : (
            <Text style={ep.ctaText}>Salvar perfil</Text>
          )}
        </TouchableOpacity>

      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// ─── Styles ───────────────────────────────────────────────────
const ep = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.background,
  },

  // ── Header ─────────────────────────────────────────────────
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SIZES.padding.md,
    height: 52,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  backBtn: {
    width: 40,
    height: 40,
    justifyContent: "center",
    alignItems: "flex-start",
  },
  backIcon: {
    fontSize: 24,
    color: COLORS.text,
    lineHeight: 28,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: COLORS.text,
    letterSpacing: 0.1,
  },
  saveBtn: {
    height: 36,
    paddingHorizontal: 16,
    borderRadius: SIZES.radius.full,
    backgroundColor: COLORS.primarySurface,
    borderWidth: 1,
    borderColor: COLORS.primary,
    justifyContent: "center",
    alignItems: "center",
    minWidth: 60,
  },
  saveBtnDim: { opacity: 0.5 },
  saveBtnText: {
    fontSize: 14,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: COLORS.primary,
  },

  // ── Progress ────────────────────────────────────────────────
  progressTrack: {
    height: 2,
    backgroundColor: COLORS.border,
  },
  progressFill: {
    height: 2,
    backgroundColor: COLORS.primary,
  },
  completionRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: SIZES.padding.lg,
    paddingVertical: 10,
  },
  completionText: {
    fontSize: 13,
    color: COLORS.textSecondary,
  },
  completionPct: {
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
  },
  completionHint: {
    fontSize: 12,
    color: COLORS.primary,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },

  // ── Scroll ──────────────────────────────────────────────────
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: SIZES.padding.lg,
    paddingTop: SIZES.padding.md,
    maxWidth: 480,
    width: "100%",
    alignSelf: "center",
  },

  // ── Section header ──────────────────────────────────────────
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 32,
    marginBottom: 16,
  },
  sectionEyebrow: {
    fontSize: 11,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.primary,
    letterSpacing: 2,
  },
  sectionLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: COLORS.border,
  },
  sectionHint: {
    fontSize: 13,
    color: COLORS.textDisabled,
    lineHeight: 19,
    marginBottom: 12,
    marginTop: -4,
  },

  // ── Field label ─────────────────────────────────────────────
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 8,
    marginTop: 20,
  },
  fieldLabel: {
    fontSize: 15,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: COLORS.text,
  },
  fieldOptional: {
    fontSize: 11,
    color: COLORS.textDisabled,
    fontWeight: TYPOGRAPHY.weight.regular,
  },

  // ── Text inputs ─────────────────────────────────────────────
  input: {
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius.lg,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 15,
    color: COLORS.text,
    backgroundColor: COLORS.surface,
  },
  inputMultiline: {
    height: 96,
    textAlignVertical: "top",
    paddingTop: 14,
  },
  inputPrompt: {
    height: 80,
    textAlignVertical: "top",
    paddingTop: 14,
    marginTop: 10,
  },
  inputHint: {
    fontSize: 12,
    color: COLORS.textDisabled,
    marginTop: 6,
    lineHeight: 18,
  },
  charCount: {
    fontSize: 11,
    color: COLORS.textDisabled,
    textAlign: "right",
    marginTop: 4,
  },
  lockedField: {
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius.lg,
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: COLORS.background,
  },
  lockedText: {
    fontSize: 15,
    color: COLORS.textSecondary,
  },
  lockedHint: {
    fontSize: 12,
    color: COLORS.textDisabled,
    marginTop: 4,
    lineHeight: 17,
  },

  // ── SelectRow ───────────────────────────────────────────────
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 16,
    backgroundColor: COLORS.surface,
    borderRadius: SIZES.radius.lg,
    marginBottom: 8,
    borderWidth: 1.5,
    borderColor: COLORS.border,
  },
  rowActive: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primarySurface,
  },
  rowLabel: {
    fontSize: 16,
    fontWeight: TYPOGRAPHY.weight.medium,
    color: COLORS.text,
  },
  rowLabelActive: {
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: COLORS.primaryLight,
  },
  checkRing: {
    width: 22,
    height: 22,
    borderRadius: 11,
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
    fontSize: 11,
    color: "#FFF",
    fontWeight: TYPOGRAPHY.weight.bold,
    lineHeight: 14,
  },

  // ── Toggle row ──────────────────────────────────────────────
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
    paddingHorizontal: 4,
    marginTop: 8,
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

  // ── ChipSelector ────────────────────────────────────────────
  chipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 4,
  },
  chip: {
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius.full,
    paddingHorizontal: 16,
    paddingVertical: 9,
    backgroundColor: COLORS.surface,
  },
  chipActive: {
    backgroundColor: COLORS.primarySurface,
    borderColor: COLORS.primary,
  },
  chipText: {
    fontSize: 14,
    color: COLORS.textSecondary,
    fontWeight: TYPOGRAPHY.weight.medium,
  },
  chipTextActive: {
    color: COLORS.primaryLight,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },

  // ── CTA bottom ──────────────────────────────────────────────
  cta: {
    height: SIZES.component.buttonLg,
    backgroundColor: COLORS.primary,
    borderRadius: SIZES.radius.xl,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 36,
  },
  ctaDim: { opacity: 0.4 },
  ctaText: {
    fontSize: 17,
    fontWeight: TYPOGRAPHY.weight.semiBold,
    color: "#FFF",
    letterSpacing: 0.2,
  },
});
