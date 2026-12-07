import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, LogOut } from 'lucide-react';
import { UserAccount, WorkspaceRole } from '../types/scoring';
import { SyncBackendMode } from '../lib/data-store';

interface TopbarProps {
  currentUser: UserAccount;
  workspace: WorkspaceRole;
  onSelectWorkspace: (workspace: WorkspaceRole) => void;
  syncMode: SyncBackendMode;
  onSignOut: () => void;
}

export const Topbar: React.FC<TopbarProps> = ({
  currentUser,
  workspace,
  onSelectWorkspace,
  syncMode,
  onSignOut,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const initials = currentUser.name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <header className="sticky top-0 z-30 h-14 border-b border-slate-200/80 bg-white/90 px-3 sm:px-5 backdrop-blur-md flex items-center justify-between gap-2 sm:gap-4 shrink-0">
      {/* Left: Brand Mark + Desktop Workspace Tabs */}
      <div className="flex items-center gap-4 md:gap-6 min-w-0">
        <div className="flex items-center gap-2 shrink-0">
          <img
            src="/logo.png"
            alt="Chunks Offline"
            className="h-8 w-auto max-w-[7.5rem] rounded-md object-contain object-left shadow-sm ring-1 ring-black/5 shrink-0"
          />
          <span className="font-display text-sm font-semibold text-slate-900 whitespace-nowrap">
            Chunks Offline
          </span>
        </div>

        {/* Role Workspace Tabs (desktop >= md; on < md rendered in bottom nav bar) */}
        <nav
          aria-label="Workspace selector"
          className="hidden md:flex items-center gap-1"
        >
          {currentUser.role === 'admin' && (
            <button
              type="button"
              onClick={() => onSelectWorkspace('admin')}
              className={`rounded-xl px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                workspace === 'admin'
                  ? 'bg-red-50 text-red-800'
                  : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              Admin
            </button>
          )}
          <button
            type="button"
            onClick={() => onSelectWorkspace('teacher')}
            className={`rounded-xl px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              workspace === 'teacher'
                ? 'bg-red-50 text-red-800'
                : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            Teacher
          </button>
        </nav>
      </div>

      {/* Right: Sync Status Pill + Account Dropdown */}
      <div className="flex items-center gap-2 shrink-0">
        <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[10px] font-bold uppercase text-slate-600 whitespace-nowrap">
          {syncMode === 'supabase' ? 'Supabase' : 'Local only'}
        </span>

        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            className="h-8 inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <span className="h-5 w-5 rounded-md bg-red-50 text-red-800 font-display text-[10px] font-bold flex items-center justify-center">
              {initials}
            </span>
            <span className="hidden sm:inline max-w-[120px] truncate">
              {currentUser.name}
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="absolute right-0 mt-1.5 w-60 rounded-xl border border-slate-200 bg-white shadow-lg py-1.5 z-40"
            >
              <div className="px-3.5 py-2.5 border-b border-slate-100 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 truncate">
                    {currentUser.name}
                  </span>
                  <span className="rounded-md bg-red-50 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-red-800">
                    {currentUser.role}
                  </span>
                </div>
                <div className="font-mono text-[11px] text-slate-500 truncate">
                  {currentUser.username}
                </div>
              </div>

              <div className="p-1.5">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onSignOut();
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-red-700 hover:bg-red-50 transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
