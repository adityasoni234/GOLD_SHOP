import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useNavigate, useSearchParams, useLocation, Link } from 'react-router-dom';
import { Printer, FileDown, Pencil, Copy, Ban, Wallet, Trash2, History, ArrowLeft, Calculator, CheckCircle2, MessageCircle } from 'lucide-react';
import WhatsAppSendDialog from '../components/invoice/WhatsAppSendDialog.jsx';
import { createInvoicePdf, downloadFile } from '../invoice/invoicePdf.js';
import { useApp } from '../context/AppContext.jsx';
import { useToast } from '../components/common/Toast.jsx';
import PageHeader from '../components/common/PageHeader.jsx';
import ConfirmDialog from '../components/common/ConfirmDialog.jsx';
import PaymentForm from '../components/payments/PaymentForm.jsx';
import { InvoiceStatusBadge, PaymentStatusBadge } from '../components/common/Badges.jsx';
import A4Preview from '../invoice/A4Preview.jsx';
import PrintPortal from '../invoice/PrintPortal.jsx';
import { printInvoice } from '../invoice/printInvoice.js';
import { listAuditLogs } from '../services/auditService.js';
import { formatINR, formatPercent } from '../utils/currency.js';
import { formatDate, formatDateTime } from '../utils/dateUtils.js';
import { INVOICE_STATUS } from '../constants/index.js';

