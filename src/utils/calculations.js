/**
 * Jewellery calculation engine (pure functions, no UI).
 *
 * Per item:
 *   Net Weight      = Gross Weight - Stone Weight      (or a manually entered net weight)
 *   Metal Value     = Net Weight x Rate per gram
 *   Making Charges  = % of metal value | amount per gram of net weight | fixed amount
 *   Additional      = fixed amount | amount per gram of net weight | amount per piece
 *   Item Total      = Metal Value + Making + Additional
 *
 * All values are integers: weights in milligrams, money in paise, percentages at SCALE.PERCENT.
 * Rounding to paise happens once per component (metal, making, additional).
 */

import { mulDivRound, toScaled, parseScaled, formatScaled, SCALE, PERCENT_DIVISOR } from './decimal.js';
import { formatINR, formatWeight, formatPercent } from './currency.js';
import { calculateGST } from './gstCalculations.js';

export const MAKING_TYPES = Object.freeze({
  PERCENT: 'percent',
  PER_GRAM: 'perGram',
  FIXED: 'fixed',
});

export const MAKING_TYPE_LABELS = {
  percent: '% of metal value',
  perGram: '₹ per gram',
  fixed: '₹ fixed total',
};

export const ADDITIONAL_TYPES = Object.freeze({
  FIXED: 'fixed',
  PER_GRAM: 'perGram',
  PER_PIECE: 'perPiece',
});

export const ADDITIONAL_TYPE_LABELS = {
  fixed: '₹ fixed total',
  perGram: '₹ per gram',
  perPiece: '₹ per piece',
};

const MG_PER_GRAM = 1000;

/** Pieces: positive integer, or NaN. */
export function parsePieces(value) {
  const s = String(value ?? '').trim();
  if (!/^\d+$/.test(s)) return NaN;
  return parseInt(s, 10);
}

/** Net weight that the engine will use for an item (in mg). */
export function resolveNetWeight(item) {
  const grossMg = toScaled(item.grossWt, SCALE.WEIGHT);
  const stoneMg = toScaled(item.stoneWt, SCALE.WEIGHT);
  if (item.netManual) return toScaled(item.netWt, SCALE.WEIGHT);
  return grossMg - stoneMg;
}

export function calculateMaking(type, value, { metalPaise, netMg }) {
  switch (type) {
    case MAKING_TYPES.PERCENT:
      return mulDivRound(metalPaise, toScaled(value, SCALE.PERCENT), PERCENT_DIVISOR);
    case MAKING_TYPES.PER_GRAM:
      return mulDivRound(netMg, toScaled(value, SCALE.MONEY), MG_PER_GRAM);
    case MAKING_TYPES.FIXED:
      return toScaled(value, SCALE.MONEY);
    default:
      return 0;
  }
}

export function calculateAdditional(type, value, { netMg, pieces }) {
  switch (type) {
    case ADDITIONAL_TYPES.PER_GRAM:
      return mulDivRound(netMg, toScaled(value, SCALE.MONEY), MG_PER_GRAM);
    case ADDITIONAL_TYPES.PER_PIECE:
      return toScaled(value, SCALE.MONEY) * (Number.isFinite(pieces) ? pieces : 0);
    case ADDITIONAL_TYPES.FIXED:
    default:
      return toScaled(value, SCALE.MONEY);
  }
}

export const DISCOUNT_MODES = Object.freeze({
  RUPEES: 'rupees', // ₹ amount, converted to a % of metal value and taken off the making % (used by the form)
  POINTS: 'points', // 12% making - 2% discount = 10%  (kept for invoices saved with it)
  PERCENT_OF: 'percentOf', // 10% off a 12% making charge = 10.80%  (kept for invoices saved with it)
});

export const emptyDiscount = () => ({ mode: DISCOUNT_MODES.RUPEES, value: '' });

/**
 * ₹ discount -> making-% reduction.
 * The rupee amount is divided by the metal value of all items charged with % making,
 * giving one percentage (4 decimals) that is subtracted from each of those items' making %.
 *   e.g. ₹3,000 on ₹1,50,876 gold value = 1.9884%  ->  12% making prints as 10.0116%
 */
/** Accept "3000", "3,000", "₹3000", "Rs. 3000", "3000 rs", "INR 3000" — returns the plain number text. */
export function cleanRupeeInput(value) {
  return String(value ?? '')
    .replace(/₹|\b(?:rs|inr|rupees?)\b\.?/gi, '')
    .replace(/[\s,]/g, '')
    .replace(/^\.(?=\d)/, '0.');
}

