import { useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Modal,
  Platform,
  ScrollView,
} from "react-native";
import { COLORS } from "./theme";

type Props = {
  value: string; // "YYYY-MM-DD" ou ""
  onChange: (date: string) => void;
};

const MONTHS = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

function getDaysInMonth(month: number, year: number) {
  return new Date(year, month, 0).getDate();
}

export function BirthdayPicker({ value, onChange }: Props) {
  const [modalVisible, setModalVisible] = useState(false);

  // Parse valor atual ou defaults (18 anos atrás)
  const now = new Date();
  const defaultYear = now.getFullYear() - 18;
  const parsed = value ? new Date(value) : null;

  const [selDay, setSelDay] = useState(parsed ? parsed.getDate() : 1);
  const [selMonth, setSelMonth] = useState(parsed ? parsed.getMonth() + 1 : 1);
  const [selYear, setSelYear] = useState(parsed ? parsed.getFullYear() : defaultYear);

  const years = Array.from({ length: 80 }, (_, i) => now.getFullYear() - 18 - i);
  const days = Array.from(
    { length: getDaysInMonth(selMonth, selYear) },
    (_, i) => i + 1
  );

  function formatDisplay() {
    if (!value) return "Selecionar data";
    const d = new Date(value);
    return `${d.getDate()} de ${MONTHS[d.getMonth()]} de ${d.getFullYear()}`;
  }

  function calcAge() {
    if (!value) return null;
    const birth = new Date(value);
    let age = now.getFullYear() - birth.getFullYear();
    const m = now.getMonth() - birth.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) age--;
    return age;
  }

  function handleConfirm() {
    const adjustedDay = Math.min(selDay, getDaysInMonth(selMonth, selYear));
    const mm = String(selMonth).padStart(2, "0");
    const dd = String(adjustedDay).padStart(2, "0");
    onChange(`${selYear}-${mm}-${dd}`);
    setModalVisible(false);
  }

  const age = calcAge();

  // Web: usar input nativo date (tem calendário bonito no browser)
  if (Platform.OS === "web") {
    return (
      <View>
        <View style={styles.webRow}>
          <input
            type="date"
            value={value}
            max={`${now.getFullYear() - 18}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`}
            onChange={(e) => onChange(e.target.value)}
            style={{
              flex: 1,
              padding: 14,
              fontSize: 15,
              borderRadius: 12,
              border: `1px solid ${COLORS.border}`,
              backgroundColor: COLORS.surface,
              color: COLORS.text,
              fontFamily: "inherit",
            }}
          />
          {age !== null && (
            <Text style={styles.ageTag}>{age} anos</Text>
          )}
        </View>
      </View>
    );
  }

  // Mobile: modal com scrolls
  return (
    <View>
      <TouchableOpacity
        style={styles.trigger}
        onPress={() => setModalVisible(true)}
      >
        <Text style={[styles.triggerText, !value && styles.placeholder]}>
          {formatDisplay()}
        </Text>
        {age !== null && <Text style={styles.ageTag}>{age} anos</Text>}
      </TouchableOpacity>

      <Modal visible={modalVisible} transparent animationType="slide">
        <View style={styles.overlay}>
          <View style={styles.modal}>
            <Text style={styles.modalTitle}>Data de nascimento</Text>

            <View style={styles.pickerRow}>
              {/* Dia */}
              <View style={styles.pickerCol}>
                <Text style={styles.pickerLabel}>Dia</Text>
                <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false}>
                  {days.map((d) => (
                    <TouchableOpacity
                      key={d}
                      style={[styles.option, selDay === d && styles.optionSelected]}
                      onPress={() => setSelDay(d)}
                    >
                      <Text style={[styles.optionText, selDay === d && styles.optionTextSel]}>
                        {d}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>

              {/* Mês */}
              <View style={[styles.pickerCol, { flex: 2 }]}>
                <Text style={styles.pickerLabel}>Mês</Text>
                <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false}>
                  {MONTHS.map((m, i) => (
                    <TouchableOpacity
                      key={m}
                      style={[styles.option, selMonth === i + 1 && styles.optionSelected]}
                      onPress={() => setSelMonth(i + 1)}
                    >
                      <Text style={[styles.optionText, selMonth === i + 1 && styles.optionTextSel]}>
                        {m}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>

              {/* Ano */}
              <View style={styles.pickerCol}>
                <Text style={styles.pickerLabel}>Ano</Text>
                <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false}>
                  {years.map((y) => (
                    <TouchableOpacity
                      key={y}
                      style={[styles.option, selYear === y && styles.optionSelected]}
                      onPress={() => setSelYear(y)}
                    >
                      <Text style={[styles.optionText, selYear === y && styles.optionTextSel]}>
                        {y}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            </View>

            <TouchableOpacity style={styles.confirmBtn} onPress={handleConfirm}>
              <Text style={styles.confirmText}>Confirmar</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={() => setModalVisible(false)}
            >
              <Text style={styles.cancelText}>Cancelar</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  // Trigger
  trigger: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 14,
    backgroundColor: COLORS.surface,
  },
  triggerText: { fontSize: 15, color: COLORS.text },
  placeholder: { color: COLORS.textSecondary },
  ageTag: {
    fontSize: 13,
    color: COLORS.primary,
    fontWeight: "600",
    marginLeft: 8,
  },
  webRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  // Modal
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
  modalTitle: { fontSize: 20, fontWeight: "bold", color: COLORS.text, marginBottom: 16 },
  pickerRow: { flexDirection: "row", gap: 8, height: 200 },
  pickerCol: { flex: 1 },
  pickerLabel: {
    fontSize: 12,
    color: COLORS.textSecondary,
    fontWeight: "600",
    marginBottom: 4,
    textAlign: "center",
  },
  scroll: { flex: 1 },
  option: {
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderRadius: 8,
    alignItems: "center",
  },
  optionSelected: { backgroundColor: COLORS.primaryLight },
  optionText: { fontSize: 15, color: COLORS.text },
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
