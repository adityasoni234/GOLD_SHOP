import { test } from 'node:test';
import assert from 'node:assert/strict';

import { parseScaled, formatScaled, mulDivRound } from '../src/utils/decimal.js';
import { calculateItem, calculateInvoice } from '../src/utils/calculations.js';
import { calculateGST, determineTaxMode, computeRoundOff } from '../src/utils/gstCalculations.js';
import { amountToIndianWords, integerToIndianWords } from '../src/utils/numberToWords.js';
import { formatINR } from '../src/utils/currency.js';
import { computeNextInvoiceNumber } from '../src/utils/invoiceNumber.js';
import { isValidGSTIN } from '../src/utils/validators.js';

const TAX = { cgstRate: '1.5', sgstRate: '1.5', igstRate: '3', roundOff: 'nearest' };

const item = (over = {}) => ({
  id: 'x',
  description: 'Necklace Set 22K',
  metal: 'Gold',
  pcs: '1',
  grossWt: '10',
  stoneWt: '0',
  netWt: '',
  netManual: false,
  rate: '10000',
  makingType: 'percent',
  makingValue: '0',
  additionalType: 'fixed',
  additionalValue: '0',
  ...over,
});

test('decimal parsing is exact and rounds half-up', () => {
  assert.equal(parseScaled('11.58', 3), 11580);
  assert.equal(parseScaled('0.1', 2), 10);
  assert.equal(parseScaled('1,64,834.95', 2), 16483495);
  assert.equal(parseScaled('2.0005', 3), 2001);
  assert.equal(parseScaled('2.0004', 3), 2000);
  assert.ok(Number.isNaN(parseScaled('abc', 2)));
  assert.ok(Number.isNaN(parseScaled('', 2)));
  assert.equal(formatScaled(11580, 3), '11.580');
  assert.equal(formatScaled(5, 2), '0.05');
  assert.equal(mulDivRound(5, 1, 10), 1); // 0.5 -> 1
  assert.equal(mulDivRound(4, 1, 10), 0);
});

test('floating point traps do not leak in (0.1 + 0.2 style)', () => {
  // 0.3 g at ₹0.10/g would be 0.03 exactly
  const r = calculateItem(item({ grossWt: '0.3', rate: '0.10' }));
  assert.equal(r.metalPaise, 3);
});

test('net weight = gross - stone, metal value', () => {
  const r = calculateItem(item({ grossWt: '12.500', stoneWt: '0.920', rate: '12700' }));
  assert.equal(r.netMg, 11580);
  assert.equal(r.metalPaise, 14706600); // 11.580 x 12700 = 147,066.00
  assert.equal(r.valid, true);
});

test('percentage making charge (9.25% on 11.880 g @ 12,700)', () => {
  const r = calculateItem(item({ grossWt: '11.880', rate: '12700', makingType: 'percent', makingValue: '9.25' }));
  assert.equal(r.metalPaise, 15087600); // 150,876.00
  assert.equal(r.makingPaise, 1395603); // 13,956.03 (13,956.03 exactly)
  assert.equal(r.totalPaise, 16483203); // 1,64,832.03
});

test('fixed per-gram making charge', () => {
  const r = calculateItem(item({ grossWt: '8.250', rate: '7000', makingType: 'perGram', makingValue: '450' }));
  assert.equal(r.metalPaise, 5775000); // 57,750.00
  assert.equal(r.makingPaise, 371250); // 8.25 x 450 = 3,712.50
  assert.equal(r.totalPaise, 6146250);
});

test('fixed total making charge and additional charges', () => {
  const fixed = calculateItem(
    item({ grossWt: '5', rate: '6000', makingType: 'fixed', makingValue: '1500', additionalType: 'fixed', additionalValue: '250.50' }),
  );
  assert.equal(fixed.totalPaise, 3000000 + 150000 + 25050);

  const perPiece = calculateItem(item({ pcs: '3', additionalType: 'perPiece', additionalValue: '100' }));
  assert.equal(perPiece.additionalPaise, 30000);

  const perGram = calculateItem(item({ grossWt: '2.5', additionalType: 'perGram', additionalValue: '40' }));
  assert.equal(perGram.additionalPaise, 10000);
});

