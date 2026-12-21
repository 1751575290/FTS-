import { TransferDialog } from '../transfers/TransferDialog';
import type { ImportContext } from './ImportPanel';

export function ImportDialog({
  open,
  onClose,
  ...context
}: ImportContext & { open: boolean; onClose: () => void }) {
  return (
    <TransferDialog
      open={open}
      onClose={onClose}
      initialSection="import"
      importContext={{ initialView: 'new', ...context }}
    />
  );
}
