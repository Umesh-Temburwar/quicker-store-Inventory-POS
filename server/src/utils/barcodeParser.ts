import {
  BarcodeIdentifierType,
  BarcodeSymbology,
  Gs1ParsedData,
  ParsedBarcodeInfo,
} from '../types/barcode.js';

/** Official GS1 Mod-10 check-digit verification for GTIN-8, GTIN-12, GTIN-13, GTIN-14, ITF-14. */
export function isValidGtinCheckDigit(digits: string): boolean {
  if (!/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/.test(digits)) return false;
  const body = digits.slice(0, -1);
  const expected = Number(digits[digits.length - 1]);
  let sum = 0;
  for (let i = body.length - 1, pos = 0; i >= 0; i -= 1, pos += 1) {
    sum += Number(body[i]) * (pos % 2 === 0 ? 3 : 1);
  }
  const computed = (10 - (sum % 10)) % 10;
  return computed === expected;
}

export function computeGtinCheckDigit(bodyWithoutCheck: string): number {
  let sum = 0;
  for (let i = bodyWithoutCheck.length - 1, pos = 0; i >= 0; i -= 1, pos += 1) {
    sum += Number(bodyWithoutCheck[i]) * (pos % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

/**
 * GS1 General Specifications restricted-circulation / variable-measure prefixes.
 * Evaluates exact code length so valid NS-0 UPC-A (021000..., 049000...) and
 * GTIN-14 outer-case indicator 2 (2890...) are NEVER rejected.
 */
export function isRestrictedCirculationGtin(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  if (digits.length === 8) return digits.startsWith('0') || digits.startsWith('2');
  if (digits.length === 12) return digits.startsWith('2') || digits.startsWith('4');
  if (digits.length === 13) {
    return digits.startsWith('2') || digits.startsWith('02') || digits.startsWith('04');
  }
  if (digits.length === 14) {
    if (digits.startsWith('9')) return true;
    const inner13 = digits.slice(1);
    return inner13.startsWith('2') || inner13.startsWith('02') || inner13.startsWith('04');
  }
  return false;
}

/**
 * Expands an 8-digit UPC-E (with number system + check digit) or 6-digit core to 12-digit UPC-A.
 */
export function expandUpceToUpca(rawUpce: string): string | null {
  const digits = rawUpce.replace(/[\s\-]+/g, '');
  let ns = '0';
  let core = '';
  let providedCheck: number | null = null;

  if (/^\d{8}$/.test(digits)) {
    ns = digits[0];
    if (ns !== '0' && ns !== '1') return null;
    core = digits.slice(1, 7);
    providedCheck = Number(digits[7]);
  } else if (/^\d{7}$/.test(digits)) {
    ns = digits[0];
    if (ns !== '0' && ns !== '1') return null;
    core = digits.slice(1, 7);
  } else if (/^\d{6}$/.test(digits)) {
    core = digits;
  } else {
    return null;
  }

  const [d1, d2, d3, d4, d5, d6] = core.split('');
  let manufacturerAndItem: string;

  if (d6 === '0' || d6 === '1' || d6 === '2') {
    manufacturerAndItem = `${d1}${d2}${d6}0000${d3}${d4}${d5}`;
  } else if (d6 === '3') {
    manufacturerAndItem = `${d1}${d2}${d3}00000${d4}${d5}`;
  } else if (d6 === '4') {
    manufacturerAndItem = `${d1}${d2}${d3}${d4}00000${d5}`;
  } else {
    manufacturerAndItem = `${d1}${d2}${d3}${d4}${d5}0000${d6}`;
  }

  const body11 = `${ns}${manufacturerAndItem}`;
  const check = computeGtinCheckDigit(body11);
  if (providedCheck !== null && providedCheck !== check) {
    return null;
  }
  return `${body11}${check}`;
}

export function isValidIsbn10(raw: string): boolean {
  const clean = raw.replace(/[\s\-]+/g, '').toUpperCase();
  if (!/^\d{9}[\dX]$/.test(clean)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i += 1) {
    const val = clean[i] === 'X' ? 10 : Number(clean[i]);
    sum += val * (10 - i);
  }
  return sum % 11 === 0;
}

export function isbn10ToIsbn13(isbn10: string): string | null {
  const clean = isbn10.replace(/[\s\-]+/g, '').toUpperCase();
  if (!isValidIsbn10(clean)) return null;
  const body12 = `978${clean.slice(0, 9)}`;
  return `${body12}${computeGtinCheckDigit(body12)}`;
}

export function isbn13ToIsbn10(isbn13: string): string | null {
  const clean = isbn13.replace(/[\s\-]+/g, '');
  if (!/^978\d{10}$/.test(clean) || !isValidGtinCheckDigit(clean)) return null;
  const body9 = clean.slice(3, 12);
  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    sum += Number(body9[i]) * (10 - i);
  }
  const rem = (11 - (sum % 11)) % 11;
  const checkChar = rem === 10 ? 'X' : String(rem);
  return `${body9}${checkChar}`;
}

/**
 * Formats GS1 YYMMDD date into ISO YYYY-MM-DD (handling day "00" as last day of month per GS1 rules).
 */
export function parseGs1Date(yymmdd: string): string | undefined {
  if (!/^\d{6}$/.test(yymmdd)) return undefined;
  const yy = Number(yymmdd.slice(0, 2));
  const mm = Number(yymmdd.slice(2, 4));
  let dd = Number(yymmdd.slice(4, 6));
  if (mm < 1 || mm > 12) return undefined;

  const currentYear = new Date().getUTCFullYear();
  const currentCentury = Math.floor(currentYear / 100) * 100;
  const twoDigitCurrent = currentYear % 100;
  let fullYear = currentCentury + yy;
  const diff = yy - twoDigitCurrent;
  if (diff >= 51) fullYear -= 100;
  else if (diff <= -50) fullYear += 100;

  if (dd === 0) {
    // Last day of that month
    dd = new Date(Date.UTC(fullYear, mm, 0)).getUTCDate();
  }
  if (dd < 1 || dd > 31) return undefined;
  return `${fullYear}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

/**
 * Extracts GS1 Digital Link attributes from URLs like
 * https://id.gs1.org/01/08901234567893/10/BATCH1/17/271231?21=SER01
 */
export function parseGs1DigitalLink(input: string): Gs1ParsedData | null {
  try {
    const trimmed = input.trim();
    if (!/^https?:\/\//i.test(trimmed)) return null;
    const parsedUrl = new URL(trimmed);
    const segments = parsedUrl.pathname.split('/').filter(Boolean);
    const ai01Idx = segments.findIndex((seg) => seg === '01');
    if (ai01Idx === -1 || ai01Idx + 1 >= segments.length) return null;

    const candidateGtin = segments[ai01Idx + 1];
    if (!/^\d{8,14}$/.test(candidateGtin)) return null;

    const rawAis: Record<string, string> = {};
    for (let i = ai01Idx; i + 1 < segments.length; i += 2) {
      rawAis[segments[i]] = decodeURIComponent(segments[i + 1]);
    }
    parsedUrl.searchParams.forEach((value, key) => {
      if (/^\d{2,4}$/.test(key)) {
        rawAis[key] = value;
      }
    });

    const normalizedGtin = rawAis['01'].padStart(14, '0');
    const netKgKey = Object.keys(rawAis).find((k) => /^310\d$/.test(k));
    const netWeightKg = netKgKey
      ? Number(rawAis[netKgKey]) / Math.pow(10, Number(netKgKey[3]))
      : undefined;

    return {
      gtin: normalizedGtin,
      batchNo: rawAis['10'],
      mfgDate: rawAis['11'] ? parseGs1Date(rawAis['11']) : undefined,
      expiryDate: rawAis['17'] ? parseGs1Date(rawAis['17']) : rawAis['15'] ? parseGs1Date(rawAis['15']) : undefined,
      serialNumber: rawAis['21'],
      count: rawAis['30'] ? Number(rawAis['30']) : rawAis['37'] ? Number(rawAis['37']) : undefined,
      netWeightKg: Number.isFinite(netWeightKg) ? netWeightKg : undefined,
      digitalLinkUrl: trimmed,
      rawAis,
    };
  } catch {
    return null;
  }
}

/**
 * Parses GS1-128 / GS1 DataMatrix strings (both Human-Readable "(01)...(17)...(10)..."
 * and raw FNC1 / AIM symbology prefix "]C1" / "]d2" with ASCII 29 \x1d group separator).
 */
export function parseGs1ElementString(input: string): Gs1ParsedData | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const rawAis: Record<string, string> = {};

  // Format A: Parenthesized AIs, e.g. (01)08901234567893(17)271231(10)LOT99
  if (trimmed.includes('(01)')) {
    const regex = /\((\d{2,4})\)([^()]+)/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(trimmed)) !== null) {
      rawAis[match[1]] = match[2].trim();
    }
  } else {
    // Format B: Raw GS1 FNC1 stream starting with ]C1, ]d2, ]Q3, or 01<14 digits> + variable AIs separated by \x1d
    let stream = trimmed.replace(/^(?:\]C1|\]d2|\]Q3|\x1d)/i, '');
    if (!stream.startsWith('01') || stream.length < 16 || !/^\d{14}/.test(stream.slice(2, 16))) {
      return null;
    }

    let cursor = 0;
    while (cursor < stream.length) {
      if (stream[cursor] === '\x1d') {
        cursor += 1;
        continue;
      }
      const ai2 = stream.slice(cursor, cursor + 2);
      const ai4 = stream.slice(cursor, cursor + 4);
      if (ai2 === '01' || ai2 === '02') {
        rawAis[ai2] = stream.slice(cursor + 2, cursor + 16);
        cursor += 16;
      } else if (ai2 === '11' || ai2 === '13' || ai2 === '15' || ai2 === '17') {
        rawAis[ai2] = stream.slice(cursor + 2, cursor + 8);
        cursor += 8;
      } else if (/^310\d$/.test(ai4)) {
        rawAis[ai4] = stream.slice(cursor + 4, cursor + 10);
        cursor += 10;
      } else if (ai2 === '10' || ai2 === '21' || ai2 === '30' || ai2 === '37') {
        const gsIdx = stream.indexOf('\x1d', cursor + 2);
        const val = gsIdx === -1 ? stream.slice(cursor + 2) : stream.slice(cursor + 2, gsIdx);
        rawAis[ai2] = val;
        cursor = gsIdx === -1 ? stream.length : gsIdx + 1;
      } else {
        break;
      }
    }
  }

  if (!rawAis['01'] || !/^\d{8,14}$/.test(rawAis['01'])) return null;

  const netKgKey = Object.keys(rawAis).find((k) => /^310\d$/.test(k));
  const netWeightKg = netKgKey
    ? Number(rawAis[netKgKey]) / Math.pow(10, Number(netKgKey[3]))
    : undefined;

  return {
    gtin: rawAis['01'].padStart(14, '0'),
    batchNo: rawAis['10'],
    mfgDate: rawAis['11'] ? parseGs1Date(rawAis['11']) : undefined,
    expiryDate: rawAis['17'] ? parseGs1Date(rawAis['17']) : rawAis['15'] ? parseGs1Date(rawAis['15']) : undefined,
    serialNumber: rawAis['21'],
    count: rawAis['30'] ? Number(rawAis['30']) : rawAis['37'] ? Number(rawAis['37']) : undefined,
    netWeightKg: Number.isFinite(netWeightKg) ? netWeightKg : undefined,
    rawAis,
  };
}

export function buildGtinLookupCandidates(digits: string): string[] {
  const noZero = digits.replace(/^0+/, '');
  if (!noZero) return [];
  const candidates = new Set<string>([digits, noZero]);
  if (noZero.length <= 8) candidates.add(noZero.padStart(8, '0'));
  if (noZero.length <= 12) candidates.add(noZero.padStart(12, '0'));
  if (noZero.length <= 13) candidates.add(noZero.padStart(13, '0'));
  if (noZero.length <= 14) candidates.add(noZero.padStart(14, '0'));
  return Array.from(candidates);
}

/**
 * Full barcode parser, symbology detector, validator & external-searchability gate.
 */
export function parseAndValidateBarcode(rawInput: string, formatHint?: BarcodeSymbology): ParsedBarcodeInfo {
  const raw = typeof rawInput === 'string' ? rawInput : '';
  const trimmed = raw.trim();

  if (!trimmed) {
    return {
      raw,
      cleanCode: '',
      symbology: 'UNKNOWN',
      identifierType: 'INVALID',
      isValid: false,
      hasValidCheckDigit: false,
      isRestrictedCirculation: false,
      externalSearchable: false,
      canonicalGtin14: null,
      isbn13: null,
      isbn10: null,
      gs1CompanyPrefixHint: null,
      lookupCandidates: [],
      gs1Data: null,
      validationReason: 'Empty barcode input.',
    };
  }

  // 1. GS1 Digital Link URL check
  const digitalLink = parseGs1DigitalLink(trimmed);
  if (digitalLink?.gtin) {
    const gtin14 = digitalLink.gtin;
    const validCheck = isValidGtinCheckDigit(gtin14);
    const restricted = isRestrictedCirculationGtin(gtin14);
    const ean13 = gtin14.startsWith('0') ? gtin14.slice(1) : gtin14;
    return {
      raw,
      cleanCode: ean13,
      symbology: 'GS1_DIGITAL_LINK',
      identifierType: restricted ? 'VARIABLE_WEIGHT' : 'GS1_STRUCTURED',
      isValid: validCheck,
      hasValidCheckDigit: validCheck,
      isRestrictedCirculation: restricted,
      externalSearchable: validCheck && !restricted,
      canonicalGtin14: gtin14,
      isbn13: /^97[89]/.test(ean13) && validCheck ? ean13 : null,
      isbn10: /^978/.test(ean13) && validCheck ? isbn13ToIsbn10(ean13) : null,
      gs1CompanyPrefixHint: ean13.slice(0, 7),
      lookupCandidates: buildGtinLookupCandidates(gtin14),
      gs1Data: digitalLink,
      validationReason: validCheck ? undefined : 'GS1 Digital Link GTIN failed Mod-10 check digit.',
    };
  }

  // 2. GS1-128 / GS1 DataMatrix element string check
  const gs1Element = parseGs1ElementString(trimmed);
  if (gs1Element?.gtin) {
    const gtin14 = gs1Element.gtin;
    const validCheck = isValidGtinCheckDigit(gtin14);
    const restricted = isRestrictedCirculationGtin(gtin14);
    const ean13 = gtin14.startsWith('0') ? gtin14.slice(1) : gtin14;
    const symbology: BarcodeSymbology =
      formatHint === 'GS1_DATAMATRIX' || trimmed.startsWith(']d2') ? 'GS1_DATAMATRIX' : 'GS1_128';
    return {
      raw,
      cleanCode: ean13,
      symbology,
      identifierType: restricted ? 'VARIABLE_WEIGHT' : 'GS1_STRUCTURED',
      isValid: validCheck,
      hasValidCheckDigit: validCheck,
      isRestrictedCirculation: restricted,
      externalSearchable: validCheck && !restricted,
      canonicalGtin14: gtin14,
      isbn13: /^97[89]/.test(ean13) && validCheck ? ean13 : null,
      isbn10: /^978/.test(ean13) && validCheck ? isbn13ToIsbn10(ean13) : null,
      gs1CompanyPrefixHint: ean13.slice(0, 7),
      lookupCandidates: buildGtinLookupCandidates(gtin14),
      gs1Data: gs1Element,
      validationReason: validCheck ? undefined : 'GS1 structured barcode GTIN failed Mod-10 check digit.',
    };
  }

  // Strip internal spaces/hyphens for standard retail/ISBN/SKU normalization
  const cleanCompact = trimmed.replace(/[\s\-]+/g, '').toUpperCase();

  // 3. Reject non-GTIN URLs / JSON QR codes immediately from external lookups
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return {
      raw,
      cleanCode: trimmed,
      symbology: formatHint || 'QR_CODE',
      identifierType: 'URL_OR_TEXT',
      isValid: true,
      hasValidCheckDigit: false,
      isRestrictedCirculation: false,
      externalSearchable: false,
      canonicalGtin14: null,
      isbn13: null,
      isbn10: null,
      gs1CompanyPrefixHint: null,
      lookupCandidates: [trimmed],
      gs1Data: null,
      validationReason: 'Arbitrary QR/URL payload is not a global GTIN/ISBN identifier.',
    };
  }

  // 4. ISBN-10 check (10 chars ending in digit or 'X')
  if (/^\d{9}[\dX]$/.test(cleanCompact)) {
    const validIsbn10 = isValidIsbn10(cleanCompact);
    const converted13 = validIsbn10 ? isbn10ToIsbn13(cleanCompact) : null;
    const candidates = [cleanCompact];
    if (converted13) {
      candidates.push(...buildGtinLookupCandidates(converted13));
    }
    return {
      raw,
      cleanCode: cleanCompact,
      symbology: 'ISBN_10',
      identifierType: validIsbn10 ? 'ISBN' : 'INVALID',
      isValid: validIsbn10,
      hasValidCheckDigit: validIsbn10,
      isRestrictedCirculation: false,
      externalSearchable: validIsbn10,
      canonicalGtin14: converted13 ? converted13.padStart(14, '0') : null,
      isbn13: converted13,
      isbn10: cleanCompact,
      gs1CompanyPrefixHint: converted13 ? converted13.slice(0, 3) : null,
      lookupCandidates: Array.from(new Set(candidates)),
      gs1Data: null,
      validationReason: validIsbn10 ? undefined : 'Invalid ISBN-10 check digit.',
    };
  }

  // 5. Pure numeric GTIN / UPC-E / numeric Code-128 handling (leading zeros preserved!)
  if (/^\d+$/.test(cleanCompact)) {
    // Reject all-zero bogus scans
    if (/^0+$/.test(cleanCompact)) {
      return {
        raw,
        cleanCode: cleanCompact,
        symbology: 'UNKNOWN',
        identifierType: 'INVALID',
        isValid: false,
        hasValidCheckDigit: false,
        isRestrictedCirculation: false,
        externalSearchable: false,
        canonicalGtin14: null,
        isbn13: null,
        isbn10: null,
        gs1CompanyPrefixHint: null,
        lookupCandidates: [],
        gs1Data: null,
        validationReason: 'All-zero barcode is invalid.',
      };
    }

    // Standard 8-digit: distinguish EAN-8 vs compressed UPC-E (starts with 0 or 1 + valid UPC-E check)
    if (cleanCompact.length === 8) {
      const upcaExpanded = formatHint === 'UPC_E' || cleanCompact.startsWith('0') || cleanCompact.startsWith('1')
        ? expandUpceToUpca(cleanCompact)
        : null;
      const ean8Valid = isValidGtinCheckDigit(cleanCompact);

      if (formatHint === 'UPC_E' && upcaExpanded) {
        return {
          raw,
          cleanCode: cleanCompact,
          symbology: 'UPC_E',
          identifierType: 'GTIN',
          isValid: true,
          hasValidCheckDigit: true,
          isRestrictedCirculation: isRestrictedCirculationGtin(upcaExpanded),
          externalSearchable: !isRestrictedCirculationGtin(upcaExpanded),
          canonicalGtin14: upcaExpanded.padStart(14, '0'),
          isbn13: null,
          isbn10: null,
          gs1CompanyPrefixHint: upcaExpanded.slice(0, 6),
          lookupCandidates: Array.from(new Set([cleanCompact, ...buildGtinLookupCandidates(upcaExpanded)])),
          gs1Data: null,
        };
      }

      if (ean8Valid) {
        const restricted = isRestrictedCirculationGtin(cleanCompact);
        return {
          raw,
          cleanCode: cleanCompact,
          symbology: formatHint === 'GTIN_8' ? 'GTIN_8' : 'EAN_8',
          identifierType: restricted ? 'VARIABLE_WEIGHT' : 'GTIN',
          isValid: true,
          hasValidCheckDigit: true,
          isRestrictedCirculation: restricted,
          externalSearchable: !restricted,
          canonicalGtin14: cleanCompact.padStart(14, '0'),
          isbn13: null,
          isbn10: null,
          gs1CompanyPrefixHint: cleanCompact.slice(0, 3),
          lookupCandidates: buildGtinLookupCandidates(cleanCompact),
          gs1Data: null,
          validationReason: restricted ? 'GS1 restricted-circulation EAN-8 prefix (0 or 2).' : undefined,
        };
      }

      if (upcaExpanded) {
        const restricted = isRestrictedCirculationGtin(upcaExpanded);
        return {
          raw,
          cleanCode: cleanCompact,
          symbology: 'UPC_E',
          identifierType: restricted ? 'VARIABLE_WEIGHT' : 'GTIN',
          isValid: true,
          hasValidCheckDigit: true,
          isRestrictedCirculation: restricted,
          externalSearchable: !restricted,
          canonicalGtin14: upcaExpanded.padStart(14, '0'),
          isbn13: null,
          isbn10: null,
          gs1CompanyPrefixHint: upcaExpanded.slice(0, 6),
          lookupCandidates: Array.from(new Set([cleanCompact, ...buildGtinLookupCandidates(upcaExpanded)])),
          gs1Data: null,
        };
      }

      return {
        raw,
        cleanCode: cleanCompact,
        symbology: formatHint || 'EAN_8',
        identifierType: 'INVALID',
        isValid: false,
        hasValidCheckDigit: false,
        isRestrictedCirculation: isRestrictedCirculationGtin(cleanCompact),
        externalSearchable: false,
        canonicalGtin14: null,
        isbn13: null,
        isbn10: null,
        gs1CompanyPrefixHint: null,
        lookupCandidates: [cleanCompact],
        gs1Data: null,
        validationReason: 'Failed EAN-8 Mod-10 and UPC-E check digit validation.',
      };
    }

    // Standard GTIN-12 (UPC-A), GTIN-13 (EAN-13 / ISBN-13), GTIN-14 / ITF-14
    if (cleanCompact.length === 12 || cleanCompact.length === 13 || cleanCompact.length === 14) {
      const validCheck = isValidGtinCheckDigit(cleanCompact);
      const restricted = isRestrictedCirculationGtin(cleanCompact);
      const isIsbn13 = cleanCompact.length === 13 && (cleanCompact.startsWith('978') || cleanCompact.startsWith('979'));
      const symbology: BarcodeSymbology =
        cleanCompact.length === 12
          ? formatHint === 'GTIN_12'
            ? 'GTIN_12'
            : 'UPC_A'
          : cleanCompact.length === 13
          ? isIsbn13
            ? 'ISBN_13'
            : formatHint === 'GTIN_13'
            ? 'GTIN_13'
            : 'EAN_13'
          : formatHint === 'ITF_14'
          ? 'ITF_14'
          : 'GTIN_14';

      const canonicalGtin14 = validCheck ? cleanCompact.padStart(14, '0') : null;
      return {
        raw,
        cleanCode: cleanCompact,
        symbology,
        identifierType: !validCheck
          ? 'INVALID'
          : isIsbn13
          ? 'ISBN'
          : restricted
          ? 'VARIABLE_WEIGHT'
          : 'GTIN',
        isValid: validCheck,
        hasValidCheckDigit: validCheck,
        isRestrictedCirculation: restricted,
        externalSearchable: validCheck && !restricted,
        canonicalGtin14,
        isbn13: isIsbn13 && validCheck ? cleanCompact : null,
        isbn10: isIsbn13 && validCheck && cleanCompact.startsWith('978') ? isbn13ToIsbn10(cleanCompact) : null,
        gs1CompanyPrefixHint: cleanCompact.slice(0, Math.min(7, cleanCompact.length)),
        lookupCandidates: validCheck ? buildGtinLookupCandidates(cleanCompact) : [cleanCompact],
        gs1Data: null,
        validationReason: !validCheck
          ? `Invalid ${symbology} Mod-10 check digit.`
          : restricted
          ? 'GS1 variable-weight / restricted-circulation code is isolated to local store only.'
          : undefined,
      };
    }

    // Short internal numeric SKUs or variable-length numeric Code-128 -> NEVER send externally
    return {
      raw,
      cleanCode: cleanCompact,
      symbology: formatHint || (cleanCompact.length >= 4 ? 'CODE_128' : 'INTERNAL_SKU'),
      identifierType: /^(2|02|04)/.test(cleanCompact) ? 'VARIABLE_WEIGHT' : 'INTERNAL_CUSTOM',
      isValid: cleanCompact.length >= 4,
      hasValidCheckDigit: false,
      isRestrictedCirculation: /^(2|02|04)/.test(cleanCompact),
      externalSearchable: false,
      canonicalGtin14: null,
      isbn13: null,
      isbn10: null,
      gs1CompanyPrefixHint: null,
      lookupCandidates: [cleanCompact],
      gs1Data: null,
      validationReason: 'Non-GTIN numeric code treated as internal store SKU (not sent to external APIs).',
    };
  }

  // 6. Alphanumeric SKUs / Code 39 / Code 128 -> local/internal only, never send externally!
  if (/^[A-Z0-9\-_./]{3,64}$/.test(cleanCompact)) {
    return {
      raw,
      cleanCode: cleanCompact,
      symbology: formatHint || (cleanCompact.startsWith('INT') || cleanCompact.startsWith('SKU') ? 'INTERNAL_SKU' : 'CODE_128'),
      identifierType: 'INTERNAL_CUSTOM',
      isValid: true,
      hasValidCheckDigit: false,
      isRestrictedCirculation: false,
      externalSearchable: false,
      canonicalGtin14: null,
      isbn13: null,
      isbn10: null,
      gs1CompanyPrefixHint: null,
      lookupCandidates: [cleanCompact],
      gs1Data: null,
      validationReason: 'Custom/alphanumeric Code 128/39 SKU is restricted to internal lookup only.',
    };
  }

  return {
    raw,
    cleanCode: cleanCompact,
    symbology: formatHint || 'UNKNOWN',
    identifierType: 'INVALID',
    isValid: false,
    hasValidCheckDigit: false,
    isRestrictedCirculation: false,
    externalSearchable: false,
    canonicalGtin14: null,
    isbn13: null,
    isbn10: null,
    gs1CompanyPrefixHint: null,
    lookupCandidates: [],
    gs1Data: null,
    validationReason: 'Unsupported barcode characters or format.',
  };
}

/**
 * Normalizes a free-text business/category string into a canonical industry vertical
 * used to select relevant external providers and avoid noisy irrelevant queries.
 */
export function detectIndustryFromHints(
  parsed: ParsedBarcodeInfo,
  industryHint?: string,
  categoryHint?: string
): string {
  if (parsed.identifierType === 'ISBN' || parsed.isbn13 || parsed.isbn10) {
    return 'books';
  }
  const combined = `${industryHint || ''} ${categoryHint || ''}`.toLowerCase();
  if (/pharm|medic|drug|clinic|chemist|otc/.test(combined)) return 'pharma';
  if (/cosmet|beauty|skin|hair|personal|hygiene|makeup/.test(combined)) return 'cosmetics';
  if (/pet|dog|cat|animal|veterin/.test(combined)) return 'pet_food';
  if (/book|stationery|publish|edu|school|library/.test(combined)) return 'books';
  if (/grocer|dairy|milk|supermarket|food|beverage|drink|snack|restaurant|bakery/.test(combined)) return 'grocery';
  if (/auto|car|bike|spare|vehicle|motor|tyre|tire/.test(combined)) return 'auto_parts';
  if (/electr|appliance|mobile|laptop|computer|cable|bulb/.test(combined)) return 'electronics';
  if (/hardware|paint|cement|tool|plumb|construct/.test(combined)) return 'hardware';
  if (/cloth|garment|fashion|apparel|shoe|footwear/.test(combined)) return 'clothing';
  if (/agri|fertil|seed|pesticide|crop|farm/.test(combined)) return 'agriculture';
  if (/toy|kid|baby|child/.test(combined)) return 'toys';
  if (/sport|fitness|gym/.test(combined)) return 'sports';
  if (/indust|machin|chemical/.test(combined)) return 'industrial';
  if (/household|clean|detergent/.test(combined)) return 'household';
  return 'general_retail';
}
