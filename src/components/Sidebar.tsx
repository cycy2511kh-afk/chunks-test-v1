import React from 'react';
import {
  Activity,
  BarChart3,
  ClipboardCheck,
  Shield,
  Users,
  Volume2,
} from 'lucide-react';
import {
  AdminNavView,
  TeacherNavView,
  TestModuleKey,
  UserAccount,
  WorkspaceRole,
} from '../types/scoring';
import {
  hasAnyTestModuleAccess,
  hasModuleAccess,
} from '../lib/test-catalog-preview';

const TEACHER_TEST_NAV_ITEMS: Array<{
  view: Extract<TeacherNavView, 'test_green' | 'test_red' | 'test_blue'>;
  moduleKey: TestModuleKey;
  label: string;
  dotClass: string;
}> = [
  {
    view: 'test_green',
    moduleKey: 'green_test',
    label: 'Green Test',
    dotClass: 'bg-emerald-500',
  },
  {
    view: 'test_red',
    moduleKey: 'red_test',
    label: 'Red Test',
    dotClass: 'bg-red-500',
  },
  {
    view: 'test_blue',
    moduleKey: 'blue_test',
    label: 'Blue Test',
    dotClass: 'bg-sky-500',
  },
];

interface SidebarProps {
  currentUser: UserAccount;
  workspace: WorkspaceRole;
  adminView: AdminNavView;
  teacherView: TeacherNavView;
  onSelectAdminView: (view: AdminNavView) => void;
  onSelectTeacherView: (view: TeacherNavView) => void;
  accountCount: number;
  studentCount: number;
  sessionCount: number;
  resultSessionCount?: number;
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentUser,
  workspace,
  adminView,
  teacherView,
  onSelectAdminView,
  onSelectTeacherView,
  accountCount,
  studentCount,
  sessionCount,
  resultSessionCount = 0,
}) => {
  const initials = currentUser.name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <aside className="hidden lg:flex w-60 shrink-0 border-r border-slate-200/80 bg-white p-3 flex-col select-none">
      {/* User Avatar + Sidebar Label & Subtitle */}
      <div className="flex items-center gap-3 px-2 py-2.5 mb-3 border-b border-slate-100">
        <div className="h-9 w-9 rounded-xl bg-red-50 border border-red-100 text-red-800 font-display text-xs font-bold flex items-center justify-center shrink-0">
          {initials}
        </div>
        <div className="min-w-0">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 leading-tight">
            {workspace === 'admin' ? 'ADMIN' : 'TEACHING'}
          </div>
          <div className="text-xs text-slate-500 truncate mt-0.5">
            {currentUser.name}
          </div>
        </div>
      </div>

      {/* Navigation Links */}
      {workspace === 'admin' ? (
        <nav aria-label="Admin navigation" className="space-y-1">
          <button
            type="button"
            onClick={() => onSelectAdminView('accounts')}
            className={`w-full flex items-center justify-between rounded-xl px-3 py-2.5 text-sm transition-colors whitespace-nowrap ${
              adminView === 'accounts'
                ? 'bg-red-50 font-semibold text-red-800'
                : 'font-medium text-slate-500 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Shield
                className={`w-4 h-4 shrink-0 ${
                  adminView === 'accounts' ? 'text-red-700' : 'text-slate-400'
                }`}
              />
              <span>Accounts</span>
            </span>
            <span
              className={`font-mono text-xs tabular-nums ${
                adminView === 'accounts' ? 'text-red-700' : 'text-slate-400'
              }`}
            >
              {accountCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onSelectAdminView('narration')}
            className={`w-full flex items-center justify-between rounded-xl px-3 py-2.5 text-sm transition-colors whitespace-nowrap ${
              adminView === 'narration'
                ? 'bg-red-50 font-semibold text-red-800'
                : 'font-medium text-slate-500 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Volume2
                className={`w-4 h-4 shrink-0 ${
                  adminView === 'narration' ? 'text-red-700' : 'text-slate-400'
                }`}
              />
              <span>Narration &amp; Tests</span>
            </span>
          </button>
        </nav>
      ) : (
        <nav aria-label="Teacher navigation" className="space-y-1">
          <button
            type="button"
            onClick={() => onSelectTeacherView('students')}
            className={`w-full flex items-center justify-between rounded-xl px-3 py-2.5 text-sm transition-colors whitespace-nowrap ${
              teacherView === 'students'
                ? 'bg-red-50 font-semibold text-red-800'
                : 'font-medium text-slate-500 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Users
                className={`w-4 h-4 shrink-0 ${
                  teacherView === 'students' ? 'text-red-700' : 'text-slate-400'
                }`}
              />
              <span>My Students</span>
            </span>
            <span
              className={`font-mono text-xs tabular-nums ${
                teacherView === 'students' ? 'text-red-700' : 'text-slate-400'
              }`}
            >
              {studentCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTeacherView('live')}
            className={`w-full flex items-center justify-between rounded-xl px-3 py-2.5 text-sm transition-colors whitespace-nowrap ${
              teacherView === 'live'
                ? 'bg-red-50 font-semibold text-red-800'
                : 'font-medium text-slate-500 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <Activity
                className={`w-4 h-4 shrink-0 ${
                  teacherView === 'live' ? 'text-red-700' : 'text-slate-400'
                }`}
              />
              <span>Live Session</span>
            </span>
          </button>

          {hasAnyTestModuleAccess(currentUser) && (
            <button
              type="button"
              onClick={() => onSelectTeacherView('results')}
              className={`w-full flex items-center justify-between rounded-xl px-3 py-2.5 text-sm transition-colors whitespace-nowrap ${
                teacherView === 'results'
                  ? 'bg-red-50 font-semibold text-red-800'
                  : 'font-medium text-slate-500 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <ClipboardCheck
                  className={`w-4 h-4 shrink-0 ${
                    teacherView === 'results' ? 'text-red-700' : 'text-slate-400'
                  }`}
                />
                <span>Test Results</span>
              </span>
              <span
                className={`font-mono text-xs tabular-nums ${
                  teacherView === 'results' ? 'text-red-700' : 'text-slate-400'
                }`}
              >
                {resultSessionCount}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onSelectTeacherView('analysis')}
            className={`w-full flex items-center justify-between rounded-xl px-3 py-2.5 text-sm transition-colors whitespace-nowrap ${
              teacherView === 'analysis'
                ? 'bg-red-50 font-semibold text-red-800'
                : 'font-medium text-slate-500 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <span className="flex items-center gap-2.5">
              <BarChart3
                className={`w-4 h-4 shrink-0 ${
                  teacherView === 'analysis' ? 'text-red-700' : 'text-slate-400'
                }`}
              />
              <span>Analysis</span>
            </span>
            <span
              className={`font-mono text-xs tabular-nums ${
                teacherView === 'analysis' ? 'text-red-700' : 'text-slate-400'
              }`}
            >
              {sessionCount}
            </span>
          </button>

          {TEACHER_TEST_NAV_ITEMS.filter((item) =>
            hasModuleAccess(currentUser, item.moduleKey)
          ).map((item) => (
            <button
              key={item.view}
              type="button"
              onClick={() => onSelectTeacherView(item.view)}
              className={`w-full flex items-center justify-between rounded-xl px-3 py-2.5 text-sm transition-colors whitespace-nowrap ${
                teacherView === item.view
                  ? 'bg-red-50 font-semibold text-red-800'
                  : 'font-medium text-slate-500 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className={`w-2.5 h-2.5 rounded-full shrink-0 ml-0.5 mr-1 ${item.dotClass}`}
                />
                <span>{item.label}</span>
              </span>
            </button>
          ))}
        </nav>
      )}
    </aside>
  );
};
