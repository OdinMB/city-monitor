/**
 * The owner's admin page at /admin (.context/owner-alerts.md, "Admin page"):
 * the alerts with mark-seen, how each alert kind pushes to the owner's phone
 * and desktop through ntfy, today's push count, the last failed push and a
 * test push. Not linked from anywhere and not indexed; the server refuses
 * every call without the admin key, which is asked for once and kept in this
 * browser. English only: its one reader is the owner.
 */
import { useState, type FormEvent } from 'react';
import { Helmet } from 'react-helmet-async';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PageShell } from '../components/layout/PageShell.js';
import {
  AdminAuthError, adminApi, loadAdminKey, saveAdminKey,
  type AdminAlert, type AdminKindSetting, type AdminPushStatus, type AlertSeverity, type PushPriority,
} from '../lib/admin-api.js';

const PRIORITIES: Array<{ value: PushPriority; label: string }> = [
  { value: 1, label: '1 · silent, under "Other"' },
  { value: 2, label: '2 · silent' },
  { value: 3, label: '3 · default sound' },
  { value: 4, label: '4 · long vibration, pop-over' },
  { value: 5, label: '5 · urgent, vibration bursts' },
];

const SEVERITY_CLASS: Record<AlertSeverity, string> = {
  critical: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300',
  warning: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
  info: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300',
};

type Tab = 'alerts' | 'settings';
const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'alerts', label: 'Alerts' },
  { id: 'settings', label: 'Settings' },
];

const CARD = 'rounded-xl border border-gray-200 dark:border-gray-800';
const BUTTON = 'rounded-md border border-gray-300 dark:border-gray-700 px-3 py-1.5 text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-800 disabled:opacity-50';

function when(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function Badge({ severity }: { severity: AlertSeverity }) {
  return <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${SEVERITY_CLASS[severity]}`}>{severity}</span>;
}

function KeyForm({ onKey, error }: { onKey: (key: string) => void; error: string | null }) {
  const [value, setValue] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (value.trim()) onKey(value.trim());
  };
  return (
    <form onSubmit={submit} className={`${CARD} p-4 space-y-3`}>
      <label htmlFor="admin-key" className="block text-sm font-medium">Admin key</label>
      <input
        id="admin-key"
        type="password"
        autoComplete="current-password"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        className="w-full rounded-md border border-gray-300 dark:border-gray-700 bg-transparent px-3 py-2 text-sm"
      />
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <p className="text-xs text-muted">The ADMIN_KEY set on the API service. It stays in this browser.</p>
      <button type="submit" className={BUTTON}>Open</button>
    </form>
  );
}

function PushStatusCard({ push, adminKey }: { push: AdminPushStatus; adminKey: string }) {
  const queryClient = useQueryClient();
  const test = useMutation({
    mutationFn: () => adminApi.sendTest(adminKey),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['admin-overview'] }),
  });
  const result = test.data;
  return (
    <section className={`${CARD} p-4`} aria-labelledby="push-heading">
      <h2 id="push-heading" className="font-semibold mb-2">Push (ntfy)</h2>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted">Status</dt>
        <dd>{push.configured ? 'Configured' : 'Not configured: set NTFY_TOPIC (and NTFY_TOKEN) on the API service.'}</dd>
        <dt className="text-muted">Today (UTC)</dt>
        <dd>{push.cap.sent} of {push.cap.limit} pushes</dd>
        <dt className="text-muted">Last failure</dt>
        <dd>{push.lastFailure ? `${push.lastFailure.reason}, ${when(push.lastFailure.at)}` : 'None in the last 7 days'}</dd>
      </dl>
      <div className="mt-3 flex items-center gap-3">
        <button type="button" className={BUTTON} disabled={!push.configured || test.isPending} onClick={() => test.mutate()}>
          {test.isPending ? 'Sending…' : 'Send test'}
        </button>
        {result && (
          <span role="status" className="text-sm">
            {result.ok ? 'Sent. It should arrive within seconds.' : `Failed: ${result.reason}`}
          </span>
        )}
        {test.isError && <span role="status" className="text-sm text-red-600 dark:text-red-400">The test could not be sent.</span>}
      </div>
    </section>
  );
}

function KindRow({ item, adminKey }: { item: AdminKindSetting; adminKey: string }) {
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (next: { enabled: boolean; priority: PushPriority }) => adminApi.updateKind(adminKey, item.kind, next.enabled, next.priority),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['admin-overview'] }),
  });
  return (
    <li className="flex flex-wrap items-start gap-4 px-4 py-3">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">{item.label}</span>
          <Badge severity={item.severity} />
          {item.isDefault && <span className="text-xs text-muted">default</span>}
        </div>
        <p className="mt-1 text-sm text-muted">{item.description}</p>
        {save.isError && <p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">Could not save the change.</p>}
      </div>
      <div className="flex items-center gap-3">
        <select
          value={item.priority}
          disabled={save.isPending}
          aria-label={`Loudness for ${item.label}`}
          onChange={(e) => save.mutate({ enabled: item.enabled, priority: Number(e.target.value) as PushPriority })}
          className="rounded-md border border-gray-300 dark:border-gray-700 bg-transparent px-2 py-1 text-sm"
        >
          {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
        </select>
        <label className="inline-flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={item.enabled}
            disabled={save.isPending}
            onChange={(e) => save.mutate({ enabled: e.target.checked, priority: item.priority })}
          />
          Push
        </label>
      </div>
    </li>
  );
}

function MarkAllSeen({ adminKey }: { adminKey: string }) {
  const queryClient = useQueryClient();
  const all = useMutation({
    mutationFn: () => adminApi.markAllSeen(adminKey),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['admin-overview'] }),
  });
  return (
    <div className="flex items-center gap-3">
      <button type="button" className={BUTTON} disabled={all.isPending} onClick={() => all.mutate()}>
        {all.isPending ? 'Marking…' : 'Mark all as seen'}
      </button>
      {all.isError && <span role="alert" className="text-sm text-red-600 dark:text-red-400">Could not mark them seen.</span>}
    </div>
  );
}

function AlertRow({ alert, adminKey }: { alert: AdminAlert; adminKey: string }) {
  const queryClient = useQueryClient();
  const seen = useMutation({
    mutationFn: () => adminApi.markSeen(adminKey, alert.id),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['admin-overview'] }),
  });
  return (
    <li className={`px-4 py-3 ${alert.seenAt ? 'opacity-60' : ''}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge severity={alert.severity} />
        <span className="text-sm font-medium">{alert.title}</span>
        {alert.count > 1 && <span className="text-xs text-muted">×{alert.count}</span>}
      </div>
      <p className="mt-1 text-sm text-muted">{alert.message}</p>
      <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-muted">
        <span>Last {when(alert.lastOccurredAt)}</span>
        {alert.count > 1 && <span>first {when(alert.firstOccurredAt)}</span>}
        <span>{alert.pushedAt ? `pushed ${when(alert.pushedAt)}` : 'not pushed'}</span>
        {alert.seenAt ? (
          <span>seen</span>
        ) : (
          <button type="button" className="underline disabled:opacity-50" disabled={seen.isPending} onClick={() => seen.mutate()}>
            Mark seen
          </button>
        )}
      </div>
    </li>
  );
}

