/**
 * Pure Airfreight AWB Validation, Extraction, and Chargeable Weight Engine
 * Zero DOM dependencies so it runs identically in browser and Node tests.
 */

/**
 * Computes the IATA Mod-7 check digit for a 7-digit serial base.
 * @param {string} sevenDigits
 * @returns {number}
 */
export function computeMod7CheckDigit(sevenDigits) {
  const num = Number.parseInt(sevenDigits, 10);
  if (!Number.isFinite(num) || !/^\d{7}$/.test(sevenDigits)) return -1;
  return num % 7;
}

/**
 * Validates an 8-digit AWB serial against the IATA Mod-7 rule.
 * @param {string} serial8
 * @returns {{ valid: boolean, checkDigit: number, expectedCheckDigit: number }}
 */
export function validateSerialMod7(serial8) {
  if (!/^\d{8}$/.test(serial8)) {
    return { valid: false, checkDigit: -1, expectedCheckDigit: -1 };
  }
  const base7 = serial8.slice(0, 7);
  const checkDigit = Number.parseInt(serial8[7], 10);
  const expectedCheckDigit = computeMod7CheckDigit(base7);
  return {
    valid: checkDigit === expectedCheckDigit,
    checkDigit,
    expectedCheckDigit,
  };
}

/**
 * Parses a single raw user string into a structured MAWB analysis.
 * Accepts formats like: 016-12345675, 016 1234 5675, 01612345675, MAWB 016-12345675
 * @param {string} raw
 */
export function parseSingleAwb(raw) {
  const trimmed = String(raw || '').trim();
  const digits = trimmed.replace(/\D/g, '');

  if (digits.length === 0) {
    return { state: 'empty', digits: '' };
  }

  if (digits.length < 11) {
    return {
      state: 'incomplete',
      digits,
      prefix: digits.slice(0, 3),
      remaining: 11 - digits.length,
    };
  }

  if (digits.length > 11) {
    // Check if there is a clean 11-digit AWB pattern embedded
    const match = trimmed.match(/\b(\d{3})[-\s]?(\d{4})[-\s]?(\d{4})\b/);
    if (match) {
      return buildParsedAwb(match[1], match[2] + match[3]);
    }
    return {
      state: 'too_long',
      digits,
      length: digits.length,
    };
  }

  return buildParsedAwb(digits.slice(0, 3), digits.slice(3, 11));
}

function buildParsedAwb(prefix, serial) {
  const mod7 = validateSerialMod7(serial);
  const full = `${prefix}-${serial}`;
  const compact = `${prefix}${serial}`;
  const spaced = `${prefix} ${serial.slice(0, 4)} ${serial.slice(4)}`;
  const autoFixedSerial = `${serial.slice(0, 7)}${mod7.expectedCheckDigit}`;
  const autoFixedFull = `${prefix}-${autoFixedSerial}`;

  return {
    state: mod7.valid ? 'valid' : 'invalid_mod7',
    valid: mod7.valid,
    prefix,
    serial,
    full,
    compact,
    spaced,
    checkDigit: mod7.checkDigit,
    expectedCheckDigit: mod7.expectedCheckDigit,
    autoFixedSerial,
    autoFixedFull,
  };
}

/**
 * Extracts and deduplicates all 11-digit MAWB candidates from arbitrary text
 * (emails, pre-alerts, CSVs, flight manifests).
 * @param {string} text
 */
export function extractBulkAwbs(text) {
  const source = String(text || '');
  // Match 3 digits + optional separator + 4 digits + optional separator + 4 digits
  const regex = /(?<!\d)(\d{3})[-\s]?(\d{4})[-\s]?(\d{4})(?!\d)/g;
  const seen = new Set();
  const valid = [];
  const invalid = [];

  let match;
  while ((match = regex.exec(source)) !== null) {
    const prefix = match[1];
    const serial = match[2] + match[3];
    const compact = prefix + serial;
    if (seen.has(compact)) continue;
    seen.add(compact);

    const parsed = buildParsedAwb(prefix, serial);
    if (parsed.valid) {
      valid.push(parsed);
    } else {
      invalid.push(parsed);
    }
  }

  return {
    totalFound: valid.length + invalid.length,
    valid,
    invalid,
  };
}

