import type { VendorStatus, VendorStatusFilter } from '@po/contracts';
import type { BadgeTone } from '../../components/StatusBadge';

export const VENDOR_STATUS_LABELS = {
  ACTIVE: 'Active',
  INACTIVE: 'Inactive',
} as const satisfies Record<VendorStatus, string>;

export const VENDOR_FILTER_LABELS = {
  ...VENDOR_STATUS_LABELS,
  ALL: 'All',
} as const satisfies Record<VendorStatusFilter, string>;

/** The status pill's colour; its words always say the status. */
export const VENDOR_STATUS_TONES = {
  ACTIVE: 'success',
  INACTIVE: 'neutral',
} as const satisfies Record<VendorStatus, BadgeTone>;