test('silver item with different purity', () => {
  const r = calculateItem(item({ metal: 'Silver', grossWt: '250.000', stoneWt: '0', rate: '95.50', makingType: 'perGram', makingValue: '12' }));
  assert.equal(r.metalPaise, 2387500); // 23,875.00
  assert.equal(r.makingPaise, 300000); // 3,000.00
});

test('validation: net > gross, negatives, zero rate, bad pieces', () => {
  const a = calculateItem(item({ netManual: true, netWt: '11', grossWt: '10' }));
  assert.ok(a.errors.netWt);
  const b = calculateItem(item({ stoneWt: '-1' }));
  assert.ok(b.errors.stoneWt);
  const c = calculateItem(item({ rate: '0' }));
  assert.ok(c.errors.rate);
  const d = calculateItem(item({ pcs: '1.5' }));
  assert.ok(d.errors.pcs);
  const e = calculateItem(item({ makingValue: '-2' }));
  assert.ok(e.errors.makingValue);
  const f = calculateItem(item({ stoneWt: '12', grossWt: '10' }));
  assert.ok(f.errors.netWt);
});

test('reference invoice: CGST/SGST 1.5%, round-off and gross amount', () => {
  const t = calculateGST({ totalPaise: 16483495, taxablePaise: 16483495, mode: 'intra', ...TAX });
  assert.equal(t.cgstPaise, 247252); // 2,472.52
  assert.equal(t.sgstPaise, 247252);
  assert.equal(t.igstPaise, 0);
  assert.equal(t.roundOffPaise, 1); // 0.01
  assert.equal(t.grossPaise, 16978000); // 1,69,780.00
  assert.equal(formatINR(t.grossPaise), '1,69,780.00');
  assert.equal(amountToIndianWords(t.grossPaise), 'INR One Lakh Sixty Nine Thousand Seven Hundred Eighty Only');
});

test('IGST for inter-state supply, never together with CGST/SGST', () => {
  assert.equal(determineTaxMode('08', '24'), 'inter');
  assert.equal(determineTaxMode('08', '08'), 'intra');
  assert.equal(determineTaxMode('08', '24', 'intra'), 'intra');
  const t = calculateGST({ totalPaise: 10000000, taxablePaise: 10000000, mode: 'inter', ...TAX });
  assert.equal(t.igstPaise, 300000);
  assert.equal(t.cgstPaise + t.sgstPaise, 0);
  assert.equal(t.grossPaise, 10300000);
});

test('round-off modes', () => {
  assert.equal(computeRoundOff(10049, 'nearest'), -49);
  assert.equal(computeRoundOff(10050, 'nearest'), 50);
  assert.equal(computeRoundOff(10001, 'up'), 99);
  assert.equal(computeRoundOff(10099, 'down'), -99);
  assert.equal(computeRoundOff(10099, 'none'), 0);
  assert.equal(computeRoundOff(10000, 'up'), 0);
});

test('full invoice with multiple items and purities reconciles', () => {
  const items = [
    item({ id: 'a', metal: 'Gold', grossWt: '11.880', rate: '12700', makingType: 'percent', makingValue: '9.25' }),
    item({ id: 'b', metal: 'Gold', grossWt: '4.200', stoneWt: '0.200', rate: '10400', makingType: 'perGram', makingValue: '600' }),
    item({ id: 'c', metal: 'Silver', grossWt: '100', rate: '95', makingType: 'fixed', makingValue: '500', additionalType: 'fixed', additionalValue: '50' }),
  ];
  const inv = calculateInvoice(items, TAX, 'intra');
  // a: 1,64,832.03 ; b: 4.000 x 10400 = 41,600 + 2,400 = 44,000 ; c: 9,500 + 500 + 50 = 10,050
  assert.equal(inv.itemsTotalPaise, 16483203 + 4400000 + 1005000);
  assert.equal(inv.goldNetMg, 15880);
  assert.equal(inv.silverNetMg, 100000);
  assert.equal(inv.cgstPaise, mulDivRound(inv.taxablePaise, 15000, 1000000));
  assert.equal(inv.itemsTotalPaise + inv.totalTaxPaise + inv.roundOffPaise, inv.grossPaise);
  assert.equal(inv.grossPaise % 100, 0);
  assert.equal(inv.valid, true);
});