/**
 * Airfreight Chargeable Weight & Dimensional Clearance Calculator
 *
 * @param {Array<{ pieces: number, length: number, width: number, height: number, weight: number }>} lines
 * @param {{ unitSystem?: 'metric' | 'imperial', divisor?: 6000 | 5000 }} options
 */
export function calculateChargeableWeight(lines, options = {}) {
  const unitSystem = options.unitSystem === 'imperial' ? 'imperial' : 'metric';
  const divisor = options.divisor === 5000 ? 5000 : 6000;

  let totalPieces = 0;
  let totalGrossKg = 0;
  let totalCbm = 0;
  let maxHeightCm = 0;
  let maxLengthCm = 0;
  let maxWidthCm = 0;

  const lineResults = (lines || []).map((line) => {
    const pieces = Math.max(0, Number(line.pieces) || 0);
    const lRaw = Math.max(0, Number(line.length) || 0);
    const wRaw = Math.max(0, Number(line.width) || 0);
    const hRaw = Math.max(0, Number(line.height) || 0);
    const wtRaw = Math.max(0, Number(line.weight) || 0);

    const lCm = unitSystem === 'imperial' ? lRaw * 2.54 : lRaw;
    const wCm = unitSystem === 'imperial' ? wRaw * 2.54 : wRaw;
    const hCm = unitSystem === 'imperial' ? hRaw * 2.54 : hRaw;
    const grossKg = unitSystem === 'imperial' ? wtRaw * 0.45359237 : wtRaw;

    const lineCbm = pieces > 0 && lCm > 0 && wCm > 0 && hCm > 0 ? (pieces * lCm * wCm * hCm) / 1_000_000 : 0;

    if (pieces > 0) {
      totalPieces += pieces;
      if (hCm > maxHeightCm) maxHeightCm = hCm;
      if (lCm > maxLengthCm) maxLengthCm = lCm;
      if (wCm > maxWidthCm) maxWidthCm = wCm;
    }
    totalGrossKg += grossKg;
    totalCbm += lineCbm;

    return {
      pieces,
      lineCbm,
      grossKg,
    };
  });

  // Volumetric weight in kg: totalCbm * (1_000_000 / divisor)
  // For 1:6000 -> 166.6667 kg/CBM; for 1:5000 -> 200 kg/CBM
  const volumetricKg = (totalCbm * 1_000_000) / divisor;
  const chargeableKg = Math.max(totalGrossKg, volumetricKg);
  const densityKgPerCbm = totalCbm > 0 ? totalGrossKg / totalCbm : 0;

  let ratingBasis = 'Neutral';
  if (chargeableKg > 0) {
    ratingBasis = volumetricKg > totalGrossKg ? 'Volume-Rated' : 'Weight-Rated';
  }

  let deckGuidance = 'Standard Lower-Deck Eligible';
  let deckLevel = 'ok';
  if (maxHeightCm > 244 || maxLengthCm > 606) {
    deckGuidance = 'Outsize / Heavy-Lift Charter Check Required';
    deckLevel = 'danger';
  } else if (maxHeightCm > 160) {
    deckGuidance = 'Main-Deck Freighter Required (Height > 160 cm exceeds Pax Belly)';
    deckLevel = 'warn';
  } else if (maxHeightCm > 110) {
    deckGuidance = 'Widebody Lower-Deck Required (Exceeds Narrowbody 110 cm)';
    deckLevel = 'info';
  }

  const kgToLb = 2.20462262;
  return {
    unitSystem,
    divisor,
    totalPieces,
    totalCbm,
    totalGrossKg,
    totalGrossLb: totalGrossKg * kgToLb,
    volumetricKg,
    volumetricLb: volumetricKg * kgToLb,
    chargeableKg,
    chargeableLb: chargeableKg * kgToLb,
    densityKgPerCbm,
    ratingBasis,
    maxHeightCm,
    deckGuidance,
    deckLevel,
    lineResults,
  };
}
