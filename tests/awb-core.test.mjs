import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMod7CheckDigit,
  validateSerialMod7,
  parseSingleAwb,
  extractBulkAwbs,
  calculateChargeableWeight,
} from '../public/data/awb-core.js';
import { AIR_CARRIERS } from '../public/data/carriers.js';

test('Mod-7 check digit validation and auto-fix', () => {
  // 1234567 % 7 = 5
  assert.equal(computeMod7CheckDigit('1234567'), 5);
  assert.equal(validateSerialMod7('12345675').valid, true);
  assert.equal(validateSerialMod7('12345674').valid, false);
  assert.equal(validateSerialMod7('12345674').expectedCheckDigit, 5);

  const valid = parseSingleAwb('016-12345675');
  assert.equal(valid.state, 'valid');
  assert.equal(valid.prefix, '016');
  assert.equal(valid.serial, '12345675');

  const invalid = parseSingleAwb('176 1234 5679');
  assert.equal(invalid.state, 'invalid_mod7');
  assert.equal(invalid.autoFixedFull, '176-12345675');
});

test('Bulk manifest AWB extraction deduplicates and separates valid/invalid', () => {
  const manifest = `
    Pre-alert for tonight's departures:
    UA: 016-12345675 (ORD-FRA)
    EK: 176 1234 5675 (DXB-JFK)
    Duplicate UA: 01612345675
    Typo LH: 020-12345679
  `;
  const res = extractBulkAwbs(manifest);
  assert.equal(res.totalFound, 3);
  assert.equal(res.valid.length, 2);
  assert.equal(res.invalid.length, 1);
  assert.equal(res.invalid[0].autoFixedFull, '020-12345675');
});

test('Airfreight chargeable weight and aircraft deck clearance', () => {
  // 2 pieces x 120 x 80 x 100 cm = 1.92 CBM
  // At 1:6000 => 320 kg volumetric vs 200 kg gross => Volume-Rated, 320 kg chargeable
  const r1 = calculateChargeableWeight(
    [{ pieces: 2, length: 120, width: 80, height: 100, weight: 200 }],
    { unitSystem: 'metric', divisor: 6000 }
  );
  assert.equal(r1.totalPieces, 2);
  assert.ok(Math.abs(r1.totalCbm - 1.92) < 0.0001);
  assert.ok(Math.abs(r1.volumetricKg - 320) < 0.01);
  assert.ok(Math.abs(r1.chargeableKg - 320) < 0.01);
  assert.equal(r1.ratingBasis, 'Volume-Rated');
  assert.equal(r1.deckLevel, 'ok');

  // Height 175 cm triggers main-deck freighter warning (> 160 cm)
  const r2 = calculateChargeableWeight(
    [{ pieces: 1, length: 120, width: 100, height: 175, weight: 900 }],
    { unitSystem: 'metric', divisor: 6000 }
  );
  assert.equal(r2.ratingBasis, 'Weight-Rated');
  assert.equal(r2.deckLevel, 'warn');
});

test('Carrier database integrity check', () => {
  const keys = Object.keys(AIR_CARRIERS);
  assert.ok(keys.length >= 90, `Expected >= 90 carriers, got ${keys.length}`);
  for (const [prefix, c] of Object.entries(AIR_CARRIERS)) {
    assert.match(prefix, /^\d{3}$/, `Invalid prefix ${prefix}`);
    assert.ok(c.name && c.iata && typeof c.url === 'function', `Incomplete carrier ${prefix}`);
    const sampleUrl = c.url(prefix, '12345675', `${prefix}12345675`);
    assert.ok(sampleUrl.startsWith('https://'), `Non-HTTPS URL for ${prefix}: ${sampleUrl}`);
  }
});
