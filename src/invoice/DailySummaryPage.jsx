import './invoice-print.css';
import { formatINR, formatWeight } from '../utils/currency.js';
import { formatDate } from '../utils/dateUtils.js';
import { INVOICE_STATUS } from '../constants/index.js';

/** Invoice rows that fit on one A4 summary page. */
export const SUMMARY_ROWS_PER_PAGE = 26;

const STATUS_SHORT = { Paid: 'Paid', 'Partially Paid': 'Partial', Unpaid: 'Unpaid' };

/**
 * First page(s) of the daily backup PDF: totals for the day, the list of invoices
 * and payments received. Cancelled invoices are listed but not counted in totals.
 */
export default function DailySummaryPage({ date, invoices, payments, settings, page = 0, pageCount = 1, invoicePagesFrom = 2 }) {
  const b = settings.business;
  const fmt = settings.invoice.dateFormat || 'dd-MM-yyyy';
  const active = invoices.filter((i) => i.status === INVOICE_STATUS.FINAL);
  const cancelled = invoices.length - active.length;
  const sum = (list, f) => list.reduce((a, i) => a + (f(i) || 0), 0);
  const tot = {
    items: sum(active, (i) => i.totals.itemsTotalPaise),
    gst: sum(active, (i) => i.totals.totalTaxPaise),
    old: sum(active, (i) => i.totals.adjustmentPaise),
    gross: sum(active, (i) => i.totals.grossPaise),
    paid: sum(active, (i) => i.amountPaidPaise),
    balance: sum(active, (i) => i.balancePaise),
    net: sum(active, (i) => i.totals.netMg),
    gold: sum(active, (i) => i.totals.goldNetMg),
    silver: sum(active, (i) => i.totals.silverNetMg),
  };
  const validIds = new Set(active.map((i) => i.id));
  const dayPayments = payments.filter((p) => validIds.has(p.invoiceId));
  const byMode = {};
  dayPayments.forEach((p) => {
    byMode[p.mode] = (byMode[p.mode] || 0) + p.amountPaise;
  });
  const collected = dayPayments.reduce((a, p) => a + p.amountPaise, 0);

  const rows = invoices.slice(page * SUMMARY_ROWS_PER_PAGE, (page + 1) * SUMMARY_ROWS_PER_PAGE);
  const isFirst = page === 0;
  const isLast = page === pageCount - 1;

  return (
    <div className="inv-page sum-page">
      <div className="sum-frame">
        <header className="sum-header">
          <div className="inv-shop-name" style={{ fontSize: '14pt' }}>{b.name}</div>
          <div className="sum-sub">{b.address}</div>
          {b.gstin && <div className="sum-sub">GSTIN: {b.gstin}</div>}
        </header>

        <div className="sum-titlebar">
          <div>
            <div className="sum-title">DAILY INVOICE BACKUP</div>
            <div className="sum-date">{formatDate(date, 'EEEE')}, {formatDate(date, fmt)}</div>
          </div>
          <div className="sum-meta">
            <div>Generated: {formatDate(new Date(), `${fmt} hh:mm a`)}</div>
            <div>Summary page {page + 1} of {pageCount}</div>
            <div>{invoices.length ? `Invoice copies from page ${invoicePagesFrom}` : 'No invoices on this date'}</div>
          </div>
        </div>

        {isFirst && (
          <div className="sum-stats">
            <div><span>Invoices</span><b>{active.length}</b>{cancelled ? <small>+ {cancelled} cancelled</small> : null}</div>
            <div><span>Total Amount</span><b>₹{formatINR(tot.items)}</b><small>before GST</small></div>
            <div><span>GST</span><b>₹{formatINR(tot.gst)}</b></div>
            <div><span>Old Gold/Silver</span><b>{tot.old ? formatINR(tot.old, { symbol: true }) : '—'}</b></div>
            <div className="hl"><span>Gross Sales</span><b>₹{formatINR(tot.gross)}</b></div>
            <div><span>Collected</span><b>₹{formatINR(collected)}</b><small>Balance ₹{formatINR(tot.balance)}</small></div>
            <div><span>Gold sold (net)</span><b>{formatWeight(tot.gold)} g</b></div>
            <div><span>Silver sold (net)</span><b>{formatWeight(tot.silver)} g</b></div>
          </div>
        )}

        <table className="sum-table">
          <thead>
            <tr>
              <th>#</th><th>Invoice</th><th className="l">Customer</th><th>Net Wt</th><th>Total Amt</th><th>GST</th>
              <th>Old Metal</th><th>Gross</th><th>Paid</th><th>Balance</th><th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={11} className="c" style={{ height: '12mm' }}>No finalized invoices were issued on this date.</td></tr>
            )}
            {rows.map((i, k) => {
              const isCancelled = i.status === INVOICE_STATUS.CANCELLED;
              return (
                <tr key={i.id} className={isCancelled ? 'cancelled' : ''}>
                  <td className="c">{page * SUMMARY_ROWS_PER_PAGE + k + 1}</td>
                  <td className="c">{i.invoiceNo}</td>
                  <td className="l">{i.customer.name}{i.customer.phone ? <small> · {i.customer.phone}</small> : null}</td>
                  <td>{formatWeight(i.totals.netMg)}</td>
                  <td>{formatINR(i.totals.itemsTotalPaise)}</td>
                  <td>{formatINR(i.totals.totalTaxPaise)}</td>
                  <td>{i.totals.adjustmentPaise ? formatINR(i.totals.adjustmentPaise) : ''}</td>
                  <td className="b">{formatINR(i.totals.grossPaise)}</td>
                  <td>{isCancelled ? '' : formatINR(i.amountPaidPaise || 0)}</td>
                  <td>{isCancelled ? '' : formatINR(i.balancePaise || 0)}</td>
                  <td className="c">{isCancelled ? 'CANCELLED' : STATUS_SHORT[i.paymentStatus] || i.paymentStatus}</td>
                </tr>
              );
            })}
          </tbody>
          {isLast && invoices.length > 0 && (
            <tfoot>
              <tr>
                <td colSpan={3} className="l">Total ({active.length} invoice{active.length === 1 ? '' : 's'}{cancelled ? `, excl. ${cancelled} cancelled` : ''})</td>
                <td>{formatWeight(tot.net)}</td>
                <td>{formatINR(tot.items)}</td>
                <td>{formatINR(tot.gst)}</td>
                <td>{tot.old ? formatINR(tot.old) : ''}</td>
                <td>{formatINR(tot.gross)}</td>
                <td>{formatINR(tot.paid)}</td>
                <td>{formatINR(tot.balance)}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>

        {isLast && (
          <div className="sum-payments">
            <div className="sum-section-title">Payments recorded for this date’s invoices (dated {formatDate(date, fmt)})</div>
            {Object.keys(byMode).length === 0 ? (
              <div className="sum-muted">No payments recorded on this date.</div>
            ) : (
              <div className="sum-modes">
                {Object.entries(byMode).map(([mode, amt]) => (
                  <div key={mode}><span>{mode}</span><b>₹{formatINR(amt)}</b></div>
                ))}
                <div className="hl"><span>Total collected</span><b>₹{formatINR(collected)}</b></div>
              </div>
            )}
          </div>
        )}

        <div className="sum-foot">
          This backup lists revenue from finalized invoices; cancelled invoices are shown for the record and excluded from totals. Revenue is not profit.
        </div>
      </div>
    </div>
  );
}
