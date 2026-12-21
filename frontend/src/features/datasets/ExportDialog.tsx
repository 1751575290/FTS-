import { TransferDialog } from '../transfers/TransferDialog';

export function ExportDialog({ jobId, onClose }: { jobId?: string; onClose: () => void }) {
  return jobId ? (
    <TransferDialog key={jobId} onClose={onClose} initialSection="export" initialJobId={jobId} />
  ) : null;
}
