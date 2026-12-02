import { BadgePercent } from 'lucide-react';
import { DISCOUNT_MODES, MAKING_TYPES } from '../../utils/calculations.js';
import { formatINR, formatPercent } from '../../utils/currency.js';

const showMaking = (type, scaled) =>
  type === MAKING_TYPES.PERCENT
    ? `${formatPercent(scaled)}%`
    : `₹${formatINR(scaled).replace(/\.00$/, '')}${type === MAKING_TYPES.PER_GRAM ? '/g' : ''}`;

/**
 * Discount on making charges (whole invoice). It is taken off the making charge before GST,
 * and the bill's Making column prints the updated value directly.
 */
export default function DiscountSection({ discount, setDiscount, items, lines, makingDiscountPaise }) {
  const set = (patch) => setDiscount((d) => ({ ...d, ...patch }));
  const active = String(discount.value ?? '').trim() !== '';

  return (
    <div className="card">
      <div className="card-header">
        <h3><BadgePercent size={16} /> Discount on making charges</h3>
        <span className="small muted">Updated making prints on the bill · applied before GST</span>
      </div>
      <div className="card-body stack">
        <div className="discount-row">
          <div className="field">
            <label>Discount type</label>
            <div className="segmented">
              <button type="button" className={discount.mode !== DISCOUNT_MODES.PERCENT_OF ? 'active' : ''} onClick={() => set({ mode: DISCOUNT_MODES.POINTS })}>
                % off making rate
              </button>
              <button type="button" className={discount.mode === DISCOUNT_MODES.PERCENT_OF ? 'active' : ''} onClick={() => set({ mode: DISCOUNT_MODES.PERCENT_OF })}>
                % of making charge
              </button>
            </div>
          </div>
          <div className="field" style={{ maxWidth: 160 }}>
            <label>Discount %</label>
            <input className="input num" inputMode="decimal" placeholder="0.00" value={discount.value} onChange={(e) => set({ value: e.target.value })} />
          </div>
          <div className="discount-saved">
            {makingDiscountPaise ? <>Customer saves <b>₹{formatINR(makingDiscountPaise)}</b></> : <span className="muted">No discount</span>}
          </div>
        </div>
        <div className="field-hint">
          {discount.mode === DISCOUNT_MODES.PERCENT_OF
            ? 'Example: 10% of a 12% making charge → making becomes 10.80% (₹450/g → ₹405/g).'
            : 'Example: 12% making with a 2% discount → making becomes 10%. Applies to items with % making.'}
        </div>
        {active && lines.length > 0 && (
          <div className="discount-preview">
            {lines.map((l, i) => (
              <div key={l.id || i}>
                <span>{i + 1}. {items[i]?.description || 'Item'}</span>
                {l.discountSkipped ? (
                  <span className="muted">{showMaking(l.makingType, l.makingOriginalScaled)} · not changed (₹ making — use “% of making charge”)</span>
                ) : l.makingDiscountPaise ? (
                  <span>
                    {showMaking(l.makingType, l.makingOriginalScaled)} → <b>{showMaking(l.makingType, l.makingScaled)}</b>
                    <span className="muted"> · −₹{formatINR(l.makingDiscountPaise)}</span>
                  </span>
                ) : (
                  <span className="muted">no making charge</span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
