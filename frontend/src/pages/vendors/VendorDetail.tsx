import { useParams } from 'react-router';
import { formatDate } from '../../format/date';
import { useQueryStates } from '../../hooks/useQueryStates';
import { classes } from '../../styles/classes';
import { formatPaymentTerms } from './payment-terms';
import { useVendor } from './queries';
import { VendorHeader } from './VendorHeader';
import css from './vendors.module.css';

const styles = classes(css, 'details', 'term', 'muted');

/**
 * One vendor, for every role (specs/003-vendors/contracts/ui.md): the header with its
 * actions (VendorHeader), then the details.
 */
export function VendorDetail() {
  const { id = '' } = useParams();
  const query = useVendor(id);
  const states = useQueryStates(query, { loadingLabel: 'Loading the vendor' });

  if (states.view) {
    return (
      <>
        <title>Vendor · Purchase Orders</title>
        {states.view}
      </>
    );
  }
  const vendor = states.data;

  return (
    <>
      <title>{`${vendor.name} · Purchase Orders`}</title>
      {states.notice}
      <VendorHeader
        vendor={vendor}
        onReload={() => {
          void query.refetch();
        }}
      />
      <ul aria-label="Vendor details" className={styles.details}>
        <li>
          <span className={styles.term}>Contact</span>
          <span>{vendor.contactName}</span>
        </li>
        <li>
          <span className={styles.term}>Email</span>
          <span>{vendor.contactEmail}</span>
        </li>
        <li>
          <span className={styles.term}>Phone</span>
          {vendor.contactPhone === null ? (
            <span className={styles.muted}>None</span>
          ) : (
            <span>{vendor.contactPhone}</span>
          )}
        </li>
        <li>
          <span className={styles.term}>Payment terms</span>
          <span>{formatPaymentTerms(vendor.paymentTerms)}</span>
        </li>
        {vendor.deactivatedAt !== null && (
          <li>
            <span className={styles.term}>Inactive since</span>
            <span>{formatDate(vendor.deactivatedAt)}</span>
          </li>
        )}
      </ul>
    </>
  );
}