/** Explains what's wrong with a ₹ discount entry, or '' when it is fine/empty. */
export function rupeeInputError(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  if (raw.includes('%')) return 'Enter the discount in rupees, not %. Example: 3000';
  const v = parseScaled(cleanRupeeInput(raw), SCALE.MONEY);
  if (!Number.isFinite(v)) return 'Type only the rupee amount in digits. Example: 3000 or 3000.50';
  if (v < 0) return 'Discount cannot be negative.';
  return '';
}

export function rupeeDiscountToPercent(items, discountValue) {
  const rupeesPaise = parseScaled(cleanRupeeInput(discountValue), SCALE.MONEY);
  if (!Number.isFinite(rupeesPaise) || rupeesPaise <= 0) return { percentScaled: 0, rupeesPaise: 0, basePaise: 0 };
  const basePaise = (items || []).reduce((acc, it) => {
    if (it.makingType !== MAKING_TYPES.PERCENT) return acc;
    const netMg = Math.max(resolveNetWeight(it), 0);
    return acc + mulDivRound(netMg, Math.max(toScaled(it.rate, SCALE.MONEY), 0), MG_PER_GRAM);
  }, 0);
  if (!basePaise) return { percentScaled: 0, rupeesPaise, basePaise, error: 'A ₹ making discount needs at least one item with % making and a metal value.' };
  return { percentScaled: mulDivRound(rupeesPaise, PERCENT_DIVISOR, basePaise), rupeesPaise, basePaise };
}

/** Making value (scaled: % at SCALE.PERCENT, money in paise) -> making charge in paise. */
function makingFromScaled(type, scaled, { metalPaise, netMg }) {
  if (type === MAKING_TYPES.PERCENT) return mulDivRound(metalPaise, scaled, PERCENT_DIVISOR);
  if (type === MAKING_TYPES.PER_GRAM) return mulDivRound(netMg, scaled, MG_PER_GRAM);
  return scaled;
}

/**
 * Apply an invoice-level discount to one item's making value.
 *  - points:    making % is reduced by the discount % (only for % making)
 *  - percentOf: making value (any type) is reduced by that percentage of itself
 * Returns the discounted making value at the same scale, or an error.
 */
export function discountedMaking(type, originalScaled, discount) {
  const d = parseScaled(discount?.value, SCALE.PERCENT);
  if (!Number.isFinite(d) || d <= 0) return { scaled: originalScaled, applied: false };
  if (discount.mode === DISCOUNT_MODES.PERCENT_OF) {
    return { scaled: originalScaled - mulDivRound(originalScaled, d, PERCENT_DIVISOR), applied: true };
  }
  if (type !== MAKING_TYPES.PERCENT) return { scaled: originalScaled, applied: false, skipped: true };
  if (d > originalScaled) {
    return {
      scaled: 0,
      applied: true,
      error: `Discount ${formatPercent(d)}% is more than the making charge ${formatPercent(originalScaled)}%`,
    };
  }
  return { scaled: originalScaled - d, applied: true };
}

/**
 * ₹ discount typed on one item.
 *  - % making:  ₹ ÷ metal value = % (4 decimals), taken off the making %   (12% − 1.9884% = 10.0116%)
 *  - ₹/g:       ₹ ÷ net weight  = ₹ per gram, taken off the ₹/g rate        (₹450/g − ₹50/g = ₹400/g)
 *  - fixed:     ₹ taken off the fixed making amount
 */
