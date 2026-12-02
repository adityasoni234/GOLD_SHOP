import { BadgePercent } from 'lucide-react';
import { DISCOUNT_MODES, MAKING_TYPES, emptyDiscount, rupeeInputError } from '../../utils/calculations.js';
import { formatINR, formatPercent } from '../../utils/currency.js';

const showMaking = (type, scaled) =>
  type === MAKING_TYPES.PERCENT
    ? `${formatPercent(scaled)}%`
    : `₹${formatINR(scaled).replace(/\.00$/, '')}${type === MAKING_TYPES.PER_GRAM ? '/g' : ''}`;

/**
 * Discount on making charges, entered in ₹.
 * The amount is converted to a % of the gold/silver value and that % is taken off each
 * item's making %, so the bill's Making column prints the reduced percentage.
 */
export default function DiscountSection({ discount, setDiscount, items, lines, computed }) {
  const legacy = discount.mode && discount.mode !== DISCOUNT_MODES.RUPEES && String(discount.value ?? '').trim() !== '';
  const active = String(discount.value ?? '').trim() !== '';
  const pct = computed.discountScaled;
  const inputError = rupeeInputError(discount.value);

  return (
    <div className="card">
      <div className="card-header">
        <h3><BadgePercent size={16} /> Discount on making charges</h3>
        <span className="small muted">Enter ₹ · prints as a lower making % on the bill · before GST</span>
      </div>
      <div className="card-body stack">
        {legacy ? (
          <div className="alert info">
            <div className="grow">
              This invoice was saved with a {formatPercent(pct)}% making discount ({discount.mode === DISCOUNT_MODES.PERCENT_OF ? '% of making charge' : '% off making rate'}).
            </div>
            <button type="button" className="btn btn-sm" onClick={() => setDiscount(() => emptyDiscount())}>Switch to ₹ discount</button>
          </div>
        ) : (
          <div className="discount-row">
            <div className="field" style={{ maxWidth: 200 }}>
              <label>Discount ₹</label>
              <input
                className={`input num ${inputError ? 'invalid' : ''}`}
                inputMode="decimal"
                placeholder="e.g. 3000"
                value={discount.value}
                onChange={(e) => setDiscount((d) => ({ ...d, mode: DISCOUNT_MODES.RUPEES, value: e.target.value }))}
              />
              {inputError ? <span className="field-error">{inputError}</span> : <span className="field-hint">Digits only, e.g. 3000</span>}
            </div>
            <div className="discount-conv">
              {active && pct > 0 ? (
                <>
                  = <b>{formatPercent(pct)}%</b> off making
                  <span className="muted"> (₹{formatINR(computed.discountRupeesPaise)} ÷ gold/silver value ₹{formatINR(computed.discountBasePaise)})</span>
                </>
              ) : (
                <span className="muted">Type the discount in rupees — it is converted to a % of the metal value.</span>
              )}
            </div>
            <div className="discount-saved">
              {computed.makingDiscountPaise ? <>Customer saves <b>₹{formatINR(computed.makingDiscountPaise)}</b></> : null}
            </div>
          </div>
        )}
        {active && pct > 0 && lines.length > 0 && (
          <div className="discount-preview">
            {lines.map((l, i) => (
              <div key={l.id || i}>
                <span>{i + 1}. {items[i]?.description || 'Item'}</span>
                {l.discountSkipped ? (
                  <span className="muted">{showMaking(l.makingType, l.makingOriginalScaled)} · not changed (making is not in %)</span>
                ) : l.makingDiscountPaise ? (
                  <span>
                    Making on bill: {showMaking(l.makingType, l.makingOriginalScaled)} → <b>{showMaking(l.makingType, l.makingScaled)}</b>
                    <span className="muted"> · −₹{formatINR(l.makingDiscountPaise)}</span>
                  </span>
                ) : (
                  <span className="muted">no making charge</span>
                )}
              </div>
            ))}
          </div>
        )}
        <div className="field-hint">
          Example: ₹3,000 discount on ₹1,50,876 of gold = 1.9884%, so 12% making prints as 10.0116%. The % is kept to 4 decimals so the
          discount matches your ₹ amount to within a few paise. Items with ₹/g or fixed making are not changed.
        </div>
      </div>
    </div>
  );
}
