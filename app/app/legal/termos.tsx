/**
 * legal/termos.tsx — Termos de Uso do VAMFO
 *
 * Documento v1.0 (30/07/2026). Exibido no cadastro (consentimento)
 * e acessível pelo Perfil. Alterações relevantes exigem novo aceite.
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

export const TERMS_VERSION = "1.0";
export const TERMS_DATE = "30 de julho de 2026";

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

export default function TermosDeUso() {
  const router = useRouter();

  return (
    <SafeAreaView style={s.root}>
      {/* Header */}
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn} hitSlop={8}>
          <Ionicons name="chevron-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>Termos de Uso</Text>
        <View style={s.backBtn} />
      </View>

      <ScrollView contentContainerStyle={s.scroll} showsVerticalScrollIndicator={false}>
        <Text style={s.docTitle}>Termos de Uso do VAMFO</Text>
        <Text style={s.docMeta}>Versão {TERMS_VERSION} · Vigente desde {TERMS_DATE}</Text>

        <Section title="1. O que é o VAMFO">
          <P>
            O VAMFO é um aplicativo de relacionamentos focado em conexões locais,
            segurança e consentimento. Ao criar uma conta, você concorda com estes
            Termos e com a nossa Política de Privacidade. Se não concordar, não
            utilize o serviço.
          </P>
        </Section>

        <Section title="2. Idade mínima: 18 anos">
          <P>
            O VAMFO é exclusivo para maiores de 18 anos. Contas identificadas como
            pertencentes a menores serão excluídas imediatamente, incluindo todos os
            dados associados. Informar data de nascimento falsa é violação grave
            destes Termos.
          </P>
        </Section>

        <Section title="3. Sua conta e verificação">
          <Bullet>Você é responsável pela veracidade das informações do seu perfil e pela guarda das suas credenciais.</Bullet>
          <Bullet>A verificação por selfie com gesto é obrigatória. Ela existe para garantir que todos os perfis pertencem a pessoas reais.</Bullet>
          <Bullet>É proibido criar contas falsas, se passar por outra pessoa ou manter múltiplas contas para burlar restrições.</Bullet>
        </Section>

        <Section title="4. Conduta na comunidade">
          <P>Não toleramos, e removemos sem aviso, contas envolvidas em:</P>
          <Bullet>Assédio, ameaça, perseguição (stalking) ou discurso de ódio;</Bullet>
          <Bullet>Envio de conteúdo íntimo não solicitado;</Bullet>
          <Bullet>Golpes, spam, venda de produtos ou serviços, incluindo serviços sexuais;</Bullet>
          <Bullet>Divulgação de dados pessoais de terceiros sem autorização;</Bullet>
          <Bullet>Qualquer conteúdo envolvendo menores de idade.</Bullet>
          <P>
            Violações podem resultar em restrição de visibilidade (shadowban),
            suspensão ou banimento definitivo, a nosso critério, sem prejuízo das
            medidas legais cabíveis.
          </P>
        </Section>

        <Section title="5. O Trato">
          <P>
            O Trato é um registro eletrônico de intenção consensual e segurança mútua,
            assinado voluntariamente pelas duas pessoas de um match, com carimbo de
            data/hora, hash criptográfico e metadados de autenticação (nos termos da
            Lei nº 14.063/2020 e do art. 369 do CPC).
          </P>
          <Bullet>O aceite de um Trato NÃO autoriza nenhum ato específico durante o encontro. Consentimento é contínuo e pode ser retirado a qualquer momento, por qualquer das partes.</Bullet>
          <Bullet>Tratos aceitos são imutáveis e podem ser formalmente revogados, mantendo-se o registro probatório.</Bullet>
          <Bullet>O VAMFO não é parte, testemunha nem garantidor dos encontros — o Trato é um registro entre os usuários.</Bullet>
        </Section>

        <Section title="6. Avaliações e Aura">
          <Bullet>Apenas quem participou de um Trato pode avaliar o encontro — e a avaliação usa exclusivamente notas e tags pré-definidas, sem texto livre.</Bullet>
          <Bullet>Avaliações passam por moderação automática e humana. Tags de alerta exigem múltiplas confirmações independentes para gerar efeitos públicos.</Bullet>
          <Bullet>Manipular avaliações (combinar notas, retaliar, usar contas falsas) é violação grave.</Bullet>
          <Bullet>Você pode contestar tags recebidas pelos canais do app.</Bullet>
        </Section>

        <Section title="7. Compras, moedas e assinaturas">
          <Bullet>O VAMFO oferece assinaturas (Super e Max) e uma moeda virtual (VamfoCoins) para recursos avulsos.</Bullet>
          <Bullet>Pagamentos são processados pela App Store (Apple) ou Google Play — o VAMFO não armazena dados de cartão. Reembolsos seguem as políticas das lojas.</Bullet>
          <Bullet>VamfoCoins não têm valor monetário fora do app, não são transferíveis e não são reembolsáveis, salvo exigência legal.</Bullet>
          <Bullet>Assinaturas renovam automaticamente até serem canceladas na loja correspondente.</Bullet>
        </Section>

        <Section title="8. ResenhIA (conversas com IA)">
          <P>
            A ResenhIA oferece conversas com personas de inteligência artificial,
            claramente identificadas como não-humanas. As personas não representam
            pessoas reais, não substituem aconselhamento profissional e podem
            produzir respostas imprecisas. Uso abusivo pode ser limitado.
          </P>
        </Section>

        <Section title="9. Seu conteúdo">
          <P>
            Você mantém a titularidade das fotos e textos que publica e concede ao
            VAMFO licença limitada para exibi-los dentro do serviço, conforme as
            configurações de visibilidade do app. Podemos remover conteúdo que viole
            estes Termos.
          </P>
        </Section>

        <Section title="10. Segurança nos encontros">
          <P>
            O VAMFO fornece ferramentas de segurança (verificação, Trato, avaliações,
            denúncias), mas não realiza checagem de antecedentes e não garante a
            conduta de nenhum usuário. Encontros presenciais são decisão e
            responsabilidade sua. Recomendamos: encontre-se em locais públicos,
            avise alguém de confiança e confie nos seus instintos.
          </P>
        </Section>

        <Section title="11. Limitação de responsabilidade">
          <P>
            Na máxima extensão permitida pela lei, o VAMFO não responde por danos
            decorrentes de interações entre usuários, dentro ou fora do app, nem por
            indisponibilidades temporárias do serviço. Nada nestes Termos exclui
            direitos que a legislação brasileira garanta a você como consumidor.
          </P>
        </Section>

        <Section title="12. Encerramento de conta">
          <P>
            Você pode excluir sua conta a qualquer momento nas configurações do
            perfil. Registros de Tratos podem ser mantidos pelo prazo legal, de forma
            segura, para preservação de prova (art. 16, I, da LGPD).
          </P>
        </Section>

        <Section title="13. Alterações e contato">
          <P>
            Podemos atualizar estes Termos; mudanças relevantes serão comunicadas no
            app e exigirão novo aceite. Estes Termos são regidos pela lei brasileira,
            com foro na comarca do seu domicílio. Dúvidas: suporte@vamfo.app.
          </P>
        </Section>

        <Text style={s.footer}>VAMFO · Termos v{TERMS_VERSION} · {TERMS_DATE}</Text>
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
