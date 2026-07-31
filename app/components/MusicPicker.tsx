/**
 * MusicPicker — "Anthem" do perfil (estilo Tinder)
 * ─────────────────────────────────────────────────────────────
 * Bottom sheet com busca na iTunes Search API (grátis, sem chave,
 * CORS ok, catálogo BR). O usuário NUNCA digita artista/faixa na
 * mão — sempre seleciona um resultado real com capa oficial.
 *
 * Uso:
 *   <MusicPicker
 *     visible={open}
 *     onSelect={(m) => setMusic(m)}   // m = { track, artist, artworkUrl, previewUrl }
 *     onRemove={() => setMusic(null)} // só aparece se hasCurrent
 *     hasCurrent={!!music}
 *     onClose={() => setOpen(false)}
 *   />
 */

import { useEffect, useRef, useState } from "react";
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  FlatList,
  Platform,
  KeyboardAvoidingView,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { COLORS, SIZES, TYPOGRAPHY, FONTS } from "../lib/theme";

export type ProfileMusic = {
  track: string;
  artist: string;
  artworkUrl: string | null;
  previewUrl: string | null;
};

type ItunesTrack = {
  trackId: number;
  trackName: string;
  artistName: string;
  artworkUrl100?: string;
  previewUrl?: string;
};

type Props = {
  visible: boolean;
  hasCurrent?: boolean;
  onSelect: (music: ProfileMusic) => void;
  onRemove?: () => void;
  onClose: () => void;
};

const DEBOUNCE_MS = 400;

export default function MusicPicker({
  visible, hasCurrent, onSelect, onRemove, onClose,
}: Props) {
  const insets = useSafeAreaInsets();
  const [query, setQuery]     = useState("");
  const [results, setResults] = useState<ItunesTrack[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed]   = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!visible) {
      setQuery("");
      setResults([]);
      setFailed(false);
    }
  }, [visible]);

  // Busca com debounce
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    debounceRef.current = setTimeout(async () => {
      try {
        setFailed(false);
        const url =
          "https://itunes.apple.com/search?media=music&entity=song&country=BR&limit=12&term=" +
          encodeURIComponent(q);
        const r = await fetch(url);
        const j = await r.json();
        setResults(Array.isArray(j.results) ? j.results : []);
      } catch {
        setResults([]);
        setFailed(true);
      } finally {
        setLoading(false);
      }
    }, DEBOUNCE_MS);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query]);

  function handlePick(t: ItunesTrack) {
    onSelect({
      track: t.trackName,
      artist: t.artistName,
      artworkUrl: t.artworkUrl100 ?? null,
      previewUrl: t.previewUrl ?? null,
    });
    onClose();
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.root}
      >
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={onClose}
        />

        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          <View style={styles.handle} />

          <Text style={styles.title}>Sua música</Text>
          <Text style={styles.sub}>
            A trilha sonora do seu perfil. Quem tem música ganha até 10% mais matches.
          </Text>

          {/* Busca */}
          <View style={styles.searchWrap}>
            <Ionicons name="search" size={18} color={COLORS.textDisabled} />
            <TextInput
              style={styles.searchInput}
              placeholder="Busque a faixa ou artista..."
              placeholderTextColor={COLORS.textDisabled}
              value={query}
              onChangeText={setQuery}
              autoFocus
              autoCorrect={false}
              selectionColor={COLORS.primary}
            />
            {loading && <ActivityIndicator size="small" color={COLORS.primary} />}
          </View>

          {/* Resultados */}
          <FlatList
            data={results}
            keyExtractor={(t) => String(t.trackId)}
            style={styles.list}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={
              !loading && query.trim().length >= 2 ? (
                <Text style={styles.empty}>
                  {failed
                    ? "Não deu para buscar agora. Verifique sua conexão."
                    : "Nada encontrado. Tente outro nome."}
                </Text>
              ) : null
            }
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.row}
                onPress={() => handlePick(item)}
                activeOpacity={0.75}
              >
                {item.artworkUrl100 ? (
                  <Image source={{ uri: item.artworkUrl100 }} style={styles.art} transition={120} />
                ) : (
                  <View style={[styles.art, styles.artEmpty]}>
                    <Ionicons name="musical-notes" size={18} color={COLORS.textDisabled} />
                  </View>
                )}
                <View style={styles.rowText}>
                  <Text style={styles.track} numberOfLines={1}>{item.trackName}</Text>
                  <Text style={styles.artist} numberOfLines={1}>{item.artistName}</Text>
                </View>
                <Ionicons name="add-circle" size={22} color={COLORS.primary} />
              </TouchableOpacity>
            )}
          />

          {/* Remover música atual */}
          {hasCurrent && onRemove && (
            <TouchableOpacity
              style={styles.removeBtn}
              onPress={() => { onRemove(); onClose(); }}
            >
              <Ionicons name="trash-outline" size={15} color={COLORS.error} />
              <Text style={styles.removeText}>Remover música do perfil</Text>
            </TouchableOpacity>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.55)",
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: SIZES.padding.lg,
    paddingTop: 8,
    width: "100%",
    maxWidth: 480,
    alignSelf: "center",
    maxHeight: "80%",
  },
  handle: {
    width: 40, height: 4, borderRadius: 2,
    backgroundColor: COLORS.border,
    alignSelf: "center",
    marginBottom: 18,
  },

  title: {
    fontSize: 24,
    fontFamily: FONTS.displayBold,
    color: COLORS.text,
    marginBottom: 6,
  },
  sub: {
    fontSize: 13,
    color: COLORS.textSecondary,
    lineHeight: 19,
    marginBottom: 16,
  },

  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: SIZES.radius.md,
    paddingHorizontal: 14,
    height: 48,
    marginBottom: 12,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    color: COLORS.text,
  },

  list: { flexGrow: 0 },
  empty: {
    textAlign: "center",
    color: COLORS.textDisabled,
    fontSize: 13,
    paddingVertical: 24,
  },

  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 9,
  },
  art: {
    width: 44,
    height: 44,
    borderRadius: 8,
    backgroundColor: COLORS.surfaceHigh,
  },
  artEmpty: {
    alignItems: "center",
    justifyContent: "center",
  },
  rowText: { flex: 1 },
  track: {
    fontSize: 14,
    color: COLORS.text,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },
  artist: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 1,
  },

  removeBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 13,
    marginTop: 6,
  },
  removeText: {
    color: COLORS.error,
    fontSize: 13,
    fontWeight: TYPOGRAPHY.weight.semiBold,
  },
});
