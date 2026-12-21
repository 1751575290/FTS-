import { TransferDialog } from '../transfers/TransferDialog';

export function ExportHistoryDialog({ onClose }: { onClose: () => void }) {
  return <TransferDialog onClose={onClose} initialSection="export" />;
}
