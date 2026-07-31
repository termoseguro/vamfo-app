/**
 * legal/privacidade.tsx — Política de Privacidade do VAMFO (LGPD)
 *
 * Documento v1.0 (30/07/2026). Linkado no cadastro e no Perfil.
 * Complementa as telas "Exportar meus dados" (Art. 18 V) e
 * "Meu Histórico" (Art. 18 II) já existentes em legal/.
 */

import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  SafeAreaView,
} from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { COLORS, SIZES, TYPOGRAPHY, FONTS } from "../../lib/theme";

export const PRIVACY_VERSION = "1.0";
export const PRIVACY_DATE = "30 de julho de 2026";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={s.section}>
      <Text style={s.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function P({ children }: { children: React.ReactNode }) {
  return <Text style={s.p}>{children}</Text>;
}

function Bullet({ children }: { children: React.ReactNode }) {
  return (
    <View style={s.bulletRow}>
      <Text style={s.bulletDot}>•</Text>
      <Text style={[s.p, { flex: 1, marginBottom: 0 }]}>{children}</Text>
    </View>
  );
}

export default function PoliticaPrivacidade() {
  const router = useRouter();

  return (
    <SafeAreaView style={s.root}>
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn} hitSlop={8}>
          <Ionicons name="chevron-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Privacidade</Text>
        <View style={s.backBtn} />
      </View>

      <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
        <Text style={s.docTitle}>Política de Privacidade</Text>
        <Text style={s.docMeta}>Versão {PRIVACY_VERSION} · Vigente desde {PRIVACY_DATE} · Lei nº 13.709/2018 (LGPD)</Text>

        <Section title="1. Quem somos">
          <P>
            O VAMFO ("nós") é o controlador dos dados pessoais tratados no
            aplicativo. Contato do encarregado (DPO): privacidade@vamfo.app.
          </P>
        </Section>

        <Section title="2. Quais dados coletamos">
          <Bullet>Cadastro: e-mail, senha (criptografada), nome, data de nascimento.</Bullet>
          <Bullet>Perfil: fotos, bio, altura, cidade, profissão, interesses, prompts, música e demais campos que você optar por preencher.</Bullet>
          <Bullet>Dados sensíveis (art. 11 da LGPD): gênero e orientação sexual, tratados com seu consentimento explícito para viabilizar as conexões — a orientação é opcional e você pode ocultar seu gênero no perfil.</Bullet>
          <Bullet>Verificação: selfie com gesto, usada exclusivamente para confirmar que você é uma pessoa real; visível apenas à equipe de moderação.</Bullet>
          <Bullet>Localização: posição aproximada para o feed por proximidade e, se você ativar, registros de deslocamento para o Radar de Cruzamento — apagados automaticamente após 48 horas.</Bullet>
          <Bullet>Interações: likes, matches, mensagens, Tratos (com hash, IP e metadados de autenticação — natureza probatória), avaliações e check-ins.</Bullet>
          <Bullet>Pagamentos: processados por Apple/Google/RevenueCat. Não temos acesso ao número do seu cartão.</Bullet>
        </Section>

        <Section title="3. Para que usamos (bases legais)">
          <Bullet>Prestar o serviço de conexões e chat — execução de contrato (art. 7º, V).</Bullet>
          <Bullet>Gênero, orientação e localização — consentimento (art. 7º, I e art. 11, I), revogável a qualquer momento.</Bullet>
          <Bullet>Verificação de perfis, moderação, antifraude e segurança da comunidade — legítimo interesse (art. 7º, IX) e prevenção à fraude (art. 11, II, g).</Bullet>
          <Bullet>Guarda de registros de acesso e de Tratos — cumprimento de obrigação legal e exercício regular de direitos (art. 7º, II e VI; Marco Civil da Internet).</Bullet>
        </Section>

        <Section title="4. Com quem compartilhamos">
          <P>Não vendemos seus dados. Compartilhamos apenas com operadores necessários ao funcionamento:</P>
          <Bullet>Supabase — hospedagem do banco de dados, autenticação e arquivos;</Bullet>
          <Bullet>RevenueCat, Apple e Google — assinaturas e compras;</Bullet>
          <Bullet>Provedores de modelos de IA (via OpenRouter) — somente o conteúdo das conversas com a ResenhIA, para gerar as respostas;</Bullet>
          <Bullet>Expo — entrega de notificações push;</Bullet>
          <Bullet>Autoridades, quando exigido por lei ou ordem judicial.</Bullet>
          <P>
            Alguns operadores estão fora do Brasil; a transferência internacional
            segue o art. 33 da LGPD, com garantias contratuais adequadas.
          </P>
        </Section>

        <Section title="5. O que outros usuários veem">
          <Bullet>Seu perfil (nome, idade, fotos e campos que você preencheu), distância aproximada — nunca sua localização exata — e seus selos (verificado, Aura), conforme as regras de exibição do app.</Bullet>
          <Bullet>Avaliações recebidas só geram efeitos visíveis de forma agregada e com mínimo de 3 avaliações concordantes.</Bullet>
          <Bullet>Mensagens e Tratos são visíveis apenas aos participantes (segurança em nível de linha no banco de dados).</Bullet>
        </Section>

        <Section title="6. Por quanto tempo guardamos">
          <Bullet>Perfil e conteúdo: enquanto a conta existir.</Bullet>
          <Bullet>Registros de deslocamento do Radar: 48 horas.</Bullet>
          <Bullet>Tratos: mantidos pelo prazo prescricional legal, mesmo após exclusão da conta, exclusivamente para preservação de prova (art. 16, I).</Bullet>
          <Bullet>Registros de acesso: 6 meses (Marco Civil, art. 15).</Bullet>
        </Section>

        <Section title="7. Seus direitos (art. 18)">
          <P>
            Você pode, a qualquer momento e gratuitamente: confirmar o tratamento,
            acessar, corrigir, portar e excluir seus dados, além de revogar
            consentimentos. No app: Perfil → "Exportar meus dados" e "Meu Histórico".
            Demais pedidos: privacidade@vamfo.app. Respondemos nos prazos da LGPD, e
            você também pode peticionar à ANPD.
          </P>
        </Section>

        <Section title="8. Segurança">
          <P>
            Aplicamos segurança em nível de linha (RLS) em todo o banco, criptografia
            em trânsito, hash criptográfico e imutabilidade nos registros probatórios,
            e princípio do menor privilégio no acesso interno. Nenhum sistema é 100%
            seguro; incidentes relevantes serão comunicados conforme o art. 48.
          </P>
        </Section>

        <Section title="9. Menores de idade">
          <P>
            O VAMFO é proibido para menores de 18 anos. Não coletamos intencionalmente
            dados de menores; contas identificadas são excluídas com todos os dados.
          </P>
        </Section>

        <Section title="10. Alterações">
          <P>
            Mudanças relevantes nesta Política serão avisadas no app antes de entrar
            em vigor. A versão vigente fica sempre disponível nesta tela.
          </P>
        </Section>

        <Text style={s.footer}>VAMFO · Privacidade v{PRIVACY_VERSION} · {PRIVACY_DATE}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SIZES.padding.md,
    height: 52,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  backBtn: { width: 40, height: 40, justifyContent: "center" },
  headerTitle: {
    fontSize: 16,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.text,
  },
  scroll: {
    padding: SIZES.padding.lg,
    paddingBottom: 60,
    maxWidth: 640,
    width: "100%",
    alignSelf: "center",
  },
  docTitle: {
    fontSize: 28,
    fontFamily: FONTS.displayBold,
    color: COLORS.text,
    marginBottom: 6,
  },
  docMeta: {
    fontSize: 12,
    color: COLORS.textDisabled,
    marginBottom: 24,
  },
  section: { marginBottom: 22 },
  sectionTitle: {
    fontSize: 16,
    fontWeight: TYPOGRAPHY.weight.bold,
    color: COLORS.primaryLight,
    marginBottom: 8,
  },
  p: {
    fontSize: 14,
    color: COLORS.textSecondary,
    lineHeight: 22,
    marginBottom: 8,
  },
  bulletRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 8,
    paddingRight: 4,
  },
  bulletDot: { color: COLORS.primary, fontSize: 14, lineHeight: 22 },
  footer: {
    fontSize: 11,
    color: COLORS.textDisabled,
    textAlign: "center",
    marginTop: 16,
  },
});
