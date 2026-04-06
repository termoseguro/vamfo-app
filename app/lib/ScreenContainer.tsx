import { ScrollView, View, StyleSheet, ViewStyle } from "react-native";
import { COLORS } from "./theme";

type Props = {
  children: React.ReactNode;
  scroll?: boolean;
  style?: ViewStyle;
};

// Container responsivo: centraliza e limita largura em telas grandes (web desktop)
export function ScreenContainer({ children, scroll = true, style }: Props) {
  const content = (
    <View style={[styles.inner, style]}>{children}</View>
  );

  if (scroll) {
    return (
      <ScrollView
        style={styles.root}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        {content}
      </ScrollView>
    );
  }

  return <View style={[styles.root, styles.noScroll]}>{content}</View>;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  scrollContent: {
    flexGrow: 1,
    alignItems: "center",
  },
  noScroll: {
    alignItems: "center",
  },
  inner: {
    width: "100%",
    maxWidth: 480,
    padding: 24,
    flex: 1,
  },
});
