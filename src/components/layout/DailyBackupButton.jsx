import { useState } from 'react';
import { DatabaseBackup, Loader2 } from 'lucide-react';
import { useApp } from '../../context/AppContext.jsx';
import { useToast } from '../common/Toast.jsx';
import { createDailyBackupPdf, invoicesForDay, downloadFile } from '../../invoice/invoicePdf.js';
import { todayISO, formatDate } from '../../utils/dateUtils.js';

/**
 * One click: download every invoice issued today as a single PDF named with the full date
 * ("02 December 2026.pdf") — a summary page first, then each bill on its own A4 page.
 */
export default function DailyBackupButton() {
  const { invoices, payments, settings } = useApp();
  const toast = useToast();
  const [progress, setProgress] = useState(null);

  const run = async () => {
    const date = todayISO();
    const count = invoicesForDay(invoices, date).length;
    if (!count) {
      toast(`No invoices issued today (${formatDate(date, 'dd MMMM yyyy')}) to back up.`, 'info');
      return;
    }
    setProgress({ done: 0, total: count + 1 });
    try {
      const { file } = await createDailyBackupPdf({
        invoices,
        payments,
        date,
        settings,
        onProgress: (done, total) => setProgress({ done, total }),
      });
      downloadFile(file);
      toast(`Downloaded ${file.name} — ${count} invoice${count === 1 ? '' : 's'}.`, 'success');
    } catch (err) {
      console.error(err);
      toast('Could not create the backup PDF. Please try again.', 'error');
    } finally {
      setProgress(null);
    }
  };

  return (
    <button
      type="button"
      className="btn btn-gold backup-btn"
      onClick={run}
      disabled={!!progress}
      title="Download all of today's invoices in one PDF"
    >
      {progress ? <Loader2 size={15} className="spin" /> : <DatabaseBackup size={15} />}
      <span>{progress ? `Creating PDF ${progress.done}/${progress.total}…` : 'Daily backup'}</span>
    </button>
  );
}
