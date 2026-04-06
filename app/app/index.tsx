import { ActivityIndicator, View } from "react-native";
import { COLORS } from "../lib/theme";

// Tela de loading enquanto o app decide pra onde ir
export default function Index() {
  return (
    <View style={{ flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: COLORS.background }}>
      <ActivityIndicator size="large" color={COLORS.primary} />
    </View>
  );
}