export function itemRupeeDiscount(type, originalScaled, rupeesPaise, { metalPaise, netMg }) {
  if (!rupeesPaise) return { scaled: originalScaled, applied: false };
  const tooBig = (what) => ({
    scaled: 0,
    applied: true,
    error: `Discount ₹${formatINR(rupeesPaise)} is more than the making charge (${what})`,
  });
  if (type === MAKING_TYPES.PERCENT) {
    if (!metalPaise) return { scaled: originalScaled, applied: false, error: 'Enter weight and rate before the discount' };
    const pct = mulDivRound(rupeesPaise, PERCENT_DIVISOR, metalPaise);
    if (pct > originalScaled) return tooBig(`${formatPercent(originalScaled)}%`);
    return { scaled: originalScaled - pct, applied: true, pctScaled: pct, note: `₹${formatINR(rupeesPaise)} = ${formatPercent(pct)}%` };
  }
  if (type === MAKING_TYPES.PER_GRAM) {
    if (!netMg) return { scaled: originalScaled, applied: false, error: 'Enter the weight before the discount' };
    const perGram = mulDivRound(rupeesPaise, MG_PER_GRAM, netMg);
    if (perGram > originalScaled) return tooBig(`₹${formatINR(originalScaled)}/g`);
    return { scaled: originalScaled - perGram, applied: true, note: `₹${formatINR(rupeesPaise)} = ₹${formatINR(perGram)}/g` };
  }
  if (rupeesPaise > originalScaled) return tooBig(`₹${formatINR(originalScaled)}`);
  return { scaled: originalScaled - rupeesPaise, applied: true, note: `₹${formatINR(rupeesPaise)}` };
}

/**
 * Calculate one jewellery line.
 * Returns integers plus a human-readable breakdown and per-field errors.
 */
