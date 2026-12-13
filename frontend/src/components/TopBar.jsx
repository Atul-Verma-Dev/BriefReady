import { useEffect, useRef, useState } from "react";
import {
  ArrowLeftRight,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  LogIn,
  LogOut,
  Menu,
  Search,
  UserRound,
} from "lucide-react";
import Avatar from "./ui/Avatar";
import { useAuth } from "./AuthProvider";
import { cn } from "../lib/utils";

export default function TopBar({ search = "", onSearch, onMenu, onBell, attentionCount = 0 }) {
  const inputRef = useRef(null);
  const menuRef = useRef(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const { email, name, signOut, switchAccount, openAuth } = useAuth();

  useEffect(() => {
    function onKeyDown(event) {
      const isMeta = event.metaKey || event.ctrlKey;
      if (isMeta && event.key.toLowerCase() === "k") {
        event.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!menuOpen) return undefined;
    function onPointerDown(event) {
      if (menuRef.current && !menuRef.current.contains(event.target)) setMenuOpen(false);
    }
    function onKeyDown(event) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  async function handleSwitch() {
    setMenuOpen(false);
    await switchAccount();
  }

  async function handleSignOut() {
    setMenuOpen(false);
    await signOut();
  }

  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.055] bg-ink-950/70 backdrop-blur-2xl">
      <div className="flex h-[68px] items-center gap-3 px-4 sm:px-6 xl:px-8">
        <button
          type="button"
          onClick={onMenu}
          className="icon-btn lg:hidden"
          aria-label="Open navigation"
        >
          <Menu className="h-4 w-4" />
        </button>

        <div className="hidden items-center gap-1.5 text-[11.5px] sm:flex">
          <span className="text-ink-400">Workspace</span>
          <ChevronRight className="h-3 w-3 text-ink-600" />
          <span className="font-medium text-ink-100">Overview</span>
        </div>

        <div className="ml-auto flex items-center gap-2 sm:gap-2.5">
          <div className="relative hidden w-[250px] md:block">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400"
              aria-hidden="true"
            />
            <input
              ref={inputRef}
              value={search}
              onChange={(event) => onSearch?.(event.target.value)}
              placeholder="Search briefs, clients…"
              aria-label="Search briefs"
              className="field h-9 rounded-[10px] pl-9 pr-12 text-[12px]"
            />
            <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md border border-white/[0.08] bg-white/[0.04] px-1.5 py-0.5 font-mono text-[9px] text-ink-400">
              ⌘K
            </kbd>
          </div>

          <span className="hidden items-center gap-1.5 rounded-full border border-accent-lime/15 bg-accent-lime/[0.05] px-2.5 py-1.5 text-[10px] font-medium text-accent-lime/90 sm:inline-flex">
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent-lime opacity-60" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-accent-lime" />
            </span>
            Live sync
          </span>

          <button
            type="button"
            onClick={onBell}
            className="icon-btn relative"
            title="Open briefs"
            aria-label={`Open briefs, jump to the pipeline${attentionCount ? `, ${attentionCount} drafting or pending` : ""}`}
          >
            <ClipboardList className="h-4 w-4" />
            {attentionCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full border border-ink-950 bg-accent-rose px-1 text-[8.5px] font-bold text-ink-950">
                {attentionCount}
              </span>
            )}
          </button>

          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              className={cn(
                "flex items-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.03] p-1 pr-2 transition hover:border-white/[0.14] hover:bg-white/[0.055]",
                menuOpen && "border-white/[0.14] bg-white/[0.055]"
              )}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label={email ? `Account menu: ${email}` : "Account menu"}
            >
              <Avatar name={name || email || "Guest User"} size="xs" />
              <span className="hidden max-w-[130px] truncate text-[11.5px] font-medium text-ink-200 xl:block">
                {name || (email ? email.split("@")[0] : "Save & Sync")}
              </span>
              <ChevronDown
                className={cn(
                  "hidden h-3 w-3 text-ink-400 transition-transform xl:block",
                  menuOpen && "rotate-180"
                )}
              />
            </button>

            {menuOpen && (
              <div
                role="menu"
                aria-label="Account"
                className="absolute right-0 top-[calc(100%+8px)] z-50 w-[248px] overflow-hidden rounded-2xl border border-white/[0.12] bg-ink-950/[0.98] p-1.5 shadow-[0_30px_80px_-24px_rgba(0,0,0,0.98)] backdrop-blur-2xl"
              >
                <div className="flex items-center gap-2.5 rounded-xl px-2.5 py-2.5">
                  <Avatar name={name || email || "Guest User"} size="sm" />
                  <div className="min-w-0">
                    <p className="truncate text-[12px] font-medium text-white">
                      {name || (email ? email.split("@")[0] : "Guest session")}
                    </p>
                    <p className="mt-0.5 truncate text-[10.5px] text-ink-400">
                      {email || "Not saved yet"}
                    </p>
                  </div>
                </div>

                <div className="my-1 h-px bg-white/[0.06]" />

                {email ? (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleSwitch}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[12px] font-medium text-ink-200 transition hover:bg-white/[0.055] hover:text-white"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5 text-ink-400" />
                      Switch Account
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleSignOut}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[12px] font-medium text-ink-200 transition hover:bg-accent-rose/[0.08] hover:text-accent-rose"
                    >
                      <LogOut className="h-3.5 w-3.5 text-ink-400" />
                      Sign Out
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        openAuth();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[12px] font-medium text-ink-200 transition hover:bg-white/[0.055] hover:text-white"
                    >
                      <LogIn className="h-3.5 w-3.5 text-ink-400" />
                      Sign in
                    </button>

                    <p className="flex items-start gap-1.5 px-2.5 pb-1 pt-2 text-[10px] leading-relaxed text-ink-500">
                      <UserRound className="mt-px h-3 w-3 shrink-0" />
                      This workspace is a guest session. Sign in to claim it with an email.
                    </p>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="px-4 pb-3 md:hidden">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-400" />
          <input
            value={search}
            onChange={(event) => onSearch?.(event.target.value)}
            placeholder="Search briefs, clients…"
            aria-label="Search briefs"
            className="field h-9 rounded-[10px] pl-9 text-[12px]"
          />
        </div>
      </div>
    </header>
  );
}
