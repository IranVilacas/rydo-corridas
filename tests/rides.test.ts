import { test } from 'node:test';
import assert from 'node:assert';
import { PLACES, CATEGORIES, distanceKm, estimate } from '../src/rides';

test('distância mínima e positiva', () => {
  assert.ok(distanceKm(PLACES[0], PLACES[0]) >= 0.8);
  assert.ok(distanceKm(PLACES[0], PLACES[9]) > distanceKm(PLACES[0], PLACES[1]));
});

test('preço cresce com categoria premium', () => {
  const pop = estimate(PLACES[0], PLACES[1], CATEGORIES[0]);
  const confort = estimate(PLACES[0], PLACES[1], CATEGORIES[1]);
  assert.ok(confort.price > pop.price);
  assert.ok(pop.minutes >= 3);
});

import {
  DEFAULT_PRICING, EMPTY_WALLET, generatePin, pinMatches,
  requestWithdrawal, simulatedPixPayload, splitFare,
} from '../src/rides';

test('tarifas e comissão alinhadas ao schema (basico/conforto 15%, moto 12%)', () => {
  assert.equal(DEFAULT_PRICING.categories.basico.base, 4.5);
  assert.equal(DEFAULT_PRICING.categories.conforto.perKm, 2.4);
  assert.equal(DEFAULT_PRICING.categories.moto.perMinute, 0.15);
  assert.equal(DEFAULT_PRICING.cancellationFee, 5);
  assert.equal(splitFare(20, DEFAULT_PRICING, 'basico').commission, 3);
  assert.equal(splitFare(20, DEFAULT_PRICING, 'Moto').commission, 2.4);
  assert.equal(splitFare(20, DEFAULT_PRICING, 'moto').driverNet, 17.6);
});

test('PIN de embarque tem 4 dígitos e valida', () => {
  const pin = generatePin(() => 0.5);
  assert.match(pin, /^[0-9]{4}$/);
  assert.ok(pinMatches(pin, pin));
  assert.ok(!pinMatches(pin, '0000'));
  assert.ok(!pinMatches(undefined, pin));
});

test('Pix simulado e saque da carteira', () => {
  assert.ok(simulatedPixPayload('12345678', 12.5).includes('SIMULADO'));
  const empty = requestWithdrawal(EMPTY_WALLET, 'hoje');
  assert.equal(empty.withdrawal, null);
  const { wallet, withdrawal } = requestWithdrawal(
    { available: 42.5, commissionTotal: 7.5, withdrawals: [] }, 'hoje');
  assert.equal(withdrawal?.amount, 42.5);
  assert.equal(wallet.available, 0);
  assert.equal(wallet.withdrawals.length, 1);
});