test('making charges can be excluded from the GST taxable value when configured', () => {
  const items = [item({ grossWt: '10', rate: '10000', makingType: 'fixed', makingValue: '1000' })];
  const inv = calculateInvoice(items, { ...TAX, includeMakingInTaxable: false }, 'intra');
  assert.equal(inv.itemsTotalPaise, 10100000);
  assert.equal(inv.taxablePaise, 10000000);
  assert.equal(inv.cgstPaise, 150000);
});

test('Indian number words: thousands, lakhs, crores, paise', () => {
  assert.equal(integerToIndianWords(0), 'Zero');
  assert.equal(integerToIndianWords(1005), 'One Thousand Five');
  assert.equal(integerToIndianWords(250000), 'Two Lakh Fifty Thousand');
  assert.equal(integerToIndianWords(123456789), 'Twelve Crore Thirty Four Lakh Fifty Six Thousand Seven Hundred Eighty Nine');
  assert.equal(amountToIndianWords(1234550), 'INR Twelve Thousand Three Hundred Forty Five and Fifty Paise Only');
  assert.equal(amountToIndianWords(75), 'INR Seventy Five Paise Only');
});

test('Indian currency formatting', () => {
  assert.equal(formatINR(16483495), '1,64,834.95');
  assert.equal(formatINR(1234567890), '1,23,45,678.90');
  assert.equal(formatINR(99), '0.99');
  assert.equal(formatINR(-150), '-1.50');
});

test('invoice numbers are sequential and never duplicated', () => {
  assert.equal(computeNextInvoiceNumber({ lastAllocated: 157, startNumber: 1, existingNumbers: [157] }), 158);
  assert.equal(computeNextInvoiceNumber({ lastAllocated: 0, startNumber: 158, existingNumbers: [] }), 158);
  assert.equal(computeNextInvoiceNumber({ lastAllocated: 158, startNumber: 100, existingNumbers: [159, 160] }), 161);
});

test('GSTIN format check (reference GSTIN is well-formed)', () => {
  assert.equal(isValidGSTIN('08ADSPS9102J1ZX'), true);
  assert.equal(isValidGSTIN('08ADSPS9102J1X'), false);
});

test('old gold deduction is applied after GST and does not change taxable value', () => {
  const items = [item({ grossWt: '10', rate: '10000' })]; // ₹1,00,000
  const oldMetal = {
    gold: { direction: 'less', weight: '5.250', rate: '9000', amount: '' }, // 47,250.00
    silver: { direction: 'less', weight: '', rate: '', amount: '' },
  };
  const inv = calculateInvoice(items, TAX, 'intra', oldMetal);
  assert.equal(inv.taxablePaise, 10000000);
  assert.equal(inv.cgstPaise, 150000);
  assert.equal(inv.sgstPaise, 150000);
  assert.equal(inv.adjustmentPaise, -4725000);
  assert.equal(inv.grossPaise, 10000000 + 300000 - 4725000); // 55,750.00
  assert.equal(inv.valid, true);
});

test('old silver can be added, manual amount used when weight/rate missing, round-off after adjustment', () => {
  const items = [item({ grossWt: '10', rate: '10000' })];
  const oldMetal = {
    gold: { direction: 'less', weight: '', rate: '', amount: '1000.40' },
    silver: { direction: 'add', weight: '', rate: '', amount: '250' },
  };
  const inv = calculateInvoice(items, TAX, 'intra', oldMetal);
  // 1,03,000.00 - 1,000.40 + 250.00 = 1,02,249.60 -> round +0.40
  assert.equal(inv.adjustmentPaise, -100040 + 25000);
  assert.equal(inv.roundOffPaise, 40);
  assert.equal(inv.grossPaise, 10225000);
});