export function calculateItem(item, discount) {
  const errors = {};
  const pieces = parsePieces(item.pcs);
  const grossMg = toScaled(item.grossWt, SCALE.WEIGHT);
  const stoneMg = toScaled(item.stoneWt, SCALE.WEIGHT);
  const netMg = resolveNetWeight(item);
  const ratePaise = toScaled(item.rate, SCALE.MONEY);

  // ---- validation -------------------------------------------------------
  if (!Number.isFinite(pieces) || pieces <= 0) errors.pcs = 'PC must be a positive whole number';
  if (!Number.isFinite(parseScaled(item.grossWt, SCALE.WEIGHT)) || grossMg <= 0)
    errors.grossWt = 'Enter gross weight';
  if (String(item.stoneWt ?? '').trim() !== '' && !Number.isFinite(parseScaled(item.stoneWt, SCALE.WEIGHT)))
    errors.stoneWt = 'Invalid stone weight';
  else if (stoneMg < 0) errors.stoneWt = 'Stone weight cannot be negative';
  if (item.netManual && !Number.isFinite(parseScaled(item.netWt, SCALE.WEIGHT))) errors.netWt = 'Enter net weight';
  else if (netMg < 0) errors.netWt = 'Net weight cannot be negative';
  else if (netMg > grossMg) errors.netWt = 'Net weight cannot exceed gross weight';
  else if (item.netManual && netMg + stoneMg > grossMg)
    errors.netWt = 'Net + stone weight exceeds gross weight';
  if (!Number.isFinite(parseScaled(item.rate, SCALE.MONEY)) || ratePaise <= 0) errors.rate = 'Rate must be greater than zero';
  const makingRaw = parseScaled(item.makingValue, item.makingType === MAKING_TYPES.PERCENT ? SCALE.PERCENT : SCALE.MONEY);
  if (String(item.makingValue ?? '').trim() !== '' && !Number.isFinite(makingRaw)) errors.makingValue = 'Invalid making charge';
  else if (makingRaw < 0) errors.makingValue = 'Making charges cannot be negative';
  const addRaw = parseScaled(item.additionalValue, SCALE.MONEY);
  if (String(item.additionalValue ?? '').trim() !== '' && !Number.isFinite(addRaw))
    errors.additionalValue = 'Invalid additional charge';
  else if (addRaw < 0) errors.additionalValue = 'Additional charges cannot be negative';
  if (!String(item.description ?? '').trim()) errors.description = 'Enter a description';

  // ---- calculation ------------------------------------------------------
  const safeNet = Math.max(netMg, 0);
  const metalPaise = mulDivRound(safeNet, Math.max(ratePaise, 0), MG_PER_GRAM);
  const makingScale = item.makingType === MAKING_TYPES.PERCENT ? SCALE.PERCENT : SCALE.MONEY;
  const makingOriginalScaled = Math.max(toScaled(item.makingValue, makingScale), 0);
  // Discount: ₹ typed on the item (preferred), else an invoice-level discount saved on older invoices.
  const itemDiscountEntered = String(item.discountRupees ?? '').trim() !== '';
  let disc;
  let itemDiscountRupeesPaise = 0;
  if (itemDiscountEntered) {
    const inputError = rupeeInputError(item.discountRupees);
    itemDiscountRupeesPaise = inputError ? 0 : Math.max(toScaled(cleanRupeeInput(item.discountRupees), SCALE.MONEY), 0);
    if (inputError) errors.discountRupees = inputError;
    disc = itemRupeeDiscount(item.makingType, makingOriginalScaled, itemDiscountRupeesPaise, { metalPaise, netMg: safeNet });
    if (disc.error) errors.discountRupees = disc.error;
  } else {
    disc = discountedMaking(item.makingType, makingOriginalScaled, discount);
    if (disc.error) errors.makingValue = disc.error;
    if (disc.applied && discount) {
      const v = formatPercent(toScaled(discount.value, SCALE.PERCENT));
      disc.note = discount.mode === DISCOUNT_MODES.PERCENT_OF ? `${v}% of it` : `${v}%`;
    }
  }
  const makingScaled = Math.max(disc.scaled, 0);
  const makingCtx = { metalPaise, netMg: safeNet };
  const makingOriginalPaise = Math.max(makingFromScaled(item.makingType, makingOriginalScaled, makingCtx), 0);
  const makingPaise = Math.max(makingFromScaled(item.makingType, makingScaled, makingCtx), 0);
  const makingDiscountPaise = makingOriginalPaise - makingPaise;
  const additionalPaise = Math.max(
    calculateAdditional(item.additionalType, item.additionalValue, { netMg: safeNet, pieces }),
    0,
  );
  const totalPaise = metalPaise + makingPaise + additionalPaise;

  // ---- breakdown --------------------------------------------------------
  const breakdown = [];
  breakdown.push(
    item.netManual
      ? `Net weight (entered manually) = ${formatWeight(safeNet)} g`
      : `Net weight = ${formatWeight(grossMg)} g gross − ${formatWeight(stoneMg)} g stone = ${formatWeight(safeNet)} g`,
  );
  breakdown.push(`Metal value = ${formatWeight(safeNet)} g × ₹${formatINR(ratePaise)}/g = ₹${formatINR(metalPaise)}`);
  const showMaking = (scaled) =>
    item.makingType === MAKING_TYPES.PERCENT ? `${formatPercent(scaled)}%` : `₹${formatINR(scaled)}${item.makingType === MAKING_TYPES.PER_GRAM ? '/g' : ''}`;
  const discountNote = disc.applied ? ` (${showMaking(makingOriginalScaled)} − ${disc.note} discount)` : '';
  if (item.makingType === MAKING_TYPES.PERCENT) {
    breakdown.push(`Making = ${showMaking(makingScaled)}${discountNote} of ₹${formatINR(metalPaise)} = ₹${formatINR(makingPaise)}`);
  } else if (item.makingType === MAKING_TYPES.PER_GRAM) {
    breakdown.push(`Making = ${formatWeight(safeNet)} g × ${showMaking(makingScaled)}${discountNote} = ₹${formatINR(makingPaise)}`);
  } else {
    breakdown.push(`Making (fixed) = ${showMaking(makingScaled)}${discountNote}`);
  }
  if (makingDiscountPaise) breakdown.push(`Making discount = ₹${formatINR(makingDiscountPaise)} (saved by the customer)`);
  if (additionalPaise) {
    const v = formatINR(toScaled(item.additionalValue, SCALE.MONEY));
    const how =
      item.additionalType === ADDITIONAL_TYPES.PER_GRAM
        ? `${formatWeight(safeNet)} g × ₹${v}/g`
        : item.additionalType === ADDITIONAL_TYPES.PER_PIECE
          ? `${pieces} pc × ₹${v}`
          : 'fixed';
    breakdown.push(`Additional charges (${how}) = ₹${formatINR(additionalPaise)}`);
  }
  breakdown.push(
    `Item total = ₹${formatINR(metalPaise)} + ₹${formatINR(makingPaise)} + ₹${formatINR(additionalPaise)} = ₹${formatINR(totalPaise)}`,
  );

  return {
    id: item.id,
    pieces: Number.isFinite(pieces) ? pieces : 0,
    grossMg,
    stoneMg,
    netMg: safeNet,
    ratePaise,
    metalPaise,
    makingType: item.makingType,
    makingOriginalScaled,
    makingScaled, // making value after discount — this is what prints on the bill
    makingOriginalPaise,
    makingPaise,
    makingDiscountPaise,
    discountSkipped: !!disc.skipped,
    discountRupeesPaise: itemDiscountRupeesPaise, // ₹ typed on this item
    discountPctScaled: disc.pctScaled || 0, // ₹ converted to % off making (% making only)
    additionalPaise,
    totalPaise,
    errors,
    valid: Object.keys(errors).length === 0,
    breakdown,
  };
}

