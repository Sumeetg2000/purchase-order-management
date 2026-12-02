import {
  ACCESS_REQUEST_STATUS,
  ACCESS_REQUEST_STATUSES,
  type AccessRequestStatus,
  type AdminAccessRequest,
} from '@po/contracts';
import { useState } from 'react';
import { Pager } from '../../components/Pager';
import { formatShortDateTime } from '../../format/date';
import { pickOne, useListParams } from '../../hooks/useListParams';
import { useQueryStates } from '../../hooks/useQueryStates';
import { classes } from '../../styles/classes';
import controlsCss from '../../styles/controls.module.css';
import css from './admin.module.css';
import { AdminTabs } from './AdminTabs';
import { DismissDialog } from './DismissDialog';
import { useAccessRequestList } from './queries';
import { RoleDialog } from './RoleDialog';
import tableFrameCss from '../../styles/table.module.css';
import { StatusBadge, type BadgeTone } from '../../components/StatusBadge';

const styles = classes(
  css,
  'inlineFilters',
  'filter',
  'table',
  'muted',
  'message',
  'actions',
  'done',
);
const tableFrame = classes(tableFrameCss, 'frame', 'number', 'subtleLink');
const controls = classes(controlsCss, 'button');

const STATUS_LABELS: Readonly<Record<AccessRequestStatus, string>> = {
  OPEN: 'Open',
  RESOLVED: 'Resolved',
  DISMISSED: 'Dismissed',
};

/** The status pill's colour; its words always say the status. */
const STATUS_TONES: Readonly<Record<AccessRequestStatus, BadgeTone>> = {
  OPEN: 'warning',
  RESOLVED: 'success',
  DISMISSED: 'neutral',
};

type Dialog = { kind: 'assign' | 'dismiss'; request: AdminAccessRequest };

/**
 * The Access requests tab (ADR-0018): requests from users with no role, with "Assign
 * role" and "Dismiss" on open ones. Messages and notes are text, never HTML.
 */
export function AccessRequests() {
  const { params: filters, show, setPage } = useListParams({ status: ACCESS_REQUEST_STATUSES });
  const list = useAccessRequestList(filters);
  const states = useQueryStates(list, {
    loadingLabel: 'Loading access requests',
    isEmpty: (page) => page.items.length === 0,
    empty: {
      title: 'No access requests',
      description: 'Requests from users waiting for a role appear here.',
    },
  });
  const [dialog, setDialog] = useState<Dialog>();
  const [done, setDone] = useState<string>();
  const close = () => {
    setDialog(undefined);
  };
  const finished = (message: string) => {
    setDialog(undefined);
    setDone(message);
  };

  return (
    <>
      <title>Access requests · Purchase Orders</title>
      <h1>Access requests</h1>
      <AdminTabs />
      <div className={styles.inlineFilters}>
        <label className={styles.filter}>
          Status
          <select
            value={filters.status ?? ''}
            onChange={(event) => {
              show({ status: pickOne(event.target.value, ACCESS_REQUEST_STATUSES) });
            }}
          >
            <option value="">Any status</option>
            {ACCESS_REQUEST_STATUSES.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {done && (
        <p role="status" className={styles.done}>
          {done}
        </p>
      )}
      {states.view ?? (
        <>
          {states.notice}
          <div className={tableFrame.frame}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">User</th>
                  <th scope="col">Signed up</th>
                  <th scope="col">Message</th>
                  <th scope="col">Status</th>
                  <th scope="col">Last updated</th>
                  <th scope="col">Note</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {states.data.items.map((request) => (
                  <tr key={request.id}>
                    <td>
                      {request.user.name}
                      <br />
                      <span className={styles.muted}>{request.user.email}</span>
                    </td>
                    <td>{formatShortDateTime(request.user.createdAt)}</td>
                    <td className={styles.message}>{request.message}</td>
                    <td>
                      <StatusBadge tone={STATUS_TONES[request.status]}>
                        {STATUS_LABELS[request.status]}
                      </StatusBadge>
                    </td>
                    <td>{formatShortDateTime(request.updatedAt)}</td>
                    <td className={styles.message}>{request.adminNote}</td>
                    <td>
                      {request.status === ACCESS_REQUEST_STATUS.OPEN && (
                        <div className={styles.actions}>
                          <button
                            type="button"
                            className={controls.button}
                            aria-label={`Assign role to ${request.user.name}`}
                            onClick={() => {
                              setDialog({ kind: 'assign', request });
                            }}
                          >
                            Assign role
                          </button>
                          <button
                            type="button"
                            className={controls.button}
                            aria-label={`Dismiss request from ${request.user.name}`}
                            onClick={() => {
                              setDialog({ kind: 'dismiss', request });
                            }}
                          >
                            Dismiss
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager
            page={states.data.page}
            pageSize={states.data.pageSize}
            total={states.data.total}
            onPage={setPage}
          />
        </>
      )}
      {dialog?.kind === 'assign' && (
        <RoleDialog user={dialog.request.user} onDone={finished} onClose={close} />
      )}
      {dialog?.kind === 'dismiss' && (
        <DismissDialog request={dialog.request} onDone={finished} onClose={close} />
      )}
    </>
  );
}