test('old metal larger than the bill is invalid', () => {
  const items = [item({ grossWt: '1', rate: '1000' })];
  const inv = calculateInvoice(items, TAX, 'intra', {
    gold: { direction: 'less', weight: '', rate: '', amount: '5000' },
    silver: {},
  });
  assert.ok(inv.grossPaise < 0);
  assert.equal(inv.valid, false);
});

test('WhatsApp phone normalisation', async () => {
  const { waPhone } = await import('../src/utils/whatsapp.js');
  assert.equal(waPhone('9876543210'), '919876543210');
  assert.equal(waPhone('+91 98765-43210'), '919876543210');
  assert.equal(waPhone('09876543210'), '919876543210');
  assert.equal(waPhone('12345'), '');
});

test('WhatsApp thank-you message fills placeholders', async () => {
  const { thankYouMessage } = await import('../src/utils/whatsapp.js');
  const inv = {
    invoiceNo: '158', date: '2026-11-18', customer: { name: 'MANJU LODHA' }, totals: { grossPaise: 16978000 },
    shop: { dateFormat: 'dd-MM-yyyy', business: { name: 'AMBALAL BHANWARLAL SARUPARIA', contacts: '9414166467, 8107727819' } },
  };
  const msg = thankYouMessage(inv);
  assert.ok(msg.startsWith('Namaste MANJU LODHA ji,'));
  assert.ok(msg.includes('Thank you for shopping with *AMBALAL BHANWARLAL SARUPARIA*'));
  assert.ok(msg.includes('Invoice No. 158, dated 18-11-2026'));
  assert.equal(thankYouMessage(inv, 'Hi {customer}, {amount} {unknown}'), 'Hi MANJU LODHA, ₹1,69,780.00 {unknown}');
});

test('old gold with all parameters: gross - less = net, touch % gives fine weight, fine x rate', async () => {
  const { calculateOldMetal } = await import('../src/utils/calculations.js');
  const r = calculateOldMetal({
    gold: { direction: 'less', description: 'Old chain', grossWt: '12.500', lessWt: '0.500', touch: '80', rate: '12000', amount: '' },
    silver: { direction: 'add', grossWt: '100', lessWt: '', touch: '', rate: '90', amount: '' },
  });
  const [g, s] = r.lines;
  assert.equal(g.netMg, 12000);
  assert.equal(g.fineMg, 9600); // 12.000 g x 80 %
  assert.equal(g.amountPaise, 11520000); // 9.600 g x 12,000 = 1,15,200.00
  assert.equal(g.description, 'Old chain');
  assert.equal(s.fineMg, 100000); // no touch: net weight used
  assert.equal(s.amountPaise, 900000); // 100 g x 90 = 9,000.00
  assert.equal(r.netPaise, -11520000 + 900000);
  assert.deepEqual(r.errors, []);

  const bad = calculateOldMetal({ gold: { grossWt: '5', lessWt: '6', touch: '120', rate: '100' }, silver: {} });
  assert.equal(bad.errors.length, 2);
});

test('making discount in % points: 12% - 2% = 10% on the bill, GST on discounted value', () => {
  const it = item({ grossWt: '11.880', rate: '12700', makingType: 'percent', makingValue: '12' });
  const r = calculateItem(it, { mode: 'points', value: '2' });
  assert.equal(r.metalPaise, 15087600); // 1,50,876.00
  assert.equal(r.makingScaled, 100000); // 10.0000 %
  assert.equal(r.makingOriginalPaise, 1810512); // 18,105.12 at 12%
  assert.equal(r.makingPaise, 1508760); // 15,087.60 at 10%
  assert.equal(r.makingDiscountPaise, 301752); // 3,017.52 saved
  const inv = calculateInvoice([it], TAX, 'intra', null, { mode: 'points', value: '2' });
  assert.equal(inv.itemsTotalPaise, 15087600 + 1508760);
  assert.equal(inv.cgstPaise, mulDivRound(inv.taxablePaise, 15000, 1000000));
  assert.equal(inv.makingDiscountPaise, 301752);
  assert.equal(inv.valid, true);
});

