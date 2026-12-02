import { Scale } from 'lucide-react';
import { OLD_METALS } from '../../utils/calculations.js';
import { formatINR, formatWeight, paiseToPlain } from '../../utils/currency.js';

/**
 * Old gold / old silver received from (or added for) the customer.
 * Every parameter is printed in a details table at the end of the bill.
 * Applied after GST: it changes the amount payable, never the taxable value.
 */
export default function OldMetalSection({ oldMetal, setOldMetal, computedLines }) {
  // functional update so quick successive edits never overwrite each other
  const update = (key, patch) => setOldMetal((om) => ({ ...om, [key]: { ...om[key], ...patch } }));

  return (
    <div className="card">
      <div className="card-header">
        <h3><Scale size={16} /> Old gold / old silver</h3>
        <span className="small muted">All details print at the end of the bill · applied after GST</span>
      </div>
      <div className="card-body">
        {OLD_METALS.map(({ key, label }) => {
          const e = oldMetal[key] || {};
          const gross = e.grossWt ?? e.weight ?? '';
          const line = computedLines.find((l) => l.key === key) || {};
          return (
            <div className="old-metal-block" key={key}>
              <div className="old-metal-head">
                <span className="strong">{label}</span>
                <div className="segmented">
                  <button type="button" className={e.direction !== 'add' ? 'active' : ''} onClick={() => update(key, { direction: 'less' })}>− Cut off</button>
                  <button type="button" className={e.direction === 'add' ? 'active' : ''} onClick={() => update(key, { direction: 'add' })}>+ Add on</button>
                </div>
                <span className={`old-metal-effect ${line.amountPaise ? (line.direction === 'add' ? 'add' : 'less') : ''}`}>
                  {line.amountPaise ? `${line.direction === 'add' ? '+' : '−'} ₹${formatINR(line.amountPaise)}` : '—'}
                </span>
              </div>
              <div className="old-metal-grid">
                <div className="field desc">
                  <label>Particulars</label>
                  <input className="input" placeholder={`e.g. ${key === 'gold' ? 'Old chain, ring' : 'Old payal'}`} value={e.description || ''} onChange={(ev) => update(key, { description: ev.target.value })} />
                </div>
                <div className="field">
                  <label>Gross wt (g)</label>
                  <input className="input num" inputMode="decimal" placeholder="0.000" value={gross} onChange={(ev) => update(key, { grossWt: ev.target.value, weight: undefined })} />
                </div>
                <div className="field">
                  <label>Less wt (g)</label>
                  <input className="input num" inputMode="decimal" placeholder="0.000" value={e.lessWt || ''} onChange={(ev) => update(key, { lessWt: ev.target.value })} title="Dust, stones, wax or other deduction" />
                </div>
                <div className="field">
                  <label>Net wt (g)</label>
                  <input className="input num" readOnly tabIndex={-1} value={String(gross).trim() ? formatWeight(line.netMg) : ''} />
                </div>
                <div className="field">
                  <label>Touch %</label>
                  <input className="input num" inputMode="decimal" placeholder="e.g. 91.60" value={e.touch || ''} onChange={(ev) => update(key, { touch: ev.target.value })} title="Purity after testing. Leave blank to value on net weight." />
                </div>
                <div className="field">
                  <label>Fine wt (g)</label>
                  <input className="input num" readOnly tabIndex={-1} value={String(gross).trim() && line.touchScaled ? formatWeight(line.fineMg) : ''} />
                </div>
                <div className="field">
                  <label>Rate ₹/g</label>
                  <input className="input num" inputMode="decimal" placeholder="0.00" value={e.rate || ''} onChange={(ev) => update(key, { rate: ev.target.value })} />
                </div>
                <div className="field">
                  <label>Amount ₹</label>
                  <input
                    className="input num"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={line.computed ? paiseToPlain(line.amountPaise) : e.amount || ''}
                    readOnly={line.computed}
                    tabIndex={line.computed ? -1 : 0}
                    title={line.computed ? (line.touchScaled ? 'Fine wt × rate' : 'Net wt × rate') : 'Type the amount, or fill gross weight and rate'}
                    onChange={(ev) => update(key, { amount: ev.target.value })}
                  />
                </div>
              </div>
            </div>
          );
        })}
        <div className="field-hint" style={{ marginTop: 8 }}>
          Net wt = Gross − Less. With Touch %, Fine wt = Net × Touch % and the rate is per gram of fine metal; without it, the rate is per gram of net weight.
          You can also type the amount directly. GST is still charged on the full jewellery value.
        </div>
      </div>
    </div>
  );
}