export default function InvoiceDetails() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const { invoices, payments, settings, user, recordPayment, deletePayment, cancelInvoice, deleteDraft } = useApp();
  const invoice = invoices.find((i) => i.id === id);
  const invPayments = useMemo(() => payments.filter((p) => p.invoiceId === id), [payments, id]);
  const [logs, setLogs] = useState([]);
  const [dialog, setDialog] = useState(null);
  const [showCalc, setShowCalc] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const printedRef = useRef(false);

  /** Print, then offer to send the same bill on WhatsApp once the print dialog closes. */
  const print = () => {
    printedRef.current = true;
    printInvoice(invoice);
  };

  useEffect(() => {
    const onAfterPrint = () => {
      if (!printedRef.current) return;
      printedRef.current = false;
      if (invoice?.status === INVOICE_STATUS.FINAL) setDialog('wa-after-print');
    };
    window.addEventListener('afterprint', onAfterPrint);
    return () => window.removeEventListener('afterprint', onAfterPrint);
  }, [invoice?.status]);

  const downloadPdf = async () => {
    setPdfBusy(true);
    try {
      downloadFile(await createInvoicePdf({ invoice, logoDataUrl: settings.business.logoDataUrl }));
    } catch (err) {
      console.error(err);
      toast('Could not create the PDF file — opening the print dialog instead (choose “Save as PDF”).', 'error');
      printInvoice(invoice, { asPdf: true });
    } finally {
      setPdfBusy(false);
    }
  };

  useEffect(() => {
    listAuditLogs(id).then(setLogs).catch(() => setLogs([]));
  }, [id, invoice?.updatedAt, dialog]);

  useEffect(() => {
    if (!invoice || invoice.status === INVOICE_STATUS.DRAFT) return;
    if (params.get('print') === '1') {
      setParams({}, { replace: true });
      printedRef.current = true;
      printInvoice(invoice);
    } else if (params.get('send') === 'whatsapp' && invoice.status === INVOICE_STATUS.FINAL) {
      setParams({}, { replace: true });
      setDialog('wa');
    }
  }, [invoice, params, setParams]);

  if (!invoice) {
    return (
      <div className="alert danger">
        Invoice not found. <Link to="/invoices">Back to all invoices</Link>
      </div>
    );
  }

  const isDraft = invoice.status === INVOICE_STATUS.DRAFT;
  const isFinal = invoice.status === INVOICE_STATUS.FINAL;
  const t = invoice.totals;
  const printProps = { invoice, print: settings.invoice, logoDataUrl: settings.business.logoDataUrl };

  return (
    <>
      <PageHeader
        title={
          <span className="row">
            {isDraft ? 'Draft invoice' : `Invoice ${invoice.invoiceNo}`} <InvoiceStatusBadge status={invoice.status} revision={invoice.revision} />
            {!isDraft && <PaymentStatusBadge status={invoice.paymentStatus} />}
          </span>
        }
        subtitle={`${invoice.customer.name} · ${formatDate(invoice.date, settings.invoice.dateFormat)} · ₹${formatINR(t.grossPaise)}`}
        actions={
          <>
            <button className="btn" onClick={() => navigate('/invoices')}><ArrowLeft size={15} /> All invoices</button>
            {isDraft ? (
              <>
                <Link className="btn btn-primary" to={`/invoices/${invoice.id}/edit`}><Pencil size={15} /> Continue editing</Link>
                <button className="btn btn-danger" onClick={() => setDialog('delete')}><Trash2 size={15} /> Delete draft</button>
              </>
            ) : (
              <>
                <button className="btn btn-primary" onClick={print}><Printer size={15} /> Print invoice</button>
                {isFinal && (
                  <button className="btn btn-whatsapp-solid" onClick={() => setDialog('wa')} title="Send the bill PDF to the customer on WhatsApp">
                    <MessageCircle size={15} /> Send bill on WhatsApp
                  </button>
                )}
                <button className="btn" onClick={downloadPdf} disabled={pdfBusy}>
                  <FileDown size={15} /> {pdfBusy ? 'Creating PDF…' : 'Download PDF'}
                </button>
                {isFinal && <button className="btn" onClick={() => setDialog('pay')}><Wallet size={15} /> Record payment</button>}
                {isFinal && <Link className="btn" to={`/invoices/${invoice.id}/edit`}><Pencil size={15} /> Edit</Link>}
              </>
            )}
            <Link className="btn" to={`/invoices/new?from=${invoice.id}`}><Copy size={15} /> Duplicate</Link>
            {isFinal && <button className="btn btn-danger" onClick={() => setDialog('cancel')}><Ban size={15} /> Cancel invoice</button>}
          </>
        }
      />

      {location.state?.justCreated && (
        <div className="alert success" style={{ marginBottom: 16 }}>
          <CheckCircle2 size={16} />
          <div className="grow">Invoice {invoice.invoiceNo} saved. Print it (A4, margins “None”, background graphics on) and/or send it to the customer on WhatsApp.</div>
          <button className="btn btn-sm btn-primary" onClick={print}><Printer size={13} /> Print now</button>
          <button className="btn btn-sm btn-whatsapp-solid" onClick={() => setDialog('wa')}><MessageCircle size={13} /> Send on WhatsApp</button>
        </div>
      )}
      {invoice.status === INVOICE_STATUS.CANCELLED && (
        <div className="alert danger" style={{ marginBottom: 16 }}>
          <Ban size={16} />
          <div>Cancelled on {formatDateTime(invoice.cancelledAt)}. Reason: {invoice.cancelReason}</div>
        </div>
      )}

      <div className="grid details-grid">
        <div className="preview-modal-body">
          <A4Preview {...printProps} />
        </div>

        <div className="stack">
          {!isDraft && (
            <div className="card">
              <div className="card-header">
                <h3><Wallet size={16} /> Payments</h3>
                <div className="row">
                  {isFinal && invoice.balancePaise > 0 && (
                    <button className="btn btn-sm btn-whatsapp" title="Send balance reminder on WhatsApp" onClick={() => setDialog('wa-reminder')}>
                      <MessageCircle size={13} /> Reminder
                    </button>
                  )}
                  {isFinal && <button className="btn btn-sm" onClick={() => setDialog('pay')}>Record</button>}
                </div>
              </div>
              <div className="card-body">
                <dl className="kv">
                  <dt>Gross amount</dt><dd className="right num strong">₹{formatINR(t.grossPaise)}</dd>
                  <dt>Amount paid</dt><dd className="right num">₹{formatINR(invoice.amountPaidPaise || 0)}</dd>
                  <dt>Balance due</dt><dd className="right num strong" style={{ color: invoice.balancePaise ? 'var(--danger)' : 'var(--success)' }}>₹{formatINR(invoice.balancePaise)}</dd>
                </dl>
                {invPayments.length > 0 && <div className="divider" />}
                {invPayments.map((p) => (
                  <div key={p.id} className="spread small" style={{ padding: '4px 0' }}>
                    <div>
                      <div className="strong">₹{formatINR(p.amountPaise)} · {p.mode}</div>
                      <div className="muted">{formatDate(p.date)}{p.reference ? ` · Ref ${p.reference}` : ''}</div>
                    </div>
                    {isFinal && (
                      <button className="btn btn-ghost btn-icon" title="Delete payment" onClick={() => setDialog({ type: 'delpay', payment: p })}>
                        <Trash2 size={14} color="var(--danger)" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="card">
            <div className="card-header">
              <h3><Calculator size={16} /> Calculation breakdown</h3>
              <button className="btn btn-sm" onClick={() => setShowCalc((s) => !s)}>{showCalc ? 'Hide' : 'Show'}</button>
            </div>
            {showCalc && (
              <div className="card-body small stack">
                {invoice.lines.map((l, i) => (
                  <div key={i}>
                    <div className="strong">{i + 1}. {invoice.items[i].metal} {invoice.items[i].description} ({invoice.items[i].purity})</div>
                    {l.breakdown.map((b, j) => <div key={j} className="muted num">{b}</div>)}
                  </div>
                ))}
                <div className="divider" />
                {t.makingDiscountPaise > 0 && (
                  <div className="num" style={{ color: 'var(--success)' }}>
                    Making discount: −₹{formatINR(t.makingDiscountPaise)}
                    {t.discountScaled ? ` (${t.discountRupeesPaise ? `₹${formatINR(t.discountRupeesPaise)} = ` : ''}${formatPercent(t.discountScaled)}% off making)` : ''} — already deducted from making
                  </div>
                )}
                <div className="num">
                  Total ₹{formatINR(t.itemsTotalPaise)} + GST ₹{formatINR(t.totalTaxPaise)}{t.adjustmentPaise ? ` ${t.adjustmentPaise < 0 ? '−' : '+'} old gold/silver ₹${formatINR(Math.abs(t.adjustmentPaise))}` : ''} + round-off {formatINR(t.roundOffPaise)} = <b>₹{formatINR(t.grossPaise)}</b>
                </div>
                <div className="muted">Tax config frozen on this invoice: CGST {invoice.taxConfig.cgstRate}% · SGST {invoice.taxConfig.sgstRate}% · IGST {invoice.taxConfig.igstRate}%</div>
              </div>
            )}
          </div>

          <div className="card">
            <div className="card-header"><h3><History size={16} /> Audit trail</h3></div>
            <div className="card-body small">
              {logs.length === 0 && <div className="muted">No audit entries.</div>}
              {logs.map((l) => (
                <div key={l.id} style={{ padding: '6px 0', borderBottom: '1px solid var(--border-soft)' }}>
                  <div className="spread">
                    <span className="badge neutral" style={{ textTransform: 'capitalize' }}>{l.action}</span>
                    <span className="muted">{formatDateTime(l.at)}</span>
                  </div>
                  {l.details && <div style={{ marginTop: 3 }}>{l.details}</div>}
                  {l.reason && <div className="muted">Reason: {l.reason}</div>}
                  {l.user && <div className="muted">By {l.user}</div>}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <PrintPortal {...printProps} />

      {(dialog === 'wa' || dialog === 'wa-after-print' || dialog === 'wa-reminder') && (
        <WhatsAppSendDialog
          invoice={invoice}
          settings={settings}
          user={user}
          mode={dialog === 'wa-reminder' ? 'reminder' : 'bill'}
          afterPrint={dialog === 'wa-after-print'}
          onClose={() => setDialog(null)}
        />
      )}

      {dialog === 'pay' && <PaymentForm invoice={invoice} onSave={async (p) => { await recordPayment(p); toast('Payment recorded.', 'success'); }} onClose={() => setDialog(null)} />}
      {dialog === 'cancel' && (
        <ConfirmDialog
          title={`Cancel invoice ${invoice.invoiceNo}?`}
          message="The invoice stays in the records marked CANCELLED and is excluded from sales reports. Its number is not reused."
          danger
          requireReason
          reasonLabel="Cancellation reason"
          confirmLabel="Cancel invoice"
          onConfirm={async (reason) => { await cancelInvoice(invoice, reason); toast('Invoice cancelled.', 'success'); }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'delete' && (
        <ConfirmDialog
          title="Delete this draft?"
          message="Drafts have no invoice number. This cannot be undone."
          danger
          confirmLabel="Delete draft"
          onConfirm={async () => { await deleteDraft(invoice); navigate('/invoices'); }}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.type === 'delpay' && (
        <ConfirmDialog
          title="Delete payment?"
          message={`Remove the payment of ₹${formatINR(dialog.payment.amountPaise)} (${dialog.payment.mode}) dated ${formatDate(dialog.payment.date)}? The balance will be recalculated.`}
          danger
          confirmLabel="Delete payment"
          onConfirm={async () => { await deletePayment(dialog.payment); toast('Payment deleted.', 'success'); }}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}
