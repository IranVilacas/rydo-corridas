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
