# 🚕 Rydo

Aplicativo original de corridas (estilo Uber/99, sem copiar marca ou assets de terceiros), criado por **Iran Vilacas**. Roda em **Android, iOS e web** (Expo / React Native), visual de app mobile nativo, paleta preto/branco/azul e bottom sheet sobre o mapa.

## O que funciona

- **Seletor de perfil no topo**: alterna Passageiro/Motorista/Admin com um clique, sem validação de e-mail/SMS (para testar o fluxo completo).
- **Mapa real na web**: Leaflet + OpenStreetMap (tiles claros CARTO), rota em azul vibrante traçada pelo OSRM (grátis, sem chave de API paga), pins de origem/destino e carro do motorista se movendo. No Android/iOS, mapa ilustrativo com a mesma rota.
- **Passageiro**: mapa em tela cheia, geolocalização real do aparelho, busca de origem/destino com sugestões do Nominatim (fallback: locais de Rio das Ostras/Macaé pré-cadastrados), distância (km) e tempo (min) automáticos da rota, categorias **Básico / Conforto / Moto** com preço dinâmico, botão **Solicitar Corrida** → "Procurando motorista..." → atualiza quando o motorista aceita.
- **Corrida em andamento**: foto/nome do motorista, modelo e placa do carro, status em tempo real (Indo até você → Chegou → Em viagem → Finalizada), cancelar, avaliação por estrelas e histórico salvo.
- **Motorista**: botão Online/Offline, painel superior preto com ganhos do dia e total de corridas, card flutuante de solicitação pendente (valor, distância, origem, destino) com Aceitar (azul)/Recusar, controles "Cheguei ao local" → "Iniciar viagem" → "Finalizar corrida".
- **Estado persistente** (AsyncStorage/LocalStorage): a corrida criada no Modo Passageiro aparece em tempo real no Modo Motorista no mesmo aparelho, e sobrevive ao fechar o app.
- **Pagamento simulado**: seletor Pix (QR/copia-e-cola de demonstração), cartão salvo ou dinheiro antes de solicitar (nenhuma cobrança real).
- **Segurança e confiança**: PIN de embarque de 4 dígitos gerado no aceite (passageiro mostra, motorista valida antes de iniciar), compartilhar corrida (resumo copiável com placa/motorista/destino) e botão SOS com modal de emergência (190/192) e registro de ocorrência.
- **Chat interno** na corrida ativa entre passageiro e motorista, com mensagens rápidas, texto livre, badge de não lidas e alerta sonoro (Web Audio) — sem expor telefone. Bipe também ao tocar corrida nova.
- **Carteira do motorista**: saldo disponível, pendente, comissão descontada, saque via Pix simulado com histórico; Admin mostra método de pagamento e status de repasse por corrida (com filtro).
- **KYC do motorista**: cadastro com upload simulado de CNH, CRLV e selfie; Admin revisa os documentos e clica Aprovar / Solicitar ajuste / Bloquear.
- **Cancelamento com aviso**: após o aceite, cancelar cobra taxa simbólica configurável no Admin (padrão R$ 5,00).
- **Painel Administrativo (Modo Admin)**: sidebar preta no desktop e menu responsivo no mobile, no mesmo estado persistente. Dashboard com faturamento total, lucro da plataforma (comissão configurada), total de corridas (andamento/finalizadas/canceladas), motoristas online e gráfico de corridas/receita por categoria (Básico/Conforto/Moto).
- **Tarifas dinâmicas**: no Admin dá para editar comissão (%), bandeirada, valor por km e por minuto de cada categoria — salva na hora e o preço do Modo Passageiro e o líquido do motorista recalculam automaticamente.
- **Gestão**: tabela de motoristas (veículo, placa, avaliação, status Aprovado/Pendente/Bloqueado, ações Aprovar/Bloquear) e histórico geral de corridas com filtro por status, valor total, líquido do motorista e comissão do app. Registros de demonstração vêm marcados como exemplo.

## Base real já construída

- **Geolocalização real** do aparelho (expo-location), com permissão.
- **Autenticação real via Supabase** (cadastro/login por e-mail e senha) quando o `.env` estiver preenchido.
- **Banco de dados real**: `supabase/schema.sql` cria `profiles`, `pricing_settings`, `drivers`, `rides`, `messages`, `withdrawals` e `sos_alerts`, com RLS completa, Realtime em corridas/mensagens/motoristas e bucket privado `driver-documents` para CNH/CRLV/selfie.
- **Cadastro de motorista** no app (nome, CNH, categoria, veículo, placa, ano) gravando no Supabase com status `pending` para **aprovação manual**.
- Cálculo de distância/preço/tempo por categoria.

