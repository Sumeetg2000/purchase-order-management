import { ConfirmDialog } from '../../components/ConfirmDialog';
import { reloadAction, useDialogAction } from '../../hooks/useDialogAction';
import { useDraftCount } from '../orders/queries';
import { changeVendorStatus, isStaleStatusCode, useVendorSaved } from './queries';
import { useToast } from '../../components/Toasts';

/**
 * The caller's drafts that use the vendor, as the dialog says it; nothing at none, and
 * nothing when the count can't be read (it never blocks the action).
 */
function DraftCount({ vendorId }: { vendorId: string }) {
  const count = useDraftCount(vendorId);
  const total = count.data?.total;
  if (total === undefined || total === 0) return null;
  return (
    <p>
      {total === 1
        ? '1 of your draft orders uses this vendor.'
        : `${String(total)} of your draft orders use this vendor.`}
    </p>
  );
}

export interface DeactivateVendorDialogProps {
  vendor: { id: string; name: string; version: number };
  /** Closes the dialog; after a success the page already shows the inactive vendor. */
  onClose: () => void;
  /** Rereads the vendor, for Reload after its status or version changed. */
  onReload: () => void;
}

/**
 * Deactivate vendor (specs/003-vendors/contracts/ui.md): names the vendor and what it
 * stops, and how many of the caller's drafts use it (read through the order list, never
 * blocking the action); focus starts on Cancel.
 */
export function DeactivateVendorDialog({ vendor, onClose, onReload }: DeactivateVendorDialogProps) {
  const saved = useVendorSaved();
  const action = useDialogAction({ conflict: { close: onClose, reload: onReload } });
  const toast = useToast();

  const confirm = () =>
    action.run(
      () => changeVendorStatus(vendor, 'deactivate'),
      (changed) => {
        saved(changed);
        toast.success(`${changed.name} deactivated`);
        onClose();
      },
    );

  return (
    <ConfirmDialog
      title={`Deactivate ${vendor.name}?`}
      summary={[{ label: 'Vendor', value: vendor.name }]}
      confirmLabel="Deactivate vendor"
      tone="danger"
      onConfirm={confirm}
      onClose={onClose}
      error={action.error}
      errorActions={reloadAction(action.error, isStaleStatusCode, () => {
        onReload();
        onClose();
      })}
    >
      <p>Orders using it can&apos;t be submitted or approved until it&apos;s reactivated.</p>
      <DraftCount vendorId={vendor.id} />
    </ConfirmDialog>
  );
}
