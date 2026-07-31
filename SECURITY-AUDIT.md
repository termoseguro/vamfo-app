# Auditoria de Segurança — VAMFO

**Data:** 31/07/2026 · **Escopo:** banco Supabase (`ymcopfhkxewuiouyonqg`), edge functions, app Expo (iOS/Android/Web)
**Método:** pentest white-box autorizado — leitura do código-fonte **+ sondagem ao vivo** contra o ambiente de produção usando apenas a `anon key` (o que qualquer pessoa consegue extrair do bundle do app).

> Por que sondagem ao vivo: durante o desenvolvimento descobrimos que ler o SQL **não basta**. A premissa "função sem GRANT = função inacessível" era falsa, e só um teste real revelou isso (ver ACHADO #1). Este documento registra o que foi **testado**, não o que foi presumido.

---

## Resumo executivo

| Severidade | Achado | Status |
|---|---|---|
| 🔴 CRÍTICA | Funções internas executáveis por qualquer cliente (XP/coins forjáveis) | ✅ Corrigido (migration 061) |
| 🟠 ALTA | Recompensa de perfil confiava no valor enviado pelo app | ✅ Corrigido (migration 057) |
| 🟠 ALTA | Menor de 18 anos conseguia se cadastrar pelo navegador | ✅ Corrigido (migration 057 + validação no app) |
| 🟡 MÉDIA | Motor de reputação silenciosamente quebrado (`reviews.status`) | ✅ Corrigido (migration 063) |
| 🟡 MÉDIA | `send-push` nunca foi deployada — nenhuma notificação funcionava | ✅ Corrigido (deploy) |
| 🔵 BAIXA | Uma função `SECURITY DEFINER` sem `SET search_path` | ✅ Corrigido (migration 064) |
| ⚪ ACEITO | Fotos de perfil públicas por URL | Risco conhecido, padrão do mercado |
| ⚪ ACEITO | Catálogo de preços/planos legível por anônimos | Intencional |

**Veredito:** o modelo de segurança (RLS em tudo + RPCs `SECURITY DEFINER` com `auth.uid()`) é sólido e resistiu a todas as tentativas de exploração. Os achados críticos foram corrigidos e re-testados.

---

## ACHADO #1 — 🔴 CRÍTICA — XP, moedas e progresso forjáveis

**O problema.** As migrations 017/018 documentavam funções internas como protegidas *"sem GRANT a authenticated — chamadas apenas por triggers"*. Essa premissa estava **errada**: o PostgreSQL concede `EXECUTE` a `PUBLIC` por padrão em toda função nova. Não conceder ≠ negar.

**O que um atacante conseguia** (confirmado por sondagem real, não teoria):
```
POST /rest/v1/rpc/award_jornada_xp
{ "p_user_id": "<qualquer uuid>", "p_xp": 999999 }
```
- XP infinito na Jornada → resgatar todos os tiers do battle pass (coins e dias de VIP)
- `update_quest_progress` → completar qualquer missão de qualquer pessoa
- `unlock_jornada_premium` → passe premium de graça
- `start_new_season` / `reset_season_rankings` → destruir a temporada de todos os usuários

**Correção** (migration `061_lockdown_internal_functions.sql`), em duas camadas:
1. `REVOKE` explícito em 9 funções internas, com `GRANT` só para `service_role`;
2. `ALTER DEFAULT PRIVILEGES ... REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated` — **toda função criada daqui em diante nasce trancada**, e o `GRANT` explícito (que o projeto já fazia em 100% das RPCs de cliente) passou a ser obrigatório de fato.

**Re-teste:** `42501 permission denied` em todas. RPCs legítimas seguem funcionando.

---

## ACHADO #2 — 🟠 ALTA — Recompensa de perfil farmável

**O problema.** `reward_profile_completion(p_completion)` confiava no número enviado pelo app. Bastava chamar com `p_completion = 100` para receber 150 moedas sem preencher nada. Pior: a tela chamava a recompensa **antes** de salvar, premiando dados velhos.

**Correção** (migration `057`): criada `calculate_profile_completion_sql()` — o servidor recalcula a completude lendo o próprio banco e **ignora** o parâmetro do cliente. A ordem no app foi invertida (salva → recompensa). O novo marco de 6 fotos (`reward_six_photos`) conta as fotos no servidor e é idempotente por `coin_transactions.reason`.

---

## ACHADO #3 — 🟠 ALTA — Cadastro de menor de idade

**O problema.** No app nativo o seletor só oferecia anos de 18+ atrás, mas no navegador o campo é `<input type="date">`, onde o atributo `max` é apenas sugestão: dava para **digitar** uma data qualquer. O "Continuar" só checava se o campo estava preenchido, e **não havia nenhuma trava no banco**. Para um app de encontros com registro jurídico de consentimento, isso é risco legal grave.

**Correção** (migration `057` + `onboarding.tsx`): validação de idade no passo com aviso visível **e** trigger `fn_enforce_adult_birthday` no banco, que rejeita qualquer `INSERT`/`UPDATE` com data de nascimento menor de 18 anos — defesa em profundidade.

---

## ACHADO #4 — 🟡 MÉDIA — Motor de reputação silenciosamente morto

**O problema.** A coluna `reviews.status` tinha dois vocabulários conflitantes: a migration 016 (motor da Aura, com pesos e anti-troll) usa `active/quarantined/rejected`; a 048 assumiu `published/pending_moderation` via `ADD COLUMN IF NOT EXISTS`, que virou no-op. Como o trigger da 016 roda **depois** (ordem alfabética) e sobrescreve o status, o `INSERT` nunca falhava — o dano era invisível:

- `get_profile_reputation` e `get_profile_reviews` filtravam `'published'` e retornavam **sempre vazio** → cartão de reputação, anéis e histograma mortos;
- a auto-moderação da 048 (nota baixa → quarentena) era anulada;
- o `UPDATE` de Aura em `submit_review` nunca encontrava linhas.

Impacto de segurança: reviews negativas **não geravam quarentena**, enfraquecendo a proteção contra abuso que é o coração do produto.

**Correção** (migration `063`): normalização idempotente dos valores para o vocabulário da 016, `CHECK` canônico, funções da 048/052 recriadas com o filtro certo, e o trigger de moderação renomeado para rodar **por último**, apenas escalando (nunca rebaixando) a decisão da engine.

---

## ACHADO #5 — 🟡 MÉDIA — Notificações push nunca funcionaram

**O problema.** A edge function `send-push` existia no repositório desde a migration 037, com triggers `pg_net` chamando-a em nova mensagem, novo match e mudança do Trato — mas **nunca foi deployada**. Sondagem retornou `404 NOT_FOUND`. Como os triggers engolem exceções por design, a falha era 100% silenciosa: nenhum usuário jamais recebeu push.

**Correção:** função deployada. Re-teste confirma que ela recusa chamadas não autorizadas (`403 Unauthorized` com a anon key) — só o banco, com `service_role`, consegue disparar notificações. Sem isso, qualquer pessoa poderia enviar push spam para qualquer usuário.

⚠️ **Ainda pendente (config do dono):** os triggers precisam de `ALTER DATABASE postgres SET app.supabase_url = '...'` e `app.service_role_key = '...'` no painel do Supabase. Sem isso os pushes continuam sem sair.

---

## ACHADO #6 — 🔵 BAIXA — `SECURITY DEFINER` sem `search_path`

`fn_on_verification_approved` era a **única** função `SECURITY DEFINER` de todo o schema sem `SET search_path` — e justamente a que concede `is_verified = true`. Exploração é difícil no Supabase (o PostgREST fixa o `search_path`), mas é a função errada para ficar sem proteção. **Corrigido** na migration `064`.

---

## O que foi testado e está SEGURO ✅

Tudo abaixo foi verificado com requisições reais usando a `anon key`:

**Row Level Security** — 23 tabelas sensíveis testadas para leitura direta, todas retornaram vazio:
`users`, `messages`, `matches`, `o_trato_logs`, `reviews`, `wallet`, `location_logs`, `profile_photos`, `ai_personas`, `ai_messages`, `push_tokens`, `coin_transactions`, `user_likes`, `live_checkins`, `piques`, `user_reports`, `admin_actions_log`, `quests`, `pass_tiers`, `seasons`, `review_tags`, `ai_name_pool`, `crushtime_rounds`.

**Escrita direta bloqueada** — tentativas de `INSERT` em `users`, `wallet`, `reviews` e `coin_transactions` retornaram `42501 permission denied`. Não é possível se dar saldo ou plantar avaliações.

**Painel administrativo** — `admin_grant_coins`, `admin_set_verification`, `admin_update_pricing` e `admin_get_dashboard_stats` retornam `unauthorized`. Não há caminho para virar admin, se auto-verificar ou zerar o preço dos itens.

**Edge functions** — `credit-coins` e `chat-with-ai` retornam `401 not_authenticated` sem um JWT de usuário válido. Especificamente, **não é possível forjar compra de moedas**: a função valida a transação servidor-a-servidor na API do RevenueCat antes de creditar, e a RPC de crédito não tem `GRANT` para clientes.

**Storage** — upload e remoção exigem que a pasta seja o próprio `auth.uid()` (sem path traversal). O bucket de selfies de verificação é privado: acesso por URL pública retorna erro; só o dono e o admin leem.

**Anti-gaming do quiz da Aura v3** — `get_review_quiz` entrega as perguntas **sem os pesos** de cada resposta, e a tabela `review_quiz_questions` está fechada por RLS. Ninguém consegue descobrir qual opção vale mais e mirar a nota. A nota é calculada exclusivamente no servidor.

**Anti-cheat do CrushTime** — a tabela `crushtime_rounds` não tem policy de leitura: o cliente nunca recebe quem é o admirador, e o palpite é validado no servidor.

**Segredos** — nenhuma chave secreta no bundle do app. As únicas variáveis `EXPO_PUBLIC_*` são a URL e a `anon key` do Supabase, ambas públicas por natureza e protegidas por RLS. A chave do OpenRouter e a `service_role` vivem apenas nos secrets das edge functions.

---

## Riscos aceitos (decisão de produto)

**Fotos de perfil públicas por URL.** O bucket `profile-photos` é público, então quem tiver o link acessa a foto sem autenticação — inclusive após um unmatch ou bloqueio. É o padrão do mercado (Tinder, Bumble e Badoo fazem igual, por causa de CDN e performance) e a alternativa (URLs assinadas) tem custo alto de latência. **Recomendação futura:** migrar para URLs assinadas com validade curta se/quando o app crescer, priorizando os perfis com modo incógnito.

**Catálogo público.** `plan_definitions`, `pricing_config` e `coin_packages` são legíveis por anônimos — é a vitrine de preços, precisa ser pública. Nenhum dado pessoal ali.

---

## Recomendações antes do lançamento

1. **Configurar os parâmetros de push** no banco (ver Achado #5), senão nenhuma notificação sai — incluindo os avisos do Ímã.
2. **Agendar os cron jobs** que estão apenas documentados em comentários:
   - limpeza de `location_logs` com mais de 48h (**dado de geolocalização é sensível sob a LGPD** — hoje a limpeza só existe como função, sem agendamento, e os registros se acumulam indefinidamente);
   - decaimento temporal da Aura (`calculate_dynamic_aura`).
3. **Rate limiting** — não há limite de requisições nas RPCs. Um usuário autenticado pode martelar `get_discovery_profiles` ou `chat-with-ai` (esta última custa dinheiro em tokens de LLM). Avaliar o rate limiting do próprio Supabase ou um contador por usuário nas funções mais caras.
4. **Denúncia de usuário** — a RPC `submit_user_report` existe, mas **não há tela** para o usuário denunciar. Além de exigência da App Store, é a principal ferramenta de defesa da comunidade.
5. **Consolidar as migrations 001–023**, que vivem soltas fora da pasta `migrations/`. Hoje um ambiente novo não é reprodutível — e reprodutibilidade é pré-requisito para responder a incidentes.

---

*Auditoria conduzida por Claude (Fable 5). Achados críticos corrigidos e re-testados na mesma sessão.*