export const OLD_METALS = Object.freeze([
  { key: 'gold', label: 'Old Gold' },
  { key: 'silver', label: 'Old Silver' },
]);

const emptyOldMetalEntry = () => ({
  direction: 'less',
  description: '',
  grossWt: '',
  lessWt: '',
  touch: '',
  rate: '',
  amount: '',
});

export const emptyOldMetal = () => ({ gold: emptyOldMetalEntry(), silver: emptyOldMetalEntry() });

const FINENESS_FULL = 100 * 10 ** SCALE.FINENESS; // 100.00 % -> 10000

/**
 * Old gold / old silver taken from (or added for) the customer.
 *
 *   Net Wt   = Gross Wt - Less Wt (dust, stones, wax ...)
 *   Fine Wt  = Net Wt x Touch % / 100          (only when Touch % is entered)
 *   Amount   = Fine Wt x Rate  (Touch entered: rate per gram of fine metal)
 *            = Net Wt  x Rate  (no Touch: rate per gram of net weight)
 *            = amount typed in (when weight or rate is missing)
 *
 * direction 'less' cuts the amount off the bill, 'add' adds it on.
 * Older invoices stored a single `weight`; it is read as the gross weight.
 */
export function calculateOldMetal(oldMetal) {
  const errors = [];
  const filled = (v) => String(v ?? '').trim() !== '';
  const lines = OLD_METALS.map(({ key, label }) => {
    const e = oldMetal?.[key] || {};
    const grossRaw = filled(e.grossWt) ? e.grossWt : e.weight;
    const hasGross = filled(grossRaw);
    const hasRate = filled(e.rate);
    const hasTouch = filled(e.touch);

    if (hasGross && !(parseScaled(grossRaw, SCALE.WEIGHT) >= 0)) errors.push(`${label}: gross weight is invalid.`);
    if (filled(e.lessWt) && !(parseScaled(e.lessWt, SCALE.WEIGHT) >= 0)) errors.push(`${label}: less weight is invalid.`);
    if (hasRate && !(parseScaled(e.rate, SCALE.MONEY) >= 0)) errors.push(`${label}: rate is invalid.`);
    const touch = parseScaled(e.touch, SCALE.FINENESS);
    if (hasTouch && !(touch > 0 && touch <= FINENESS_FULL)) errors.push(`${label}: touch % must be between 0 and 100.`);

    const grossMg = Math.max(toScaled(grossRaw, SCALE.WEIGHT), 0);
    const lessMg = Math.max(toScaled(e.lessWt, SCALE.WEIGHT), 0);
    if (lessMg > grossMg) errors.push(`${label}: less weight cannot be more than gross weight.`);
    const netMg = Math.max(grossMg - lessMg, 0);
    const touchScaled = hasTouch && touch > 0 && touch <= FINENESS_FULL ? touch : 0;
    const fineMg = touchScaled ? mulDivRound(netMg, touchScaled, FINENESS_FULL) : netMg;
    const ratePaise = Math.max(toScaled(e.rate, SCALE.MONEY), 0);

    const computed = hasGross && hasRate;
    if (!computed && filled(e.amount) && !(parseScaled(e.amount, SCALE.MONEY) >= 0)) errors.push(`${label}: amount is invalid.`);
    const amountPaise = Math.max(computed ? mulDivRound(fineMg, ratePaise, MG_PER_GRAM) : toScaled(e.amount, SCALE.MONEY), 0);
    const direction = e.direction === 'add' ? 'add' : 'less';
    return {
      key,
      label,
      description: String(e.description || '').trim(),
      direction,
      grossMg,
      lessMg,
      netMg,
      touchScaled,
      fineMg,
      weightMg: fineMg, // weight the amount is based on
      ratePaise,
      computed,
      amountPaise,
      signedPaise: direction === 'add' ? amountPaise : -amountPaise,
    };
  });
  return {
    lines,
    active: lines.filter((l) => l.amountPaise > 0),
    netPaise: lines.reduce((a, l) => a + l.signedPaise, 0),
    errors,
  };
}

