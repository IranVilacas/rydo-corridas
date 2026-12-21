# 🚕 Rydo

Aplicativo original de corridas (estilo Uber/99, sem copiar marca ou assets de terceiros), criado por **Iran Vilacas**. Roda em **Android, iOS e web** (Expo / React Native), visual de app mobile nativo, paleta preto/branco/azul e bottom sheet sobre o mapa.

## O que funciona

- **Seletor de perfil no topo**: alterna Passageiro/Motorista/Admin com um clique, sem validação de e-mail/SMS (para testar o fluxo completo).
- **Mapa real na web**: Leaflet + OpenStreetMap (tiles claros CARTO), rota em azul vibrante traçada pelo OSRM (grátis, sem chave de API paga), pins de origem/destino e carro do motorista se movendo. No Android/iOS, mapa ilustrativo com a mesma rota.
- **Passageiro**: mapa em tela cheia, geolocalização real do aparelho, busca de origem/destino com sugestões do Nominatim (fallback: locais de Rio das Ostras/Macaé pré-cadastrados), distância (km) e tempo (min) automáticos da rota, categorias **Básico / Conforto / Moto** com preço dinâmico, botão **Solicitar Corrida** → "Procurando motorista..." → atualiza quando o motorista aceita.
- **Corrida em andamento**: foto/nome do motorista, modelo e placa do carro, status em tempo real (Indo até você → Chegou → Em viagem → Finalizada), cancelar, avaliação por estrelas e histórico salvo.
- **Motorista**: botão Online/Offline, painel superior preto com ganhos do dia e total de corridas, card flutuante de solicitação pendente (valor, distância, origem, destino) com Aceitar (azul)/Recusar, controles "Cheguei ao local" → "Iniciar viagem" → "Finalizar corrida".
- **Estado persistente** (AsyncStorage/LocalStorage): a corrida criada no Modo Passageiro aparece em tempo real no Modo Motorista no mesmo aparelho, e sobrevive ao fechar o app.
- **Pagamento simulado**: Pix, cartão ou dinheiro (nenhuma cobrança real).
- **Painel Administrativo (Modo Admin)**: sidebar preta no desktop e menu responsivo no mobile, no mesmo estado persistente. Dashboard com faturamento total, lucro da plataforma (comissão configurada), total de corridas (andamento/finalizadas/canceladas), motoristas online e gráfico de corridas/receita por categoria (Básico/Conforto/Moto).
- **Tarifas dinâmicas**: no Admin dá para editar comissão (%), bandeirada, valor por km e por minuto de cada categoria — salva na hora e o preço do Modo Passageiro e o líquido do motorista recalculam automaticamente.
- **Gestão**: tabela de motoristas (veículo, placa, avaliação, status Aprovado/Pendente/Bloqueado, ações Aprovar/Bloquear) e histórico geral de corridas com filtro por status, valor total, líquido do motorista e comissão do app. Registros de demonstração vêm marcados como exemplo.

## Base real já construída

- **Geolocalização real** do aparelho (expo-location), com permissão.
- **Autenticação real via Supabase** (cadastro/login por e-mail e senha) quando o `.env` estiver preenchido.
- **Banco de dados real**: `supabase/schema.sql` cria tabelas `profiles`, `drivers` e `rides`, com Row Level Security, Realtime para status da corrida/posição e bucket privado `driver-documents` para foto da CNH.
- **Cadastro de motorista** no app (nome, CNH, categoria, veículo, placa, ano) gravando no Supabase com status `pending` para **aprovação manual**.
- Cálculo de distância/preço/tempo por categoria.

### Para ativar o backend (passos do Iran)

1. Criar projeto no Supabase (conta dele) e rodar `supabase/schema.sql` no SQL Editor.
2. Copiar `.env.example` para `.env` com URL e chave **publicável/anon** do projeto (nunca `service_role`).
3. Aprovar motoristas manualmente no painel (conferir CNH, veículo e antecedentes antes de mudar `status` para `approved`).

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
