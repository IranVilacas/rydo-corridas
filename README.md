# 🚕 Rydo

Aplicativo original de corridas (estilo Uber/99, sem copiar marca ou assets de terceiros), criado por **Iran Vilacas**. Roda em **Android, iOS e web** (Expo / React Native).

## O que funciona neste protótipo

- **Passageiro**: escolher origem e destino (locais de Rio das Ostras e Macaé), mapa ilustrativo com pinos, 3 categorias (Pop, Confort, Moto) com estimativa de preço, distância e tempo.
- **Corrida simulada em tempo real**: busca de motorista → aceite → motorista a caminho → viagem com carrinho se movendo no mapa → chegada.
- **Avaliação** com estrelas e **histórico** de corridas salvo no aparelho.
- **Pagamento simulado**: Pix, cartão ou dinheiro (nenhuma cobrança real).
- **Modo motorista**: ficar online, receber chamadas simuladas, aceitar/recusar e ver ganhos do dia (80% do valor).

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
