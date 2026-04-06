/**
 * lib/PhotoUploader.tsx
 *
 * Grade de 6 fotos para Edit Profile.
 * Estética idêntica ao grid do onboarding: proporção 4:5, borda primary na foto 1.
 * Toque na foto preenchida → substitui direto (sem tap-para-editar separado).
 * Segure × → confirma remoção com overlay no card.
 */

import { useState } from "react";
import {
  View,
  Image,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Text,
  Alert,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import { supabase } from "./supabase";
import { COLORS, SIZES, TYPOGRAPHY } from "./theme";

type Photo = {
  id: string;
  photo_path: string;
  position: number;
};

type Props = {
  userId: string;
  photos: Photo[];
  onPhotosChanged: () => void;
};

const SLOTS = [1, 2, 3, 4, 5, 6];

export function PhotoUploader({ userId, photos, onPhotosChanged }: Props) {
  const [uploading,      setUploading]      = useState<number | null>(null);
  const [confirmRemove,  setConfirmRemove]  = useState<Photo | null>(null);

  function getPhotoUrl(path: string) {
    const { data } = supabase.storage.from("profile-photos").getPublicUrl(path);
    return data.publicUrl;
  }

  async function pickAndUpload(position: number) {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      Alert.alert("Permissão necessária", "Ative o acesso à galeria nas configurações.");
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [4, 5],
      quality: 0.85,
    });

    if (result.canceled) return;

    setUploading(position);
    const uri = result.assets[0].uri;

    try {
      const response  = await fetch(uri);
      const blob      = await response.blob();
      const filePath  = `${userId}/photo_${position}_${Date.now()}.jpg`;

      // Remove old storage file if replacing
      const existing = photos.find((p) => p.position === position);
      if (existing) {
        await supabase.storage.from("profile-photos").remove([existing.photo_path]);
      }

      const { error: uploadErr } = await supabase.storage
        .from("profile-photos")
        .upload(filePath, blob, { contentType: "image/jpeg" });

      if (uploadErr) {
        Alert.alert("Erro no upload", uploadErr.message);
        setUploading(null);
        return;
      }

      if (existing) {
        await supabase.from("profile_photos")
          .update({ photo_path: filePath })
          .eq("id", existing.id);
      } else {
        await supabase.from("profile_photos")
          .insert({ user_id: userId, photo_path: filePath, position });
      }

      onPhotosChanged();
    } catch {
      Alert.alert("Erro", "Não foi possível enviar a foto. Tente novamente.");
    }
    setUploading(null);
  }

  async function removePhoto(photo: Photo) {
    await supabase.storage.from("profile-photos").remove([photo.photo_path]);
    await supabase.from("profile_photos").delete().eq("id", photo.id);
    setConfirmRemove(null);
    onPhotosChanged();
  }

  return (
    <View style={pu.grid}>
      {SLOTS.map((pos) => {
        const photo      = photos.find((p) => p.position === pos);
        const isLoading  = uploading === pos;
        const isMain     = pos === 1;
        const confirming = confirmRemove?.id === photo?.id;

        return (
          <View key={pos} style={pu.slotWrap}>
            <TouchableOpacity
              style={[pu.slot, isMain && pu.slotMain]}
              onPress={() => !isLoading && pickAndUpload(pos)}
              activeOpacity={0.75}
            >
              {isLoading ? (
                <ActivityIndicator color={COLORS.primary} size="large" />
              ) : photo ? (
                <Image
                  source={{ uri: getPhotoUrl(photo.photo_path) }}
                  style={pu.img}
                />
              ) : (
                <View style={pu.empty}>
                  <Text style={pu.plus}>+</Text>
                  {isMain && <Text style={pu.mainLabel}>Principal</Text>}
                </View>
              )}

              {/* "Principal" badge over filled slot 1 */}
              {photo && isMain && (
                <View style={pu.mainBadge}>
                  <Text style={pu.mainBadgeText}>Principal</Text>
                </View>
              )}

              {/* Confirm-remove overlay */}
              {photo && confirming && (
                <View style={pu.confirmOverlay}>
                  <TouchableOpacity
                    style={pu.confirmNo}
                    onPress={() => setConfirmRemove(null)}
                  >
                    <Text style={pu.confirmNoText}>✕</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={pu.confirmYes}
                    onPress={() => removePhoto(photo)}
                  >
                    <Text style={pu.confirmYesText}>Remover</Text>
                  </TouchableOpacity>
                </View>
              )}
            </TouchableOpacity>

            {/* Remove button — top-right */}
            {photo && !isLoading && !confirming && (
              <TouchableOpacity
                style={pu.removeBtn}
                onPress={() => setConfirmRemove(photo)}
                hitSlop={4}
              >
                <Text style={pu.removeBtnText}>×</Text>
              </TouchableOpacity>
            )}
          </View>
        );
      })}
    </View>
  );
}

const pu = StyleSheet.create({
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginBottom: 8,
  },
  slotWrap: {
    width: "31%",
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
    fontSize: 30,
    color: COLORS.textDisabled,
    lineHeight: 34,
    fontWeight: TYPOGRAPHY.weight.medium,
  },
  mainLabel: {
    fontSize: 10,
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
  confirmOverlay: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: "row",
    borderBottomLeftRadius: SIZES.radius.xl,
    borderBottomRightRadius: SIZES.radius.xl,
    overflow: "hidden",
  },
  confirmNo: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.60)",
    paddingVertical: 8,
    alignItems: "center",
  },
  confirmNoText: {
    fontSize: 14,
    color: "#FFF",
    fontWeight: TYPOGRAPHY.weight.bold,
  },
  confirmYes: {
    flex: 2,
    backgroundColor: "rgba(183,28,28,0.88)",
    paddingVertical: 8,
    alignItems: "center",
  },
  confirmYesText: {
    fontSize: 13,
    color: "#FFF",
    fontWeight: TYPOGRAPHY.weight.bold,
  },
});
