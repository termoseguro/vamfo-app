/**
 * SilhouetteAvatar.tsx
 * ─────────────────────────────────────────────────────────────
 * Avatar de silhueta para as personas IA do VAMFO.
 *
 * MOTIVAÇÃO (conversa com Rafa — 2026-04-11):
 *  • As IAs precisam ser GÊNERO-FLEX (cada user vê a vibe certa).
 *  • Sem fotos reais — gera mistério, mantém a regra ética
 *    "Agente de IA, nenhuma pessoa real envolvida".
 *  • CUSTO ZERO: SVG inline via react-native-svg (sem CDN, sem
 *    storage, sem network call). Roda offline.
 *
 * FORMA: silhueta toda preta sobre um fundo gradiente do accent
 * do arquétipo. Geometria simples mas reconhecível por gênero
 * (sem estereótipo ofensivo — só hint visual de ombro/quadril).
 *
 * USO:
 *  <SilhouetteAvatar gender="female" accent="#C2697A" size={120} />
 *  <SilhouetteAvatar gender={null} accent={COLORS.primary} />
 */

import { View, StyleSheet } from "react-native";
import Svg, {
  Circle,
  Path,
  Defs,
  RadialGradient,
  Stop,
  Rect,
} from "react-native-svg";

export type SilhouetteGender = "male" | "female" | "non_binary" | null;

type Props = {
  /** Gênero da silhueta. null = neutra (mistério antes do user escolher). */
  gender?: SilhouetteGender;
  /** Cor de destaque do gradient de fundo (vem do PERSONA_VISUAL). */
  accent: string;
  /** Tamanho do avatar em pixels (largura = altura). */
  size?: number;
  /** Opacidade da silhueta — usado pra estado bloqueado (cadeado). */
  opacity?: number;
};

export default function SilhouetteAvatar({
  gender = null,
  accent,
  size = 120,
  opacity = 1,
}: Props) {
  return (
    <View
      style={[
        styles.wrap,
        { width: size, height: size, borderRadius: size / 2 },
      ]}
    >
      <Svg width={size} height={size} viewBox="0 0 100 100">
        <Defs>
          {/* Gradient radial: accent forte no centro, fade pra preto */}
          <RadialGradient
            id="bg"
            cx="50"
            cy="40"
            r="60"
            fx="50"
            fy="35"
            gradientUnits="userSpaceOnUse"
          >
            <Stop offset="0" stopColor={accent} stopOpacity="0.55" />
            <Stop offset="0.6" stopColor={accent} stopOpacity="0.18" />
            <Stop offset="1" stopColor="#0A0A0E" stopOpacity="1" />
          </RadialGradient>
        </Defs>

        {/* Fundo circular com gradient do accent */}
        <Circle cx="50" cy="50" r="50" fill="url(#bg)" />

        {/* Silhueta — preta, opacidade ajustável (estado bloqueado) */}
        <SilhouetteBody gender={gender} opacity={opacity} />
      </Svg>
    </View>
  );
}

// ── Body por gênero ───────────────────────────────────────────

function SilhouetteBody({
  gender,
  opacity,
}: {
  gender: SilhouetteGender;
  opacity: number;
}) {
  // Head é igual em todos — circle simples
  const head = (
    <Circle cx="50" cy="32" r="13" fill="#000" fillOpacity={opacity} />
  );

  // Body varia por gênero — paths cuidadosamente desenhados pra
  // 100x100 viewBox. Cortados em y=100 (a borda inferior do
  // circle), criando a ilusão de "corpo emergindo da névoa".
  let body: React.ReactNode;

  switch (gender) {
    case "male":
      // Ombros largos, V-torso. Tronco ligeiramente trapezoidal.
      body = (
        <Path
          d="M 22 52
             Q 22 47 27 47
             L 73 47
             Q 78 47 78 52
             L 75 100
             L 25 100 Z"
          fill="#000"
          fillOpacity={opacity}
        />
      );
      break;

    case "female":
      // Ombros sutis, cintura marcada, quadril mais largo. Curvas
      // suaves via Bezier — sem caricatura, só hint anatômico.
      body = (
        <Path
          d="M 30 50
             Q 30 47 34 47
             L 66 47
             Q 70 47 70 50
             L 68 65
             Q 64 70 65 80
             L 70 100
             L 30 100
             L 35 80
             Q 36 70 32 65 Z"
          fill="#000"
          fillOpacity={opacity}
        />
      );
      break;

    case "non_binary":
      // Ombros equilibrados, tronco reto. Sem hint de quadril ou V.
      body = (
        <Path
          d="M 30 50
             Q 30 47 34 47
             L 66 47
             Q 70 47 70 50
             L 70 100
             L 30 100 Z"
          fill="#000"
          fillOpacity={opacity}
        />
      );
      break;

    default:
      // Neutro/mistério — corpo arredondado, sem indício de gênero.
      // Usado quando user.preference='other' e ainda não escolheu.
      body = (
        <Path
          d="M 28 55
             Q 28 48 38 48
             L 62 48
             Q 72 48 72 55
             L 72 100
             L 28 100 Z"
          fill="#000"
          fillOpacity={opacity}
        />
      );
  }

  return (
    <>
      {head}
      {body}
    </>
  );
}

const styles = StyleSheet.create({
  wrap: {
    overflow: "hidden",
    backgroundColor: "#0A0A0E",
    alignItems: "center",
    justifyContent: "center",
  },
});
