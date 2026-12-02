/**
 * Turns A4 React pages (the PrintableInvoice and the daily summary) into real PDF files
 * in the browser.
 *
 * Each page is rendered off-screen at its physical size (210 x 297 mm), captured as a
 * high-resolution image and placed on an A4 page with jsPDF. Libraries load on demand
 * so they don't slow down the rest of the app.
 */
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import PrintableInvoice from './PrintableInvoice.jsx';
import DailySummaryPage, { SUMMARY_ROWS_PER_PAGE } from './DailySummaryPage.jsx';
import { INVOICE_STATUS } from '../constants/index.js';
import { formatDate } from '../utils/dateUtils.js';

const A4_W_PX = Math.round((210 / 25.4) * 96); // 794
const A4_H_PX = Math.round((297 / 25.4) * 96); // 1123

export function invoiceFileName(invoice) {
  const name = String(invoice?.customer?.name || '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '');
  return `Invoice-${invoice?.invoiceNo || 'draft'}${name ? `-${name}` : ''}.pdf`;
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

async function loadLibs() {
  const [{ toJpeg }, { jsPDF }] = await Promise.all([import('html-to-image'), import('jspdf')]);
  return { toJpeg, jsPDF };
}

/**
 * Off-screen A4 renderer. Render React elements one after another and capture each as JPEG.
 * Call close() when done.
 */
function createPageRenderer(toJpeg, { pixelRatio = 2.5, quality = 0.92 } = {}) {
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  Object.assign(host.style, {
    position: 'fixed',
    left: '-10000px',
    top: '0',
    width: `${A4_W_PX}px`,
    height: `${A4_H_PX}px`,
    background: '#fff',
    pointerEvents: 'none',
  });
  document.body.appendChild(host);
  const root = createRoot(host);

  return {
    async capture(element) {
      flushSync(() => root.render(element));
      await nextFrame();
      await nextFrame();
      if (document.fonts?.ready) await document.fonts.ready;
      const page = host.firstElementChild;
      return toJpeg(page, { quality, pixelRatio, backgroundColor: '#ffffff', width: A4_W_PX, height: A4_H_PX, cacheBust: false });
    },
    close() {
      root.unmount();
      host.remove();
    },
  };
}

/**
 * Single invoice → PDF File.
 * @param props  same props as <PrintableInvoice> ({ invoice, logoDataUrl, sample })
 */
export async function createInvoicePdf(props) {
  const { toJpeg, jsPDF } = await loadLibs();
  const renderer = createPageRenderer(toJpeg);
  try {
    // Printer offsets are for paper alignment only; a PDF should be centred.
    const img = await renderer.capture(createElement(PrintableInvoice, { ...props, print: {} }));
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
    pdf.addImage(img, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
    pdf.setProperties({
      title: invoiceFileName(props.invoice).replace(/\.pdf$/, ''),
      subject: 'Tax Invoice',
      creator: props.invoice?.shop?.business?.name || 'ABS Billing',
    });
    return new File([pdf.output('blob')], invoiceFileName(props.invoice), { type: 'application/pdf' });
  } finally {
    renderer.close();
  }
}

/** Invoices that belong in a daily backup: finalized and cancelled (drafts are not invoices). */
export function invoicesForDay(invoices, date) {
  return invoices
    .filter((i) => i.date === date && i.status !== INVOICE_STATUS.DRAFT)
    .sort((a, b) => (a.number || 0) - (b.number || 0));
}

/**
 * Daily backup → one PDF: summary page(s) first, then every invoice of the day on its own A4 page.
 * @param onProgress  (done, total) callback for a progress indicator
 */
export async function createDailyBackupPdf({ invoices, payments = [], date, settings, onProgress }) {
  const dayInvoices = invoicesForDay(invoices, date);
  const dayPayments = payments.filter((p) => p.date === date);
  const summaryPages = Math.max(1, Math.ceil(dayInvoices.length / SUMMARY_ROWS_PER_PAGE));
  const total = summaryPages + dayInvoices.length;

  const { toJpeg, jsPDF } = await loadLibs();
  // Slightly lighter images keep a full day's file small enough to email or store.
  const renderer = createPageRenderer(toJpeg, { pixelRatio: 2, quality: 0.85 });
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  let done = 0;
  const add = async (element) => {
    const img = await renderer.capture(element);
    if (done > 0) pdf.addPage('a4', 'portrait');
    pdf.addImage(img, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
    done += 1;
    onProgress?.(done, total);
  };

  try {
    for (let p = 0; p < summaryPages; p += 1) {
      await add(
        createElement(DailySummaryPage, {
          date,
          invoices: dayInvoices,
          payments: dayPayments,
          settings,
          page: p,
          pageCount: summaryPages,
          invoicePagesFrom: summaryPages + 1,
        }),
      );
    }
    for (const invoice of dayInvoices) {
      await add(createElement(PrintableInvoice, { invoice, print: {}, logoDataUrl: settings.business.logoDataUrl }));
    }
    // File name is the full date, e.g. "02 December 2026.pdf"
    const name = `${formatDate(date, 'dd MMMM yyyy')}.pdf`;
    pdf.setProperties({ title: name.replace(/\.pdf$/, ''), subject: `Daily invoice backup – ${formatDate(date, 'dd MMMM yyyy')}`, creator: settings.business.name });
    return { file: new File([pdf.output('blob')], name, { type: 'application/pdf' }), invoiceCount: dayInvoices.length };
  } finally {
    renderer.close();
  }
}

export function downloadFile(file) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
