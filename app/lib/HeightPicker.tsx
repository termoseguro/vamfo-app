import { useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Modal,
  ScrollView,
} from "react-native";
import { COLORS } from "./theme";

type Props = {
  value: string; // "175" ou ""
  onChange: (val: string) => void;
};

export function HeightPicker({ value, onChange }: Props) {
  const [modalVisible, setModalVisible] = useState(false);
  const [selected, setSelected] = useState(value ? parseInt(value) : 170);

  const heights = Array.from({ length: 81 }, (_, i) => 140 + i); // 140-220cm

  return (
    <View>
      <TouchableOpacity
        style={styles.trigger}
        onPress={() => setModalVisible(true)}
      >
        <Text style={[styles.triggerText, !value && styles.placeholder]}>
          {value ? `${value} cm` : "Selecionar altura"}
        </Text>
      </TouchableOpacity>

      <Modal visible={modalVisible} transparent animationType="slide">
        <View style={styles.overlay}>
          <View style={styles.modal}>
            <Text style={styles.modalTitle}>Sua altura</Text>
            <Text style={styles.selectedHeight}>{selected} cm</Text>

            <ScrollView
              style={styles.scroll}
              contentContainerStyle={styles.scrollContent}
              showsVerticalScrollIndicator={false}
            >
              {heights.map((h) => (
                <TouchableOpacity
                  key={h}
                  style={[styles.option, selected === h && styles.optionSelected]}
                  onPress={() => setSelected(h)}
                >
                  <Text style={[styles.optionText, selected === h && styles.optionTextSel]}>
                    {h} cm
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <TouchableOpacity
              style={styles.confirmBtn}
              onPress={() => {
                onChange(String(selected));
                setModalVisible(false);
              }}
            >
              <Text style={styles.confirmText}>Confirmar</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.cancelBtn} onPress={() => setModalVisible(false)}>
              <Text style={styles.cancelText}>Cancelar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  trigger: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 14,
    backgroundColor: COLORS.surface,
  },
  triggerText: { fontSize: 15, color: COLORS.text },
  placeholder: { color: COLORS.textSecondary },
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "flex-end",
    alignItems: "center",
  },
  modal: {
    backgroundColor: COLORS.background,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    width: "100%",
    maxWidth: 480,
  },
  modalTitle: { fontSize: 20, fontWeight: "bold", color: COLORS.text },
  selectedHeight: {
    fontSize: 36,
    fontWeight: "bold",
    color: COLORS.primary,
    textAlign: "center",
    marginVertical: 12,
  },
  scroll: { height: 200 },
  scrollContent: { alignItems: "center" },
  option: {
    paddingVertical: 8,
    paddingHorizontal: 24,
    borderRadius: 8,
  },
  optionSelected: { backgroundColor: COLORS.primaryLight },
  optionText: { fontSize: 16, color: COLORS.text, textAlign: "center" },
  optionTextSel: { fontWeight: "bold", color: COLORS.primary },
  confirmBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    padding: 16,
    alignItems: "center",
    marginTop: 16,
  },
  confirmText: { color: "#FFF", fontSize: 16, fontWeight: "600" },
  cancelBtn: { padding: 12, alignItems: "center", marginTop: 4 },
  cancelText: { color: COLORS.textSecondary, fontSize: 14 },
});