/**
 * Calculate a whole invoice.
 * @param items      invoice items (string fields as entered)
 * @param taxConfig  { cgstRate, sgstRate, igstRate, roundOff, includeMakingInTaxable, includeAdditionalInTaxable }
 * @param taxMode    'intra' | 'inter'
 * @param oldMetal   optional old gold / old silver adjustment (applied after GST)
 * @param discount   optional making-charge discount { mode, value } (applied before GST)
 */
export function calculateInvoice(items, taxConfig, taxMode, oldMetal, discount) {
  const discountErrors = [];
  const entered = String(discount?.value ?? '').trim() !== '';
  let itemDiscount = discount;
  let discountRupeesPaise = 0;
  let discountBasePaise = 0;
  let discountValue = 0;
  if (discount?.mode === DISCOUNT_MODES.RUPEES || !discount?.mode) {
    // ₹ entered -> one % taken off every %-making item's making rate
    const inputError = rupeeInputError(discount?.value);
    if (inputError) discountErrors.push(`Making discount: ${inputError}`);
    const conv = rupeeDiscountToPercent(items, discount?.value);
    if (conv.error) discountErrors.push(conv.error);
    discountRupeesPaise = conv.rupeesPaise;
    discountBasePaise = conv.basePaise;
    discountValue = conv.percentScaled;
    itemDiscount = { mode: DISCOUNT_MODES.POINTS, value: conv.percentScaled ? formatScaled(conv.percentScaled, SCALE.PERCENT) : '' };
  } else {
    discountValue = parseScaled(discount?.value, SCALE.PERCENT);
    if (entered && !(discountValue >= 0 && discountValue <= 100 * 10 ** SCALE.PERCENT))
      discountErrors.push('Making discount must be a percentage between 0 and 100.');
  }
  const lines = (items || []).map((it) => calculateItem(it, itemDiscount));
  const sum = (key) => lines.reduce((acc, l) => acc + l[key], 0);
  const sumMetal = (metal, key) =>
    lines.reduce((acc, l, i) => (items[i].metal === metal ? acc + l[key] : acc), 0);

  const metalPaise = sum('metalPaise');
  const makingPaise = sum('makingPaise');
  const makingDiscountPaise = sum('makingDiscountPaise');
  const additionalPaise = sum('additionalPaise');
  const itemsTotalPaise = metalPaise + makingPaise + additionalPaise;

  const includeMaking = taxConfig?.includeMakingInTaxable !== false;
  const includeAdditional = taxConfig?.includeAdditionalInTaxable !== false;
  const taxablePaise =
    metalPaise + (includeMaking ? makingPaise : 0) + (includeAdditional ? additionalPaise : 0);

  const old = calculateOldMetal(oldMetal);

  const tax = calculateGST({
    adjustmentPaise: old.netPaise,
    totalPaise: itemsTotalPaise,
    taxablePaise,
    mode: taxMode,
    cgstRate: taxConfig?.cgstRate,
    sgstRate: taxConfig?.sgstRate,
    igstRate: taxConfig?.igstRate,
    roundOff: taxConfig?.roundOff,
  });

  return {
    lines,
    pieces: sum('pieces'),
    grossMg: sum('grossMg'),
    stoneMg: sum('stoneMg'),
    netMg: sum('netMg'),
    goldNetMg: sumMetal('Gold', 'netMg'),
    silverNetMg: sumMetal('Silver', 'netMg'),
    goldValuePaise: sumMetal('Gold', 'totalPaise'),
    silverValuePaise: sumMetal('Silver', 'totalPaise'),
    metalPaise,
    makingPaise,
    makingDiscountPaise,
    discountMode: discount?.mode || DISCOUNT_MODES.RUPEES,
    discountScaled: Number.isFinite(discountValue) && discountValue > 0 ? discountValue : 0, // % taken off making
    discountRupeesPaise: discountRupeesPaise + lines.reduce((a, l) => a + (l.discountRupeesPaise || 0), 0), // ₹ entered
    discountBasePaise, // metal value of %-making items the ₹ is divided by
    discountErrors,
    additionalPaise,
    itemsTotalPaise,
    taxablePaise,
    ...tax,
    oldMetal: old.lines,
    oldMetalErrors: old.errors,
    valid: lines.length > 0 && lines.every((l) => l.valid) && tax.valid && old.errors.length === 0 && discountErrors.length === 0 && tax.grossPaise >= 0,
  };
}
