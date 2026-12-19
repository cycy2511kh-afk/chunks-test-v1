import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  Power,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  UserCheck,
  X,
} from 'lucide-react';
import {
  OBSERVE_CANVAS_METRIC_ITEMS,
  useObserveCanvasMetricsConfig,
} from '../lib/observe-metrics-config';
import {
  ModulePermissions,
  TestModuleKey,
  UserAccount,
  UserRole,
} from '../types/scoring';
import {
  CreateAccountInput,
  normalizeUsername,
  USERNAME_REGEX,
} from '../lib/data-store';

const MODULE_TOGGLES: Array<{
  key: TestModuleKey;
  label: string;
  activeClass: string;
  dotClass: string;
}> = [
  {
    key: 'green_test',
    label: 'Green',
    activeClass:
      'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100',
    dotClass: 'bg-emerald-500',
  },
  {
    key: 'red_test',
    label: 'Red',
    activeClass: 'border-red-300 bg-red-50 text-red-800 hover:bg-red-100',
    dotClass: 'bg-red-500',
  },
  {
    key: 'blue_test',
    label: 'Blue',
    activeClass: 'border-sky-300 bg-sky-50 text-sky-800 hover:bg-sky-100',
    dotClass: 'bg-sky-500',
  },
];

interface AdminAccountsViewProps {
  currentUser: UserAccount;
  accounts: UserAccount[];
  accountStudentCounts: Record<string, number>;
  onCreateAccount: (
    input: CreateAccountInput
  ) => Promise<{ ok: true; account: UserAccount } | { ok: false; error: string }>;
  onToggleAccountStatus: (
    accountId: string
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  onUpdateModulePermissions: (
    accountId: string,
    permissions: Partial<ModulePermissions>
  ) => Promise<{ ok: true; account: UserAccount } | { ok: false; error: string }>;
  onResetPassword: (
    accountId: string,
    newPassword: string
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
}

export const AdminAccountsView: React.FC<AdminAccountsViewProps> = ({
  currentUser,
  accounts,
  accountStudentCounts,
  onCreateAccount,
  onToggleAccountStatus,
  onUpdateModulePermissions,
  onResetPassword,
}) => {
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('teacher');
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [savingPermIds, setSavingPermIds] = useState<Record<string, boolean>>({});

  // Reset Password modal state
  const [resetTarget, setResetTarget] = useState<UserAccount | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);
  const [isResetting, setIsResetting] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const {
    config: observeMetricsConfig,
    setMetricVisible: setObserveMetricVisible,
    resetAll: resetObserveMetrics,
  } = useObserveCanvasMetricsConfig();
  const visibleObserveMetricsCount = OBSERVE_CANVAS_METRIC_ITEMS.filter(
    (item) => observeMetricsConfig[item.key]
  ).length;

  const activeCount = accounts.filter((a) => a.status === 'active').length;
  const inactiveCount = accounts.length - activeCount;
  const teacherCount = accounts.filter((a) => a.role === 'teacher').length;
  const filteredAccounts =
    statusFilter === 'all'
      ? accounts
      : accounts.filter((a) => a.status === statusFilter);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreating) return;
    setFormError(null);
    setFormSuccess(null);

    const trimmedName = name.trim();
    const normalizedUsername = normalizeUsername(username);

    if (!trimmedName || !normalizedUsername || !password) {
      setFormError('Full name, username, and password are required.');
      return;
    }

    if (!USERNAME_REGEX.test(normalizedUsername)) {
      setFormError(
        "Username must be 3–32 characters, start with a letter or number, and contain only letters, numbers, '.', '_', or '-'."
      );
      return;
    }

    if (password.length < 6) {
      setFormError('Password must be at least 6 characters.');
      return;
    }