test('making discount as % of making: 10% off 12% = 10.80%; per-gram making reduced too', () => {
  const pct = calculateItem(item({ grossWt: '11.880', rate: '12700', makingType: 'percent', makingValue: '12' }), { mode: 'percentOf', value: '10' });
  assert.equal(pct.makingScaled, 108000); // 10.80 %
  assert.equal(pct.makingPaise, 1629461); // 1,50,876 x 10.8% = 16,294.608 -> 16,294.61
  const pg = calculateItem(item({ grossWt: '8.250', rate: '7000', makingType: 'perGram', makingValue: '450' }), { mode: 'percentOf', value: '10' });
  assert.equal(pg.makingScaled, 40500); // ₹405/g
  assert.equal(pg.makingPaise, 334125); // 8.25 x 405 = 3,341.25
  assert.equal(pg.makingDiscountPaise, 371250 - 334125);
});

test('making discount edge cases', () => {
  // % points cannot apply to ₹/g making: left unchanged and flagged
  const pg = calculateItem(item({ grossWt: '5', makingType: 'perGram', makingValue: '450' }), { mode: 'points', value: '2' });
  assert.equal(pg.makingDiscountPaise, 0);
  assert.equal(pg.discountSkipped, true);
  // discount larger than the making %
  const big = calculateItem(item({ makingType: 'percent', makingValue: '1.5' }), { mode: 'points', value: '2' });
  assert.ok(big.errors.makingValue);
  // invalid discount value
  const inv = calculateInvoice([item({ makingValue: '10' })], TAX, 'intra', null, { mode: 'percentOf', value: '150' });
  assert.equal(inv.discountErrors.length, 1);
  assert.equal(inv.valid, false);
});

test('₹ making discount converts to a % of metal value and is taken off the making %', () => {
  const it = item({ grossWt: '11.880', rate: '12700', makingType: 'percent', makingValue: '12' });
  const inv = calculateInvoice([it], TAX, 'intra', null, { mode: 'rupees', value: '3000' });
  // ₹3,000 / ₹1,50,876 = 1.98839...% -> 1.9884%
  assert.equal(inv.discountScaled, 19884);
  assert.equal(inv.lines[0].makingScaled, 100116); // bill prints 10.0116%
  assert.equal(inv.lines[0].makingPaise, 1510510); // 1,50,876 x 10.0116% = 15,105.1016 -> 15,105.10
  assert.equal(inv.makingDiscountPaise, 1810512 - 1510510); // ₹3,000.02 — within paise of ₹3,000
  assert.ok(Math.abs(inv.makingDiscountPaise - 300000) <= 5);
  assert.equal(inv.discountRupeesPaise, 300000);
  assert.equal(inv.valid, true);
});

test('₹ discount: one % across all %-making items; ₹/g items untouched; too-large discount rejected', () => {
  const a = item({ id: 'a', grossWt: '10', rate: '10000', makingType: 'percent', makingValue: '12' }); // metal 1,00,000
  const b = item({ id: 'b', grossWt: '10', rate: '10000', makingType: 'percent', makingValue: '8' }); // metal 1,00,000
  const c = item({ id: 'c', grossWt: '5', rate: '10000', makingType: 'perGram', makingValue: '500' });
  const inv = calculateInvoice([a, b, c], TAX, 'intra', null, { mode: 'rupees', value: '4000' });
  assert.equal(inv.discountScaled, 20000); // 4,000 / 2,00,000 = 2%
  assert.equal(inv.lines[0].makingScaled, 100000); // 12% -> 10%
  assert.equal(inv.lines[1].makingScaled, 60000); // 8% -> 6%
  assert.equal(inv.lines[2].makingDiscountPaise, 0); // ₹/g making not changed
  assert.equal(inv.makingDiscountPaise, 400000); // exactly ₹4,000

  const tooBig = calculateInvoice([b], TAX, 'intra', null, { mode: 'rupees', value: '9000' }); // 9% > 8% making
  assert.equal(tooBig.valid, false);
  const noPct = calculateInvoice([c], TAX, 'intra', null, { mode: 'rupees', value: '100' });
  assert.equal(noPct.discountErrors.length, 1);
});