### Para ativar o backend (passos do Iran)

Ordem de execução do SQL (tudo num arquivo só, já na ordem certa):

1. Criar o projeto no Supabase (conta do Iran) e abrir **Dashboard > SQL Editor > New query**.
2. Colar o conteúdo inteiro de `supabase/schema.sql` e clicar **Run**. O arquivo cria, nesta ordem: extensões → tabelas (`profiles`, `pricing_settings` com as tarifas iniciais, `drivers`, `rides`, `messages`, `withdrawals`, `sos_alerts`) → índices → função `public.is_admin()` (SECURITY DEFINER) → **RLS ativada nas 7 tabelas com todas as políticas** (perfil próprio sem mudar papel; tarifas leitura pública/escrita admin; motorista sem aprovar a si mesmo nem mudar saldo; corrida `searching` visível só para motorista aprovado e online; chat só para participantes; saques e SOS do próprio usuário, admin processa/resolve) → Realtime em `rides`/`messages`/`drivers` → bucket privado `driver-documents` com políticas de upload/leitura do próprio motorista (admin lê para revisar KYC).
3. Copiar `.env.example` para `.env` e preencher `EXPO_PUBLIC_SUPABASE_URL` e `EXPO_PUBLIC_SUPABASE_ANON_KEY` com a URL e a chave **publicável/anon** (Project Settings > API). Nunca usar `service_role` no app.
4. Criar seu usuário, promover a admin manualmente no SQL (`update public.profiles set role='admin' where id='<seu-uuid>';`) e aprovar motoristas no painel (conferir CNH/CRLV/selfie e antecedentes antes de `status='approved'`).

Status/tarifas do app já estão alinhados ao schema: categorias `basico/conforto/moto` (bandeirada 4,50/6,50/3,00; km 1,80/2,40/1,10; min 0,25/0,35/0,15; comissão 15%/15%/12%; cancelamento R$ 5,00), status `searching/accepted/arrived/in_progress/completed/cancelled`, pagamento `pix/card/cash`, PIN de embarque, mensagens, saques e SOS. Pagamentos continuam **simulados** até existir gateway (Mercado Pago/Asaas/Stripe) com backend — os pontos de integração estão comentados no código (`src/rides.ts`, `App.tsx`).

Sem o `.env`, o app roda em modo demonstração local (corridas simuladas), para testar a experiência.

## O que depende de contas/chaves do Iran

- **Google Maps/Mapbox**: mapa visual é ilustrativo; rotas reais, trânsito e ETA preciso exigem API paga de mapas.
- **Gateway de pagamento** (Mercado Pago, Stripe, Pagar.me etc.): pagamentos estão preparados no schema (`payment_status`) mas **desligados** até existir conta de gateway + backend para cobranças e repasse a motoristas. Nunca colocar chave secreta no app.
- **Play Store / App Store**: contas Google Play e Apple Developer para publicar.

## Requisitos legais para operar no Brasil (não é operação pronta)

Este app é a base técnica; operar transporte por aplicativo de verdade exige, no mínimo:

- **Empresa com CNPJ** e CNAE adequado, contabilidade e impostos sobre a intermediação.
- **Lei 13.640/2018** e a **regulamentação de cada município** onde operar (cadastro da empresa, taxas, exigências locais — varia por cidade, ex.: Rio das Ostras/Macaé).
- **Motoristas**: CNH categoria B ou superior com observação EAR (exerce atividade remunerada), veículo dentro da idade máxima local, seguro APP (acidentes pessoais de passageiros) e DPVAT/SPVAT em dia.
- **Verificação de antecedentes** criminais e da CNH de cada motorista antes da aprovação, e revalidação periódica.
- **Seguro** da operação, suporte ao passageiro/motorista, canal de emergência e política de privacidade/LGPD (dados de localização são sensíveis).
- Termos de uso, contrato com motoristas (autônomos) e emissão de recibos/notas conforme o município.

Sem essas etapas, não prometa nem inicie operação comercial — use apenas para testes com pessoas conhecidas.

## Rodar localmente

```bash
npm install
npm test
npm run typecheck
npx expo start
```

Web: `npx expo export --platform web`

---

✦ Marca do autor — **Iran Vilacas** · Analista de Desenvolvimento Jr. | Sistemas de Informação
GitHub: https://github.com/IranVilacas · LinkedIn: https://www.linkedin.com/in/iran-vilacas-0ba99320a/ · Rio das Ostras/RJ
Construído com curiosidade, código e persistência.
