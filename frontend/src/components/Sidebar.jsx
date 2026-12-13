import { Link, useNavigate } from "react-router-dom";
import {
  Activity,
  Briefcase,
  House,
  LayoutGrid,
  Link2,
  LockKeyhole,
  LogIn,
  LogOut,
  Plus,
  ShieldCheck,
  X,
} from "lucide-react";
import Logo from "./ui/Logo";
import { useAuth } from "./AuthProvider";
import GlowButton from "./ui/GlowButton";
import Avatar from "./ui/Avatar";
import { cn } from "../lib/utils";
import { shortSession, sessionId } from "../lib/session";

const NAV = [
  { id: "overview", label: "Overview", icon: LayoutGrid },
  { id: "pipeline", label: "Brief pipeline", icon: Briefcase },
  { id: "links", label: "Client Q&A links", icon: Link2 },
];

export default function Sidebar({
  projects = [],
  recentProjects = [],
  mobileOpen = false,
  onClose,
  onNewBrief,
  onOverview,
  onPipeline,
  onOpenLinks,
  email,
  name,
  onOpenAuth,
}) {
  const navigate = useNavigate();
  const { signOut } = useAuth();
  // Client Q&A links are only useful while a brief is still open.
  const openLinkProjects = projects.filter(
    (project) => project.status === "drafting" || project.status === "pending_client"
  );

  function handleNav(id) {
    if (id === "overview") onOverview?.();
    if (id === "pipeline") onPipeline?.();
    if (id === "links") onOpenLinks?.();
    onClose?.();
  }

  return (
    <>
      <button
        type="button"
        aria-label="Close navigation"
        onClick={onClose}
        className={cn(
          "fixed inset-0 z-40 bg-ink-950/70 backdrop-blur-sm transition-opacity duration-300 lg:hidden",
          mobileOpen ? "opacity-100" : "pointer-events-none opacity-0"
        )}
      />

      <aside
        aria-label="Main navigation"
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-[278px] flex-col border-r border-white/[0.06] bg-ink-950/85 backdrop-blur-2xl transition-transform duration-300 ease-out lg:translate-x-0",
          mobileOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <div className="flex h-[70px] shrink-0 items-center justify-between px-5">
          <Logo to="/dashboard" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="icon-btn border-transparent bg-transparent lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-4">
          <GlowButton className="w-full" size="md" icon={Plus} onClick={onNewBrief}>
            New brief
          </GlowButton>
        </div>

        <nav className="mt-6 space-y-0.5 px-3" aria-label="Workspace">
          {NAV.map((item, index) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={cn(
                  "group flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[12.5px] font-medium transition duration-200",
                  index === 0
                    ? "border border-white/[0.07] bg-white/[0.05] text-white shadow-[inset_0_1px_0_rgba(255,255,255,.05)]"
                    : "border border-transparent text-ink-300 hover:bg-white/[0.035] hover:text-white"
                )}
              >
                <Icon
                  className={cn(
                    "h-[15px] w-[15px]",
                    index === 0 ? "text-accent-violet" : "text-ink-400 group-hover:text-ink-200"
                  )}
                />
                {item.label}
                {item.id === "links" && openLinkProjects.length > 0 && (
                  <span className="ml-auto rounded-md bg-white/[0.05] px-1.5 py-0.5 font-mono text-[9px] text-ink-300">
                    {openLinkProjects.length}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="mx-4 my-5 hairline" />

        <div className="flex shrink-0 items-center justify-between px-5 pb-2.5">
          <span className="label-caps">Recent briefs</span>
          <span className="rounded-md border border-white/[0.06] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[9.5px] text-ink-300">
            {recentProjects.length}
          </span>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-5">
          {recentProjects.length === 0 ? (
            <div className="mx-1 mt-1 rounded-xl border border-dashed border-white/[0.08] p-3.5">
              <p className="text-[11.5px] leading-relaxed text-ink-400">
                No recent briefs yet. Paste your next client message to start pricing the risk.
              </p>
            </div>
          ) : (
            recentProjects.map((project) => (
              <button
                key={project.id}
                type="button"
                onClick={() => {
                  navigate(`/workspace/${project.id}`);
                  onClose?.();
                }}
                className="group flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition hover:bg-white/[0.035]"
              >
                <Avatar name={project.client_name || project.title} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-medium text-ink-100 transition group-hover:text-white">
                    {project.client_name || "Unnamed client"}
                  </span>
                  <span className="mt-0.5 block truncate text-[10.5px] text-ink-500">
                    {project.title}
                  </span>
                </span>
                <span
                  className={cn(
                    "h-1.5 w-1.5 shrink-0 rounded-full",
                    project.status === "pending_client"
                      ? "bg-accent-amber shadow-[0_0_8px_rgba(255,190,122,.7)]"
                      : "bg-ink-500"
                  )}
                  aria-hidden="true"
                />
              </button>
            ))
          )}
        </div>

        <div className="shrink-0 border-t border-white/[0.055] p-3">
          {email ? (
            <div className="flex items-center gap-2.5 rounded-2xl border border-white/[0.06] bg-white/[0.025] p-3">
              <Avatar name={email} size="sm" glow />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[11.5px] font-medium text-white">{name || email}</p>
                <p className="mt-0.5 flex items-center gap-1 truncate text-[10px] text-accent-lime/90">
                  <span className="h-1 w-1 shrink-0 rounded-full bg-accent-lime" />
                  <span className="truncate">{name ? email : "Verified session"}</span>
                </p>
              </div>
              <ShieldCheck className="h-4 w-4 shrink-0 text-accent-lime/70" />
            </div>
          ) : (
            <div className="rounded-2xl border border-white/[0.07] bg-white/[0.025] p-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-[10px] border border-white/[0.08] bg-white/[0.04] text-ink-300">
                  <LockKeyhole className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[11.5px] font-medium text-ink-100">Guest session</p>
                  <p className="mt-0.5 font-mono text-[9.5px] tracking-[0.1em] text-ink-500">
                    {shortSession(sessionId, 10)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenAuth}
                className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg border border-accent-violet/25 bg-accent-violet/[0.07] py-1.5 text-[11px] font-medium text-accent-violet transition hover:bg-accent-violet/[0.13] hover:text-white"
              >
                <LogIn className="h-3 w-3" />
                Sign in
              </button>
            </div>
          )}
          {email && (
            <button
              type="button"
              onClick={signOut}
              className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/[0.07] bg-white/[0.02] py-1.5 text-[11px] font-medium text-ink-400 transition hover:border-accent-rose/25 hover:bg-accent-rose/[0.06] hover:text-accent-rose"
            >
              <LogOut className="h-3 w-3" />
              Sign out
            </button>
          )}
          <div className="mt-2.5 flex items-center justify-between text-[9.5px] text-ink-500">
            <Link to="/" className="inline-flex items-center gap-1 transition hover:text-white">
              <House className="h-3 w-3" />
              Website
            </Link>
            <Link
              to="/system-status"
              className="inline-flex items-center gap-1 transition hover:text-white"
            >
              <Activity className="h-3 w-3" />
              System status
            </Link>
            <span className="inline-flex items-center gap-1.5">
              <span className="status-dot bg-accent-lime/80" />
              Autosaves locally
            </span>
          </div>
        </div>
      </aside>
    </>
  );
}