test('₹ discount input accepts ₹ / Rs / commas and explains bad entries', async () => {
  const { cleanRupeeInput, rupeeInputError } = await import('../src/utils/calculations.js');
  for (const v of ['3000', '3,000', '₹3000', '₹ 3,000', 'Rs. 3000', 'rs 3000', '3000 rs', 'INR 3000', '3000.50'])
    assert.equal(rupeeInputError(v), '', v);
  assert.equal(cleanRupeeInput('Rs. 3,000.50'), '3000.50');
  assert.match(rupeeInputError('2%'), /not %/);
  assert.match(rupeeInputError('three thousand'), /digits/);
  assert.equal(rupeeInputError(''), '');
  const it = item({ grossWt: '10', rate: '10000', makingType: 'percent', makingValue: '12' });
  const inv = calculateInvoice([it], TAX, 'intra', null, { mode: 'rupees', value: '₹2,000' });
  assert.equal(inv.discountScaled, 20000); // ₹2,000 on ₹1,00,000 = 2%
  assert.equal(inv.valid, true);
});

test('₹ discount typed on the item updates that item\'s making immediately', () => {
  // % making: ₹3,000 on ₹1,50,876 metal = 1.9884%  -> 12% becomes 10.0116%
  const pct = calculateItem(item({ grossWt: '11.880', rate: '12700', makingType: 'percent', makingValue: '12', discountRupees: '3000' }));
  assert.equal(pct.discountPctScaled, 19884);
  assert.equal(pct.makingScaled, 100116);
  assert.equal(pct.makingPaise, 1510510);
  assert.equal(pct.discountRupeesPaise, 300000);
  assert.ok(Math.abs(pct.makingDiscountPaise - 300000) <= 5);
  assert.equal(pct.valid, true);

  // ₹/g making: ₹412.50 on 8.250 g = ₹50/g  -> ₹450/g becomes ₹400/g
  const pg = calculateItem(item({ grossWt: '8.250', rate: '7000', makingType: 'perGram', makingValue: '450', discountRupees: '412.50' }));
  assert.equal(pg.makingScaled, 40000);
  assert.equal(pg.makingPaise, 330000);
  assert.equal(pg.makingDiscountPaise, 41250);

  // fixed making: ₹1,500 - ₹200 = ₹1,300
  const fx = calculateItem(item({ makingType: 'fixed', makingValue: '1500', discountRupees: 'Rs. 200' }));
  assert.equal(fx.makingPaise, 130000);

  // too big / bad input
  assert.ok(calculateItem(item({ grossWt: '10', rate: '10000', makingType: 'percent', makingValue: '2', discountRupees: '5000' })).errors.discountRupees);
  assert.ok(calculateItem(item({ makingValue: '10', discountRupees: '2%' })).errors.discountRupees);
});

test('per-item discounts add up in invoice totals and GST is on the reduced value', () => {
  const a = item({ id: 'a', grossWt: '10', rate: '10000', makingType: 'percent', makingValue: '12', discountRupees: '2000' });
  const b = item({ id: 'b', grossWt: '10', rate: '10000', makingType: 'percent', makingValue: '10' });
  const inv = calculateInvoice([a, b], TAX, 'intra');
  assert.equal(inv.lines[0].makingScaled, 100000); // 12% -> 10%
  assert.equal(inv.lines[1].makingScaled, 100000); // untouched
  assert.equal(inv.makingDiscountPaise, 200000);
  assert.equal(inv.discountRupeesPaise, 200000);
  assert.equal(inv.itemsTotalPaise, 2 * (10000000 + 1000000));
  assert.equal(inv.cgstPaise, mulDivRound(inv.taxablePaise, 15000, 1000000));
});
