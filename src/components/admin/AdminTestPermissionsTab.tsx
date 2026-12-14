import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Layers,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  ModulePermissions,
  TestModuleKey,
  UserAccount,
} from '../../types/scoring';
import { dataStore } from '../../lib/data-store';

const TEST_MODULES: Array<{
  key: TestModuleKey;
  label: string;
  shortLabel: string;
  subtitle: string;
  onTrackClass: string;
  onDotClass: string;
  badgeClass: string;
}> = [
  {
    key: 'green_test',
    label: 'Green Test',
    shortLabel: 'Green',
    subtitle: 'Focus',
    onTrackClass: 'bg-emerald-600 border-emerald-600',
    onDotClass: 'bg-emerald-500',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
  {
    key: 'red_test',
    label: 'Red Test',
    shortLabel: 'Red',
    subtitle: 'Improv',
    onTrackClass: 'bg-red-600 border-red-600',
    onDotClass: 'bg-red-500',
    badgeClass: 'border-red-200 bg-red-50 text-red-800',
  },
  {
    key: 'blue_test',
    label: 'Blue Test',
    shortLabel: 'Blue',
    subtitle: 'Observe',
    onTrackClass: 'bg-sky-600 border-sky-600',
    onDotClass: 'bg-sky-500',
    badgeClass: 'border-sky-200 bg-sky-50 text-sky-800',
  },
];

export const AdminTestPermissionsTab: React.FC = () => {
  const [accounts, setAccounts] = useState<UserAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'teacher' | 'admin'>(
    'all'
  );
  const [savingIds, setSavingIds] = useState<Record<string, boolean>>({});
  const [isPreviewFallback, setIsPreviewFallback] = useState<boolean>(() =>
    dataStore.isTeacherPermissionsPreviewMode()
  );

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const list = await dataStore.listAccounts();
      setAccounts(list);
      setIsPreviewFallback(dataStore.isTeacherPermissionsPreviewMode());
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to load staff accounts.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  const teachers = useMemo(
    () => accounts.filter((a) => a.role === 'teacher'),
    [accounts]
  );
  const admins = useMemo(
    () => accounts.filter((a) => a.role === 'admin'),
    [accounts]
  );

  const summary = useMemo(() => {
    const totalTeachers = teachers.length;
    const greenCount = teachers.filter(
      (t) => t.modulePermissions?.green_test === true
    ).length;
    const redCount = teachers.filter(
      (t) => t.modulePermissions?.red_test === true
    ).length;
    const blueCount = teachers.filter(
      (t) => t.modulePermissions?.blue_test === true
    ).length;
    const anyEnabledCount = teachers.filter(
      (t) =>
        t.modulePermissions?.green_test === true ||
        t.modulePermissions?.red_test === true ||
        t.modulePermissions?.blue_test === true
    ).length;
    return {
      totalTeachers,
      greenCount,
      redCount,
      blueCount,
      anyEnabledCount,
    };
  }, [teachers]);

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return accounts.filter((acc) => {
      if (roleFilter !== 'all' && acc.role !== roleFilter) return false;
      if (!q) return true;
      return (
        acc.name.toLowerCase().includes(q) ||
        acc.username.toLowerCase().includes(q)
      );
    });
  }, [accounts, roleFilter, searchQuery]);

  const applyPermissionUpdate = async (
    teacher: UserAccount,
    patch: Partial<ModulePermissions>,
    feedbackLabel: string
  ) => {
    if (teacher.role === 'admin' || savingIds[teacher.id]) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setSavingIds((prev) => ({ ...prev, [teacher.id]: true }));
    try {
      const updated = await dataStore.updateModulePermissions(
        teacher.id,
        patch
      );
      setAccounts((prev) =>
        prev.map((acc) =>
          acc.id === teacher.id
            ? {
                ...acc,
                modulePermissions: updated.modulePermissions,
              }
            : acc
        )
      );
      setIsPreviewFallback(dataStore.isTeacherPermissionsPreviewMode());
      setSuccessMsg(`${feedbackLabel} for ${teacher.name}.`);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to update teacher test permissions.'
      );
    } finally {
      setSavingIds((prev) => {
        const next = { ...prev };
        delete next[teacher.id];
        return next;
      });
    }
  };

  return (
    <div className="space-y-3" data-testid="admin-permissions-tab">
      {/* Preview Mode Banner */}
      {isPreviewFallback && (
        <div
          role="status"
          data-testid="permissions-preview-banner"
          className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
        >
          <Layers className="w-4 h-4 text-amber-700 shrink-0" />
          <span>
            <strong>
              Preview mode: changes saved locally until backend deploy
            </strong>{' '}
            — Teacher module toggles persist in this browser until the updated
            backend Edge Function is deployed.
          </span>
        </div>
      )}

      {/* Header + Summary Counters */}
      <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
        <div className="min-h-10 px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-red-700 shrink-0" />
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Teacher Test Permissions (Phân quyền Teacher)
              </h2>
              <p className="text-[11px] text-slate-500">
                Grant or revoke access to Green, Red, and Blue tests per teacher
                account
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void loadAccounts()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-50 text-xs font-semibold text-slate-700 transition-colors"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
            />
            <span>Refresh</span>
          </button>
        </div>

        {/* KPI Counters */}
        <div className="p-4 grid grid-cols-2 sm:grid-cols-4 gap-2.5 border-b border-slate-100 bg-slate-50/50">
          <div className="rounded-lg border border-slate-200/80 bg-white px-3 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Teachers Enabled
            </div>
            <div className="font-mono text-sm font-bold text-slate-900 tabular-nums mt-0.5">
              {summary.anyEnabledCount} / {summary.totalTeachers}
            </div>
          </div>
          <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/40 px-3 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700">
              Green Test
            </div>
            <div className="font-mono text-sm font-bold text-emerald-900 tabular-nums mt-0.5">
              {summary.greenCount} / {summary.totalTeachers}
            </div>
          </div>
          <div className="rounded-lg border border-red-200/80 bg-red-50/40 px-3 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-red-700">
              Red Test
            </div>
            <div className="font-mono text-sm font-bold text-red-900 tabular-nums mt-0.5">
              {summary.redCount} / {summary.totalTeachers}
            </div>
          </div>
          <div className="rounded-lg border border-sky-200/80 bg-sky-50/40 px-3 py-2">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-700">
              Blue Test
            </div>
            <div className="font-mono text-sm font-bold text-sky-900 tabular-nums mt-0.5">
              {summary.blueCount} / {summary.totalTeachers}
            </div>
          </div>
        </div>

        {/* Search + Role Filter + Alerts */}
        <div className="p-4 space-y-3 border-b border-slate-100">
          {errorMsg && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
            >
              <AlertCircle className="w-3.5 h-3.5 text-red-700 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
          {successMsg && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                aria-label="Search accounts by name or username"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search teacher or admin by name / username..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-red-700"
              />
            </div>

            <div
              role="group"
              aria-label="Filter permissions by role"
              className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200"
            >
              {(
                [
                  { id: 'all', label: `All (${accounts.length})` },
                  { id: 'teacher', label: `Teachers (${teachers.length})` },
                  { id: 'admin', label: `Admins (${admins.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={roleFilter === tab.id}
                  onClick={() => setRoleFilter(tab.id)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    roleFilter === tab.id
                      ? 'bg-white text-red-800 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Permissions Matrix Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-2.5 whitespace-nowrap">Account</th>
                <th className="px-3 py-2.5 whitespace-nowrap">Role</th>
                <th className="px-3 py-2.5 text-center whitespace-nowrap">
                  Green Test
                </th>
                <th className="px-3 py-2.5 text-center whitespace-nowrap">
                  Red Test
                </th>
                <th className="px-3 py-2.5 text-center whitespace-nowrap">
                  Blue Test
                </th>
                <th className="px-4 py-2.5 text-right whitespace-nowrap">
                  Quick Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading && accounts.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="py-8 px-4 text-center text-xs text-slate-400"
                  >
                    Loading staff accounts...
                  </td>
                </tr>
              ) : filteredAccounts.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="py-8 px-4 text-center text-xs text-slate-400"
                  >
                    No accounts match your filter.
                  </td>
                </tr>
              ) : (
                filteredAccounts.map((acc) => {
                  const isAdmin = acc.role === 'admin';
                  const isSaving = savingIds[acc.id] === true;
                  const allOn =
                    acc.modulePermissions?.green_test === true &&
                    acc.modulePermissions?.red_test === true &&
                    acc.modulePermissions?.blue_test === true;
                  const allOff =
                    acc.modulePermissions?.green_test !== true &&
                    acc.modulePermissions?.red_test !== true &&
                    acc.modulePermissions?.blue_test !== true;

                  return (
                    <tr
                      key={acc.id}
                      data-testid={`perm-row-${acc.username}`}
                      className="hover:bg-slate-50/70 transition-colors"
                    >
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-semibold text-slate-900">
                          {acc.name}
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="font-mono text-[11px] text-slate-500">
                            @{acc.username}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.2 text-[10px] font-semibold ${
                              acc.status === 'active'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {acc.status === 'active' ? 'Active' : 'Inactive'}
                          </span>
                        </div>
                      </td>

                      <td className="px-3 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold ${
                            isAdmin ? 'text-red-800' : 'text-slate-700'
                          }`}
                        >
                          {isAdmin ? (
                            <Shield className="w-3.5 h-3.5 text-red-700" />
                          ) : (
                            <UserCheck className="w-3.5 h-3.5 text-slate-400" />
                          )}
                          <span>{acc.role}</span>
                        </span>
                      </td>

                      {TEST_MODULES.map((mod) => {
                        const enabled =
                          isAdmin || acc.modulePermissions?.[mod.key] === true;
                        return (
                          <td
                            key={mod.key}
                            className="px-3 py-3 text-center whitespace-nowrap"
                          >
                            {isAdmin ? (
                              <span
                                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${mod.badgeClass}`}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${mod.onDotClass}`}
                                />
                                <span>Full Access</span>
                              </span>
                            ) : (
                              <button
                                type="button"
                                role="switch"
                                aria-checked={enabled}
                                aria-label={`${mod.label} for ${acc.username}`}
                                disabled={isSaving}
                                onClick={() =>
                                  void applyPermissionUpdate(
                                    acc,
                                    { [mod.key]: !enabled },
                                    `${!enabled ? 'Enabled' : 'Disabled'} ${mod.label}`
                                  )
                                }
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                                  enabled
                                    ? `${mod.badgeClass}`
                                    : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100'
                                }`}
                              >
                                <span
                                  className={`relative inline-flex h-3.5 w-6 items-center rounded-full border transition-colors ${
                                    enabled
                                      ? mod.onTrackClass
                                      : 'bg-slate-200 border-slate-300'
                                  }`}
                                >
                                  <span
                                    className={`inline-block h-2.5 w-2.5 rounded-full bg-white shadow-xs transition-transform ${
                                      enabled
                                        ? 'translate-x-2.5'
                                        : 'translate-x-0.5'
                                    }`}
                                  />
                                </span>
                                <span>{enabled ? 'ON' : 'OFF'}</span>
                              </button>
                            )}
                          </td>
                        );
                      })}

                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {isAdmin ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-800">
                            <Shield className="w-3 h-3" />
                            <span>Full Access (Locked)</span>
                          </span>
                        ) : (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              disabled={isSaving || allOn}
                              onClick={() =>
                                void applyPermissionUpdate(
                                  acc,
                                  {
                                    green_test: true,
                                    red_test: true,
                                    blue_test: true,
                                  },
                                  'Enabled all tests'
                                )
                              }
                              className="px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-40 disabled:cursor-not-allowed text-[11px] font-semibold text-emerald-800 transition-colors"
                            >
                              Enable All
                            </button>
                            <button
                              type="button"
                              disabled={isSaving || allOff}
                              onClick={() =>
                                void applyPermissionUpdate(
                                  acc,
                                  {
                                    green_test: false,
                                    red_test: false,
                                    blue_test: false,
                                  },
                                  'Disabled all tests'
                                )
                              }
                              className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:border-red-200 hover:bg-red-50 hover:text-red-800 disabled:opacity-40 disabled:cursor-not-allowed text-[11px] font-semibold text-slate-600 transition-colors"
                            >
                              Disable All
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