    setIsCreating(true);
    try {
      const res = await onCreateAccount({
        name: trimmedName,
        username: normalizedUsername,
        password,
        role,
      });
      if (!res.ok) {
        setFormError(res.error);
        return;
      }

      setName('');
      setUsername('');
      setPassword('');
      setRole('teacher');
      setFormSuccess(
        `Created ${res.account.role} account for ${res.account.name}.`
      );
    } finally {
      setIsCreating(false);
    }
  };

  const handleToggle = async (accountId: string) => {
    if (togglingId) return;
    setFormError(null);
    setFormSuccess(null);
    setTogglingId(accountId);
    try {
      const res = await onToggleAccountStatus(accountId);
      if (!res.ok) {
        setFormError(res.error);
      }
    } finally {
      setTogglingId(null);
    }
  };

  const handleToggleModulePermission = async (
    acc: UserAccount,
    key: TestModuleKey,
    label: string
  ) => {
    if (acc.role === 'admin' || savingPermIds[acc.id]) return;
    setFormError(null);
    setFormSuccess(null);
    setSavingPermIds((prev) => ({ ...prev, [acc.id]: true }));
    const nextEnabled = !(acc.modulePermissions?.[key] === true);
    try {
      const res = await onUpdateModulePermissions(acc.id, {
        [key]: nextEnabled,
      });
      if (!res.ok) {
        setFormError(res.error);
        return;
      }
      setFormSuccess(
        `${nextEnabled ? 'Enabled' : 'Disabled'} ${label} Test for ${acc.name}.`
      );
    } finally {
      setSavingPermIds((prev) => {
        const next = { ...prev };
        delete next[acc.id];
        return next;
      });
    }
  };

  const openResetModal = (acc: UserAccount) => {
    setResetTarget(acc);
    setNewPassword('');
    setResetError(null);
  };

  const closeResetModal = () => {
    if (isResetting) return;
    setResetTarget(null);
    setNewPassword('');
    setResetError(null);
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget || isResetting) return;
    setResetError(null);

    if (newPassword.length < 6) {
      setResetError('New password must be at least 6 characters.');
      return;
    }

    setIsResetting(true);
    try {
      const res = await onResetPassword(resetTarget.id, newPassword);
      if (!res.ok) {
        setResetError(res.error);
        return;
      }
      const targetName = resetTarget.name;
      setResetTarget(null);
      setNewPassword('');
      setFormSuccess(`Updated password for ${targetName}.`);
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50">
      <div className="max-w-6xl mx-auto space-y-3 px-4 py-4">
        {/* Compact Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div>
            <h1 className="font-display text-lg font-bold tracking-tight text-slate-900">
              Staff Accounts
            </h1>
            <p className="text-xs text-slate-500">
              Manage teacher and administrator access to Chunks Offline
            </p>
          </div>
          <div className="flex items-center gap-3 font-mono text-xs text-slate-500 tabular-nums">
            <span>{accounts.length} total</span>
            <span aria-hidden="true">·</span>
            <span>{activeCount} active</span>
            <span aria-hidden="true">·</span>
            <span>{teacherCount} teachers</span>
          </div>
        </div>

        {/* Create Account Panel */}
        <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
          <div className="min-h-10 px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Create Account
            </h2>
          </div>

          <form onSubmit={handleSubmit} noValidate className="p-4 space-y-3">
            {formError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
              >
                <AlertCircle className="w-3.5 h-3.5 text-red-700 shrink-0" />
                <span>{formError}</span>
              </div>
            )}
            {formSuccess && (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                <span>{formSuccess}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
              <div className="lg:col-span-3 space-y-1">
                <label
                  htmlFor="acct-name"
                  className="block text-xs font-medium text-slate-700"
                >
                  Full Name
                </label>
                <input
                  id="acct-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Marcus Lin"
                  disabled={isCreating}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-red-700"
                />
              </div>

              <div className="lg:col-span-3 space-y-1">
                <label
                  htmlFor="acct-username"
                  className="block text-xs font-medium text-slate-700"
                >
                  Username
                </label>
                <input
                  id="acct-username"
                  type="text"
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. marcus.lin"
                  disabled={isCreating}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-red-700"
                />
              </div>

              <div className="lg:col-span-2 space-y-1">
                <label
                  htmlFor="acct-password"
                  className="block text-xs font-medium text-slate-700"
                >
                  Password
                </label>
                <input
                  id="acct-password"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min 6 chars"
                  disabled={isCreating}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-red-700"
                />
              </div>

              <div className="lg:col-span-2 space-y-1">
                <label
                  htmlFor="acct-role"
                  className="block text-xs font-medium text-slate-700"
                >
                  Role
                </label>
                <select
                  id="acct-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  disabled={isCreating}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:bg-white focus:border-red-700"
                >
                  <option value="teacher">Teacher</option>
                  <option value="admin">Admin</option>
                </select>
              </div>

              <div className="lg:col-span-2">
                <button
                  type="submit"
                  disabled={isCreating}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-red-700 hover:bg-red-800 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-semibold text-white transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{isCreating ? 'Creating...' : 'Create Account'}</span>
                </button>
              </div>
            </div>
          </form>
        </section>

        {/* Accounts Table Panel */}
        <section className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
          <div className="min-h-10 px-4 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Staff Directory
              </h2>
              <span className="font-mono text-xs text-slate-400 tabular-nums">
                {filteredAccounts.length} / {accounts.length}
              </span>
            </div>
            <div
              role="group"
              aria-label="Filter accounts by status"
              className="inline-flex items-center p-0.5 bg-slate-100 rounded-xl border border-slate-200/80"
            >
              {(
                [
                  { id: 'all', label: `All (${accounts.length})` },
                  { id: 'active', label: `Active (${activeCount})` },
                  { id: 'inactive', label: `Inactive (${inactiveCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={statusFilter === tab.id}
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    statusFilter === tab.id
                      ? 'bg-red-50 text-red-800'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 px-4">Name</th>
                  <th className="py-2.5 px-3">Username</th>
                  <th className="py-2.5 px-3">Role &amp; Status</th>
                  <th className="py-2.5 px-3">Test Access (G / R / B)</th>
                  <th className="py-2.5 px-3 text-right">Students</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredAccounts.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="py-8 px-4 text-center text-xs text-slate-400"
                    >
                      No {statusFilter === 'all' ? '' : `${statusFilter} `}accounts found.
                    </td>
                  </tr>
                ) : (
                filteredAccounts.map((acc) => {
                  const isSelf = acc.id === currentUser.id;
                  const studentCount = accountStudentCounts[acc.id] ?? 0;
                  const isToggling = togglingId === acc.id;
                  const isSavingPerm = savingPermIds[acc.id] === true;

                  return (
                    <tr
                      key={acc.id}
                      className="hover:bg-slate-50/70 transition-colors"
                    >
                      <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                        <span className="inline-flex items-center gap-2">
                          <span>{acc.name}</span>
                          {isSelf && (
                            <span className="font-mono text-[10px] font-medium text-slate-400">
                              (You)
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-600 whitespace-nowrap">
                        {acc.username}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold ${
                              acc.role === 'admin'
                                ? 'text-red-800'
                                : 'text-slate-700'
                            }`}
                          >
                            {acc.role === 'admin' ? (
                              <Shield className="w-3 h-3 text-red-700" />
                            ) : (
                              <UserCheck className="w-3 h-3 text-slate-400" />
                            )}
                            <span>{acc.role}</span>
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                              acc.status === 'active'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {acc.status === 'active' ? 'Active' : 'Inactive'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {acc.role === 'admin' ? (
                          <span className="inline-flex items-center rounded-md border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-800">
                            Full Access (Admin)
                          </span>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            {MODULE_TOGGLES.map((mod) => {
                              const enabled =
                                acc.modulePermissions?.[mod.key] === true;
                              return (
                                <button
                                  key={mod.key}
                                  type="button"
                                  aria-pressed={enabled}
                                  aria-label={`Toggle ${mod.label} for ${acc.username}`}
                                  disabled={isSavingPerm}
                                  onClick={() =>
                                    void handleToggleModulePermission(
                                      acc,
                                      mod.key,
                                      mod.label
                                    )
                                  }
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                                    enabled
                                      ? mod.activeClass
                                      : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100 hover:text-slate-700'
                                  }`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                      enabled ? mod.dotClass : 'bg-slate-300'
                                    }`}
                                  />
                                  <span>{mod.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                        {studentCount}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {isSelf ? (
                            <span className="text-[11px] text-slate-400 mr-1">
                              Current session
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={isToggling}
                              onClick={() => void handleToggle(acc.id)}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                                acc.status === 'active'
                                  ? 'border-slate-200 bg-white text-slate-700 hover:border-red-200 hover:bg-red-50 hover:text-red-800'
                                  : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              }`}
                            >
                              <Power className="w-3 h-3" />
                              <span>
                                {acc.status === 'active'
                                  ? 'Set Inactive'
                                  : 'Set Active'}
                              </span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openResetModal(acc)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900 text-[11px] font-semibold transition-colors"
                          >
                            <KeyRound className="w-3 h-3 text-slate-500" />
                            <span>Reset Password</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                }))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Observe Canvas Metrics Visibility Settings */}
        <section
          data-testid="admin-observe-metrics-settings"
          aria-label="Observe Canvas Metrics Settings"
          className="rounded-xl border border-slate-200/70 bg-white overflow-hidden"
        >
          <div className="min-h-10 px-4 py-2.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <SlidersHorizontal className="w-4 h-4 text-red-700 shrink-0" />
              <div className="min-w-0">
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Observe Canvas Metrics
                </h2>
                <p className="text-[11px] text-slate-500">
                  Control which live metric chips are displayed inside student
                  cards during Observe &amp; Test sessions.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                {visibleObserveMetricsCount}/{OBSERVE_CANVAS_METRIC_ITEMS.length}{' '}
                visible
              </span>
              {visibleObserveMetricsCount <
                OBSERVE_CANVAS_METRIC_ITEMS.length && (
                <button
                  type="button"
                  data-testid="admin-observe-metrics-reset"
                  onClick={resetObserveMetrics}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Show all / Reset</span>
                </button>
              )}
            </div>
          </div>

          <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {OBSERVE_CANVAS_METRIC_ITEMS.map((item) => {
              const enabled = observeMetricsConfig[item.key];
              return (
                <div
                  key={item.key}
                  className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition-colors ${
                    enabled
                      ? 'border-slate-200/80 bg-white'
                      : 'border-slate-200/60 bg-slate-50/70'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-display text-xs font-semibold text-slate-900">
                        {item.label}
                      </span>
                      <span
                        className={`font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                          enabled
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-200/70 text-slate-500'
                        }`}
                      >
                        {enabled ? 'Shown' : 'Hidden'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                      {item.description}
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    aria-label={`Toggle ${item.label} in Observe canvas`}
                    data-testid={`admin-observe-metric-toggle-${item.key}`}
                    onClick={() => setObserveMetricVisible(item.key, !enabled)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold shrink-0 transition-colors ${
                      enabled
                        ? 'border-red-200 bg-red-50 text-red-800 hover:bg-red-100'
                        : 'border-slate-200 bg-white text-slate-500 hover:text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    {enabled ? (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        <span>Visible</span>
                      </>
                    ) : (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        <span>Hidden</span>
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Reset Password Modal */}
      {resetTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-password-title"
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={closeResetModal}
        >
          <div
            className="w-full max-w-sm rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2
                  id="reset-password-title"
                  className="font-display text-sm font-semibold text-slate-900 truncate"
                >
                  Reset Password
                </h2>
                <p className="text-[11px] text-slate-500 truncate">
                  {resetTarget.name} ({resetTarget.username})
                </p>
              </div>
              <button
                type="button"
                onClick={closeResetModal}
                aria-label="Close"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleResetSubmit}
              noValidate
              className="p-4 space-y-3"
            >
              {resetError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
                >
                  <AlertCircle className="w-3.5 h-3.5 text-red-700 shrink-0" />
                  <span>{resetError}</span>
                </div>
              )}

              <div className="space-y-1">
                <label
                  htmlFor="reset-password-input"
                  className="block text-xs font-medium text-slate-700"
                >
                  New Password
                </label>
                <input
                  id="reset-password-input"
                  type="password"
                  autoComplete="new-password"
                  autoFocus
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Min 6 chars"
                  disabled={isResetting}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-red-700"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isResetting}
                  onClick={closeResetModal}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isResetting}
                  className="px-3.5 py-1.5 rounded-lg bg-red-700 hover:bg-red-800 disabled:opacity-50 text-xs font-semibold text-white"
                >
                  {isResetting ? 'Saving...' : 'Save Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
