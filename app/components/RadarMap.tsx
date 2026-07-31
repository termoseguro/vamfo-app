/**
 * RadarMap — Native fallback (noop)
 * No mobile (Expo Go), o mapa não é renderizado.
 * Quando EAS + react-native-maps estiver pronto, este arquivo
 * será substituído pela implementação nativa.
 */
import { View } from "react-native";

export type RadarMapUser = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  intentTag: string | null;
  photoUrl: string | null;
  isBoosted: boolean;
  isMe?: boolean;
};

export type HeatmapZone = {
  lat: number;
  lng: number;
  weight: number;
  isFuture: boolean;
};

export type RadarMapProps = {
  center: { lat: number; lng: number } | null;
  users: RadarMapUser[];
  heatmapZones: HeatmapZone[];
  visibilityRadius: number; // metros (150 para free/super, 9999 para max)
  showDistance: boolean;     // true = max plan
  onUserPress: (userId: string) => void;
};

export default function RadarMap(_props: RadarMapProps) {
  return <View />;
}
