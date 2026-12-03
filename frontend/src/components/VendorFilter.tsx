import { VENDOR_NAME_MAX } from '@po/contracts';
import { useEffect, useState } from 'react';
import {
  Button,
  ComboBox,
  Input,
  Label,
  ListBox,
  ListBoxItem,
  Popover,
} from 'react-aria-components';
import { useVendor, useVendorList, type Vendor } from '../pages/vendors/queries';
import { classes } from '../styles/classes';
import { SEARCH_DEBOUNCE_MS } from './SearchField';
import css from './VendorFilter.module.css';

const styles = classes(css, 'field', 'control', 'buttons', 'icon', 'popover', 'option', 'hint');

/** The value a debounced search box settles on, `delayMs` after the last change. */
function useDebounced(value: string, delayMs: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebounced(value);
    }, delayMs);
    return () => {
      clearTimeout(timer);
    };
  }, [value, delayMs]);
  return debounced;
}

const optionName = (vendor: Vendor) =>
  vendor.status === 'INACTIVE' ? `${vendor.name} (inactive)` : vendor.name;

export interface VendorFilterProps {
  /** The vendorId the URL holds now, or undefined for every vendor. */
  vendorId: string | undefined;
  /** Called with the vendor picked, or undefined once the filter is cleared. */
  onChange: (vendorId: string | undefined) => void;
  className?: string | undefined;
}

/**
 * The vendor filter of the lists: a combo box over every vendor, active and inactive,
 * found by any part of the name. A vendorId from a link shows that vendor's name. The
 * vendors API is asked only once the box is used.
 */
export function VendorFilter({ vendorId, onChange, className }: VendorFilterProps) {
  const chosen = useVendor(vendorId);
  const chosenName = vendorId === undefined ? '' : (chosen.data?.name ?? '');
  const [text, setText] = useState(chosenName);
  const [open, setOpen] = useState(false);
  // The box follows the URL: a link, Back, or a vendor's name once it loads.
  const [shownName, setShownName] = useState(chosenName);
  if (chosenName !== shownName) {
    setShownName(chosenName);
    setText(chosenName);
  }

  const q = useDebounced(text, SEARCH_DEBOUNCE_MS).trim();
  const searching = open || (text !== '' && text !== chosenName);
  const vendors = useVendorList({ status: 'ALL', q: q === '' ? undefined : q }, searching);
  const items = searching ? (vendors.data?.items ?? []) : [];

  return (
    <ComboBox
      className={className === undefined ? styles.field : `${styles.field} ${className}`}
      inputValue={text}
      onInputChange={(value) => {
        setText(value);
        if (value === '' && vendorId !== undefined) onChange(undefined);
      }}
      value={vendorId ?? null}
      onChange={(id) => {
        const picked = items.find((v) => v.id === id);
        if (picked) {
          setText(picked.name);
          if (picked.id !== vendorId) onChange(picked.id);
        }
      }}
      onOpenChange={setOpen}
      items={items}
      allowsEmptyCollection
      menuTrigger="input"
    >
      <Label>Vendor</Label>
      <div className={styles.control}>
        <Input
          maxLength={VENDOR_NAME_MAX}
          placeholder="Every vendor"
          onBlur={() => {
            // A half-typed name doesn't stay: the box shows the filter in force.
            if (text !== chosenName) setText(chosenName);
          }}
        />
        <span className={styles.buttons}>
          {vendorId !== undefined && (
            <Button
              slot={null}
              className={styles.icon}
              aria-label="Clear vendor"
              onPress={() => {
                setText('');
                onChange(undefined);
              }}
            >
              ×
            </Button>
          )}
          <Button className={styles.icon} aria-label="Show vendors">
            ▾
          </Button>
        </span>
      </div>
      <Popover className={styles.popover}>
        <ListBox
          renderEmptyState={() => (
            <p className={styles.hint}>
              {vendors.isError
                ? "Couldn't load vendors. Try again."
                : vendors.isFetching
                  ? 'Loading vendors…'
                  : 'No vendor matches.'}
            </p>
          )}
        >
          {(item: Vendor) => (
            <ListBoxItem className={styles.option} id={item.id} textValue={optionName(item)}>
              {optionName(item)}
            </ListBoxItem>
          )}
        </ListBox>
      </Popover>
    </ComboBox>
  );
}