export function AdminPage() {
  const [adminKey, setAdminKey] = useState<string | null>(() => loadAdminKey());
  const overview = useQuery({
    queryKey: ['admin-overview', adminKey],
    queryFn: () => adminApi.overview(adminKey!),
    enabled: adminKey !== null,
    retry: (count, err) => !(err instanceof AdminAuthError) && count < 2,
    refetchInterval: 60_000,
  });

  const authError = overview.error instanceof AdminAuthError ? overview.error : null;
  const chooseKey = (key: string | null) => {
    saveAdminKey(key);
    setAdminKey(key);
  };

  const unseen = overview.data?.alerts.filter((a) => !a.seenAt).length ?? 0;

  // The tab lives in the URL (?tab=settings), so a reload or a bookmark keeps it
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'settings' ? 'settings' : 'alerts';
  const chooseTab = (next: Tab) => setParams(next === 'alerts' ? {} : { tab: next }, { replace: true });

  return (
    <PageShell>
      <Helmet>
        <title>Admin — City Monitor</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold tracking-tight">Admin</h1>
          {adminKey && !authError && (
            <button type="button" className="text-sm underline" onClick={() => chooseKey(null)}>Forget key</button>
          )}
        </header>

        {(!adminKey || authError) && (
          <KeyForm onKey={chooseKey}error={authError ? authError.message : null} />
        )}

        {adminKey && !authError && overview.isPending && <p className="text-sm text-muted">Loading…</p>}
        {adminKey && !authError && overview.isError && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">The admin API is unavailable (database down?). It retries every minute.</p>
        )}

        {adminKey && overview.data && (
          <>
            <div role="tablist" aria-label="Admin views" className="flex gap-1 border-b border-gray-200 dark:border-gray-800">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  id={`tab-${t.id}`}
                  aria-selected={tab === t.id}
                  aria-controls={`panel-${t.id}`}
                  onClick={() => chooseTab(t.id)}
                  className={`-mb-px inline-flex gap-1 border-b-2 px-3 py-2 text-sm font-medium ${tab === t.id ? 'border-current' : 'border-transparent text-muted hover:text-current'}`}
                >
                  <span>{t.label}</span>{t.id === 'alerts' && unseen > 0 && <span className="text-muted font-normal">({unseen})</span>}
                </button>
              ))}
            </div>

            {tab === 'settings' && (
              <div role="tabpanel" id="panel-settings" aria-labelledby="tab-settings" className="space-y-6">
                <PushStatusCard push={overview.data.push} adminKey={adminKey} />
                <section aria-labelledby="kinds-heading">
                  <h2 id="kinds-heading" className="font-semibold mb-2">Which alerts push, and how loud</h2>
                  <ul className={`${CARD} divide-y divide-gray-100 dark:divide-gray-800`}>
                    {overview.data.kinds.map((k) => <KindRow key={k.kind} item={k} adminKey={adminKey} />)}
                  </ul>
                </section>
              </div>
            )}

            {tab === 'alerts' && (
            <section role="tabpanel" id="panel-alerts" aria-labelledby="tab-alerts">
              <h2 className="sr-only">Alerts</h2>
              <p className="text-xs text-muted mb-2">
                A problem that keeps happening pushes again once a day while it is unseen; after you mark it seen, the next occurrence pushes at once.
              </p>
              {unseen > 0 && <div className="mb-2"><MarkAllSeen adminKey={adminKey} /></div>}
              {overview.data.alerts.length === 0 ? (
                <p className="text-sm text-muted">No alerts.</p>
              ) : (
                <ul className={`${CARD} divide-y divide-gray-100 dark:divide-gray-800`}>
                  {overview.data.alerts.map((a) => <AlertRow key={a.id} alert={a} adminKey={adminKey} />)}
                </ul>
              )}
            </section>
            )}
          </>
        )}
      </div>
    </PageShell>
  );
}
