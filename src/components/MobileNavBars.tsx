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

const TEACHER_TEST_MOBILE_ITEMS: Array<{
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

interface MobileSubNavProps {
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

export const MobileSubNavBar: React.FC<MobileSubNavProps> = ({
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
  return (
    <nav
      aria-label="Mobile section navigation"
      className="lg:hidden sticky top-14 z-20 shrink-0 border-b border-slate-200/80 bg-white/95 backdrop-blur-md px-3 py-2 flex items-center gap-1.5 overflow-x-auto"
    >
      {workspace === 'admin' ? (
        <>
          <button
            type="button"
            onClick={() => onSelectAdminView('accounts')}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs transition-colors whitespace-nowrap shrink-0 ${
              adminView === 'accounts'
                ? 'bg-red-50 font-semibold text-red-800'
                : 'font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Shield
              className={`w-3.5 h-3.5 ${
                adminView === 'accounts' ? 'text-red-700' : 'text-slate-400'
              }`}
            />
            <span>Accounts</span>
            <span className="font-mono text-[10px] opacity-75 tabular-nums">
              {accountCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onSelectAdminView('narration')}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs transition-colors whitespace-nowrap shrink-0 ${
              adminView === 'narration'
                ? 'bg-red-50 font-semibold text-red-800'
                : 'font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Volume2
              className={`w-3.5 h-3.5 ${
                adminView === 'narration' ? 'text-red-700' : 'text-slate-400'
              }`}
            />
            <span>Narration &amp; Tests</span>
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            onClick={() => onSelectTeacherView('students')}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs transition-colors whitespace-nowrap shrink-0 ${
              teacherView === 'students'
                ? 'bg-red-50 font-semibold text-red-800'
                : 'font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Users
              className={`w-3.5 h-3.5 ${
                teacherView === 'students' ? 'text-red-700' : 'text-slate-400'
              }`}
            />
            <span>My Students</span>
            <span className="font-mono text-[10px] opacity-75 tabular-nums">
              {studentCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTeacherView('live')}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs transition-colors whitespace-nowrap shrink-0 ${
              teacherView === 'live'
                ? 'bg-red-50 font-semibold text-red-800'
                : 'font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Activity
              className={`w-3.5 h-3.5 ${
                teacherView === 'live' ? 'text-red-700' : 'text-slate-400'
              }`}
            />
            <span>Live Session</span>
          </button>

          {hasAnyTestModuleAccess(currentUser) && (
            <button
              type="button"
              onClick={() => onSelectTeacherView('results')}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs transition-colors whitespace-nowrap shrink-0 ${
                teacherView === 'results'
                  ? 'bg-red-50 font-semibold text-red-800'
                  : 'font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <ClipboardCheck
                className={`w-3.5 h-3.5 ${
                  teacherView === 'results' ? 'text-red-700' : 'text-slate-400'
                }`}
              />
              <span>Test Results</span>
              <span className="font-mono text-[10px] opacity-75 tabular-nums">
                {resultSessionCount}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onSelectTeacherView('analysis')}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs transition-colors whitespace-nowrap shrink-0 ${
              teacherView === 'analysis'
                ? 'bg-red-50 font-semibold text-red-800'
                : 'font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <BarChart3
              className={`w-3.5 h-3.5 ${
                teacherView === 'analysis' ? 'text-red-700' : 'text-slate-400'
              }`}
            />
            <span>Analysis</span>
            <span className="font-mono text-[10px] opacity-75 tabular-nums">
              {sessionCount}
            </span>
          </button>

          {TEACHER_TEST_MOBILE_ITEMS.filter((item) =>
            hasModuleAccess(currentUser, item.moduleKey)
          ).map((item) => (
            <button
              key={item.view}
              type="button"
              onClick={() => onSelectTeacherView(item.view)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs transition-colors whitespace-nowrap shrink-0 ${
                teacherView === item.view
                  ? 'bg-red-50 font-semibold text-red-800'
                  : 'font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span
                aria-hidden="true"
                className={`w-2 h-2 rounded-full ${item.dotClass}`}
              />
              <span>{item.label}</span>
            </button>
          ))}
        </>
      )}
    </nav>
  );
};

interface MobileBottomWorkspaceBarProps {
  currentUser: UserAccount;
  workspace: WorkspaceRole;
  onSelectWorkspace: (workspace: WorkspaceRole) => void;
}

export const MobileBottomWorkspaceBar: React.FC<MobileBottomWorkspaceBarProps> = ({
  currentUser,
  workspace,
  onSelectWorkspace,
}) => {
  return (
    <nav
      aria-label="Mobile workspace switcher"
      className="md:hidden shrink-0 border-t border-slate-200/80 bg-white px-3 py-1.5 flex items-center justify-center gap-2 z-30"
    >
      {currentUser.role === 'admin' && (
        <button
          type="button"
          onClick={() => onSelectWorkspace('admin')}
          className={`flex-1 max-w-[180px] inline-flex items-center justify-center gap-1.5 rounded-xl py-2 px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
            workspace === 'admin'
              ? 'bg-red-50 text-red-800'
              : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Shield
            className={`w-3.5 h-3.5 ${
              workspace === 'admin' ? 'text-red-700' : 'text-slate-400'
            }`}
          />
          <span>Admin</span>
        </button>
      )}
      <button
        type="button"
        onClick={() => onSelectWorkspace('teacher')}
        className={`flex-1 max-w-[180px] inline-flex items-center justify-center gap-1.5 rounded-xl py-2 px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
          workspace === 'teacher'
            ? 'bg-red-50 text-red-800'
            : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
        }`}
      >
        <Users
          className={`w-3.5 h-3.5 ${
            workspace === 'teacher' ? 'text-red-700' : 'text-slate-400'
          }`}
        />
        <span>Teacher</span>
      </button>
    </nav>
  );
};
