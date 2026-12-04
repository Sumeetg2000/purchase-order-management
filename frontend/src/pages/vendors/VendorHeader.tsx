import { useState } from 'react';
import { Link } from 'react-router';
import { failureMessage } from '../../api/submit';
import { useSectionBack } from '../../app/navigation-memory';
import { useCan } from '../../auth/can';
import { BackLink } from '../../components/BackLink';
import { StatusBadge } from '../../components/StatusBadge';
import { useApiForm } from '../../hooks/useApiForm';
import { classes } from '../../styles/classes';
import controlsCss from '../../styles/controls.module.css';
import { DeactivateVendorDialog } from './DeactivateVendorDialog';
import { changeVendorStatus, isStaleStatusCode, useVendorSaved, type Vendor } from './queries';
import { VENDOR_STATUS_LABELS, VENDOR_STATUS_TONES } from './status';
import { VendorTabs } from './VendorTabs';
import css from './vendors.module.css';
import { useFailureToast, useToast } from '../../components/Toasts';

const styles = classes(css, 'detailHeader');
const controls = classes(controlsCss, 'button');

/**
 * The top of a vendor, the same on every tab: its name and status pill, Edit and the status
 * actions for Buyers (Deactivate through a dialog, Reactivate without one), then the tabs.
 */
export function VendorHeader({ vendor, onReload }: { vendor: Vendor; onReload: () => void }) {
  const canEdit = useCan('updateVendor');
  const canDeactivate = useCan('deactivateVendor');
  const canReactivate = useCan('reactivateVendor');
  const saved = useVendorSaved();
  const toast = useToast();
  const back = useSectionBack('vendors');
  const reactivation = useApiForm();
  const [deactivating, setDeactivating] = useState(false);

  const reload = () => {
    reactivation.clearFailure();
    onReload();
  };

  useFailureToast(reactivation.failure, (shown) => ({
    message: failureMessage(shown),
    ...(isStaleStatusCode(shown.problem.code)
      ? { action: { label: 'Reload', onAction: reload } }
      : {}),
  }));

  const reactivate = async () => {
    const outcome = await reactivation.send(() => changeVendorStatus(vendor, 'reactivate'));
    if (!outcome?.ok) return;
    saved(outcome.data);
    toast.success(`${outcome.data.name} reactivated`);
  };

  return (
    <>
      <BackLink {...back} />
      <div className={styles.detailHeader}>
        <h1>{vendor.name}</h1>
        <StatusBadge tone={VENDOR_STATUS_TONES[vendor.status]}>
          {VENDOR_STATUS_LABELS[vendor.status]}
        </StatusBadge>
        {canEdit && (
          <Link to={`/vendors/${vendor.id}/edit`} className={controls.button}>
            Edit
          </Link>
        )}
        {vendor.status === 'ACTIVE'
          ? canDeactivate && (
              <button
                type="button"
                className={controls.button}
                onClick={() => {
                  reactivation.clearFailure();
                  setDeactivating(true);
                }}
              >
                Deactivate
              </button>
            )
          : canReactivate && (
              <button
                type="button"
                className={controls.button}
                disabled={reactivation.pending}
                onClick={() => void reactivate()}
              >
                {reactivation.pending ? 'Reactivating…' : 'Reactivate'}
              </button>
            )}
      </div>
      {deactivating && (
        <DeactivateVendorDialog
          vendor={vendor}
          onClose={() => {
            setDeactivating(false);
          }}
          onReload={reload}
        />
      )}
      <VendorTabs id={vendor.id} />
    </>
  );
}
