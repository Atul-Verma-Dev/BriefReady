import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Briefcase,
  Clock3,
  FilePlus,
  Link2,
  MessageSquare,
  MessageSquareWarning,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  WifiOff,
} from "lucide-react";
import Sidebar from "../components/Sidebar";
import TopBar from "../components/TopBar";
import NewBriefModal from "../components/NewBriefModal";
import LinksModal from "../components/LinksModal";
import EmptyStateBriefs from "../components/EmptyStateBriefs";
import Spotlight from "../components/ui/Spotlight";
import Avatar from "../components/ui/Avatar";
import StatusPill from "../components/ui/StatusPill";
import GlowButton from "../components/ui/GlowButton";
import RadialGauge from "../components/ui/RadialGauge";
import { useAuth } from "../components/AuthProvider";
import { api, connectionErrorCopy } from "../lib/api";
import { cn, timeAgo } from "../lib/utils";
import { healthBand, statusMeta } from "../lib/health";
import { shortSession, sessionId } from "../lib/session";
import {
  RECENT_BRIEFS_EVENT,
  hydrateRecentBriefs,
  readRecentBriefs,
  recentOwnerKey,
  resolveRecentBriefs,
} from "../lib/recentBriefs";
import { useAnimatedNumber } from "../hooks/useAnimatedNumber";

const FILTERS = [
  { id: "all", label: "All" },
  { id: "drafting", label: "Drafting" },
  { id: "pending_client", label: "Pending" },
  { id: "accepted", label: "Accepted" },
  { id: "declined", label: "Declined" },
];

// Pipeline order is commercial urgency, not chronology: needs-action first,
// archived last. Unknown statuses sink to the bottom instead of winning the sort.
const STATUS_PRIORITY = { drafting: 0, pending_client: 1, accepted: 2, declined: 3 };

function MetricCard({ icon: Icon, label, value, suffix = "", footer, tone, progress, index = 0 }) {
  const animated = useAnimatedNumber(value, 900);
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.05 + index * 0.06, duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
    >
      <Spotlight className="glass rounded-2xl p-[18px] transition-colors duration-300 hover:border-white/[0.13]">
        <div className="flex items-start justify-between gap-3">
          <span className={cn("flex h-9 w-9 items-center justify-center rounded-[11px] border", tone.icon)}>
            <Icon className="h-4 w-4" />
          </span>
          <span className="rounded-md border border-white/[0.06] bg-white/[0.025] px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-ink-400">
            {tone.tag}
          </span>
        </div>
        <p className="mt-4 text-[10.5px] font-medium text-ink-400">{label}</p>
        <div className="mt-1 flex items-end gap-1.5">
          <span className="num text-[32px] font-semibold leading-none text-white">
            {value === null || value === undefined ? "—" : Math.round(animated)}
          </span>
          {suffix && <span className="pb-[3px] text-[10.5px] text-ink-400">{suffix}</span>}
        </div>
        <div className="mt-3.5 h-[3px] overflow-hidden rounded-full bg-white/[0.055]">
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${Math.max(3, Math.min(100, progress || 0))}%` }}
            transition={{ duration: 1, delay: 0.2 + index * 0.06, ease: [0.22, 1, 0.36, 1] }}
            className={cn("h-full rounded-full", tone.bar)}
          />
        </div>
        <p className="mt-2.5 truncate text-[10px] text-ink-500">{footer}</p>
      </Spotlight>
    </motion.div>
  );
}

function PipelineSkeleton() {
  return (
    <div className="space-y-2 px-1 py-1">
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex items-center gap-3 rounded-2xl px-3 py-3">
          <div className="shimmer h-10 w-10 rounded-xl" />
          <div className="flex-1 space-y-2">
            <div className="shimmer h-3 w-[46%] rounded-full" />
            <div className="shimmer h-2.5 w-[30%] rounded-full" />
          </div>
          <div className="shimmer hidden h-6 w-20 rounded-full sm:block" />
        </div>
      ))}
    </div>
  );
}

export default function Dashboard() {
  const navigate = useNavigate();
  const { email, name, openAuth } = useAuth();

  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [newOpen, setNewOpen] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [linksOpen, setLinksOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [lastSync, setLastSync] = useState(null);
  // Ordered brief ids (max 8) for the sidebar. Read from the owner-scoped cache
  // first, then hydrated once from the server payload in canonical order.
  const [recentIds, setRecentIds] = useState(() => readRecentBriefs(email));
  const hydratedOwnerRef = useRef(null);

  const loadProjects = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const data = await api.listProjects();
      const list = Array.isArray(data) ? data : data?.projects || [];
      setProjects(list);
      setError("");
      setLastSync(new Date());
    } catch (requestError) {
      setError(requestError.message || "Could not load your briefs.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProjects();
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") loadProjects({ silent: true });
    }, 8000);
    const onFocus = () => loadProjects({ silent: true });
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [loadProjects]);

  // Hydrate once per owner from the projects payload. Later polls keep the
  // cached order, so an optimistic open can never be reordered underneath.
  useEffect(() => {
    const owner = recentOwnerKey(email);
    if (hydratedOwnerRef.current === owner || projects.length === 0) return;
    hydratedOwnerRef.current = owner;
    setRecentIds(hydrateRecentBriefs(projects, email));
  }, [projects, email]);

  // Opening a brief anywhere in the app updates the cache and fires this event.
  useEffect(() => {
    const owner = recentOwnerKey(email);
    const refresh = () => {
      if (recentOwnerKey(email) !== owner) return;
      setRecentIds(readRecentBriefs(email));
    };
    window.addEventListener(RECENT_BRIEFS_EVENT, refresh);
    return () => window.removeEventListener(RECENT_BRIEFS_EVENT, refresh);
  }, [email]);

  // Cached ids always resolve against live projects: deleted briefs drop out.
  const recentProjects = useMemo(
    () => resolveRecentBriefs(recentIds, projects),
    [recentIds, projects]
  );

  async function manualRefresh() {
    setRefreshing(true);
    await loadProjects({ silent: true });
    setRefreshing(false);
  }

  async function loadDemo() {
    if (loadingDemo) return;
    setLoadingDemo(true);
    try {
      const data = await api.loadDemoBrief();
      const list = Array.isArray(data) ? data : data?.projects || [];
      setProjects(list);
      setError("");
      setLastSync(new Date());
    } catch (requestError) {
      setError(requestError.message || "Could not load the demo briefs.");
    } finally {
      setLoadingDemo(false);
    }
  }

  const metrics = useMemo(() => {
    const analyzed = projects.filter((project) => typeof project.health_score === "number");
    const avg = analyzed.length
      ? Math.round(analyzed.reduce((sum, project) => sum + project.health_score, 0) / analyzed.length)
      : null;
    const openQuestions = projects.reduce(
      (sum, project) =>
        sum +
        (project.analysis?.missing?.length || 0) +
        (project.analysis?.unclear?.length || 0),
      0
    );
    return {
      active: projects.filter(
        (project) => project.status !== "accepted" && project.status !== "declined"
      ).length,
      analyzedCount: analyzed.length,
      accepted: projects.filter((project) => project.status === "accepted").length,
      pending: projects.filter((project) => project.status === "pending_client").length,
      openQuestions,
      avg,
      signable: analyzed.filter((project) => project.health_score >= 85).length,
      atRisk: analyzed.filter((project) => project.health_score < 68).length,
      replied: projects.filter((project) => Boolean(project.client_submitted_at)).length,
    };
  }, [projects]);

  const counts = useMemo(
    () => ({
      all: projects.length,
      drafting: projects.filter((project) => project.status === "drafting").length,
      pending_client: projects.filter((project) => project.status === "pending_client").length,
      accepted: projects.filter((project) => project.status === "accepted").length,
      declined: projects.filter((project) => project.status === "declined").length,
    }),
    [projects]
  );

  const filteredProjects = useMemo(() => {
    const term = search.trim().toLowerCase();
    return projects
      .filter((project) => filter === "all" || project.status === filter)
      .filter((project) => {
        if (!term) return true;
        return `${project.title} ${project.client_name} ${project.brief_text}`
          .toLowerCase()
          .includes(term);
      })
      .sort((a, b) => {
        const byStatus =
          (STATUS_PRIORITY[a.status] ?? 9) - (STATUS_PRIORITY[b.status] ?? 9);
        if (byStatus !== 0) return byStatus;
        return new Date(b.updated_at) - new Date(a.updated_at);
      });
  }, [projects, filter, search]);

  const activity = useMemo(() => {
    return [...projects]
      .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at))
      .slice(0, 4)
      .map((project) => {
        if (project.client_submitted_at && project.status !== "accepted") {
          return {
            id: `${project.id}-reply`,
            icon: MessageSquare,
            tone: "border-accent-cyan/20 bg-accent-cyan/[0.07] text-accent-cyan",
            title: `${project.client_name || "Client"} answered the Q&A`,
            meta: project.title,
            when: timeAgo(project.client_submitted_at),
          };
        }
        if (project.status === "accepted") {
          return {
            id: `${project.id}-accepted`,
            icon: ShieldCheck,
            tone: "border-accent-lime/20 bg-accent-lime/[0.07] text-accent-lime",
            title: "Scope signed and locked",
            meta: project.title,
            when: timeAgo(project.updated_at),
          };
        }
        if (project.analysis) {
          return {
            id: `${project.id}-parsed`,
            icon: Sparkles,
            tone: "border-accent-violet/20 bg-accent-violet/[0.07] text-accent-violet",
            title: `Scope parsed · ${project.health_score ?? "—"}/100`,
            meta: project.title,
            when: timeAgo(project.updated_at),
          };
        }
        return {
          id: `${project.id}-new`,
          icon: FilePlus,
          tone: "border-white/[0.09] bg-white/[0.035] text-ink-300",
          title: "New brief added to the pipeline",
          meta: project.title,
          when: timeAgo(project.created_at),
        };
      });
  }, [projects]);

  const workspaceLabel = name ? `${name}'s Workspace` : "Freelancer Workspace";
  // The clipboard badge counts live briefs only, like the "Live briefs" metric.
  const attentionCount = counts.drafting + counts.pending_client;
  const connection = error ? connectionErrorCopy() : null;
  const portfolioBand = healthBand(metrics.avg);

  function scrollToPipeline() {
    document.getElementById("brief-pipeline")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="min-h-dvh lg:pl-[278px]">
      <Sidebar
        projects={projects}
        recentProjects={recentProjects}
        mobileOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        onNewBrief={() => {
          setSidebarOpen(false);
          setNewOpen(true);
        }}
        onOverview={() => {
          setFilter("all");
          window.scrollTo({ top: 0, behavior: "smooth" });
        }}
        onPipeline={scrollToPipeline}
        onOpenLinks={() => setLinksOpen(true)}
        email={email}
        name={name}
        onOpenAuth={openAuth}
      />

      <TopBar
        search={search}
        onSearch={setSearch}
        onMenu={() => setSidebarOpen(true)}
        onBell={scrollToPipeline}
        attentionCount={attentionCount}
      />

      <div className="mx-auto max-w-[1500px] px-4 pb-16 pt-7 sm:px-6 sm:pt-9 xl:px-8">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-violet/20 bg-accent-violet/[0.06] px-2.5 py-1 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-accent-violet">
                <span className="status-dot bg-accent-violet" />
                Scope cockpit
              </span>
              <span className="rounded-full border border-white/[0.07] bg-white/[0.02] px-2.5 py-1 font-mono text-[9px] uppercase tracking-[0.14em] text-ink-400">
                session {shortSession(sessionId, 10)}
              </span>
              {!email && (
                <button
                  type="button"
                  onClick={openAuth}
                  className="rounded-full border border-accent-lime/20 bg-accent-lime/[0.05] px-2.5 py-1 text-[9.5px] font-medium text-accent-lime/90 transition hover:bg-accent-lime/[0.1]"
                >
                  Save &amp; Sync Workspace
                </button>
              )}
            </div>
            <h1 className="mt-4 text-[33px] font-semibold leading-[1.05] tracking-[-0.045em] text-white sm:text-[42px]">
              {workspaceLabel}
            </h1>
            <p className="mt-2.5 max-w-[560px] text-[12.5px] leading-relaxed text-ink-300 sm:text-[13px]">
              {projects.length === 0 && !loading
                ? "Paste your first client message. BriefReady will price the missing scope before it prices you."
                : `${metrics.active} live ${metrics.active === 1 ? "brief" : "briefs"} in the pipeline · ${metrics.openQuestions} open ${metrics.openQuestions === 1 ? "question" : "questions"} still exposing you to scope creep.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <GlowButton
              variant="secondary"
              size="md"
              icon={Link2}
              onClick={() => setLinksOpen(true)}
              className="flex-1 sm:flex-none"
            >
              Client links
            </GlowButton>
            <GlowButton
              size="md"
              icon={Plus}
              onClick={() => setNewOpen(true)}
              className="flex-1 sm:flex-none"
            >
              New brief
            </GlowButton>
          </div>
        </div>

        {error && connection && (
          <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-accent-amber/20 bg-accent-amber/[0.05] px-4 py-3 sm:flex-row sm:items-center">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-accent-amber/25 bg-accent-amber/10 text-accent-amber">
              <WifiOff className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[12px] font-medium text-white">{connection.title}</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-ink-300">{connection.copy}</p>
              {connection.devHint && (
                <code className="mt-2 inline-block rounded-lg border border-white/[0.07] bg-ink-900/80 px-2.5 py-1.5 font-mono text-[10px] text-ink-300">
                  {connection.devHint}
                </code>
              )}
            </div>
            <GlowButton variant="secondary" size="sm" icon={RefreshCw} loading={refreshing} onClick={manualRefresh}>
              Retry connection
            </GlowButton>
          </div>
        )}

        <div className="mt-7 grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
          {loading ? (
            Array.from({ length: 4 }).map((_, index) => (
              <div key={index} className="glass rounded-2xl p-[18px]">
                <div className="shimmer h-9 w-9 rounded-[11px]" />
                <div className="shimmer mt-5 h-2.5 w-24 rounded-full" />
                <div className="shimmer mt-2 h-8 w-20 rounded-lg" />
                <div className="shimmer mt-4 h-[3px] w-full rounded-full" />
              </div>
            ))
          ) : (
            <>
              <MetricCard
                index={0}
                icon={Briefcase}
                label="Live briefs"
                value={metrics.active}
                suffix="open"
                progress={(metrics.active / Math.max(projects.length, 1)) * 100}
                footer={`${counts.drafting} drafting · ${counts.pending_client} with client`}
                tone={{
                  tag: "PIPELINE",
                  icon: "border-accent-violet/20 bg-accent-violet/[0.08] text-accent-violet",
                  bar: "bg-[linear-gradient(90deg,#8b7cff,#5a48f0)]",
                }}
              />
              <MetricCard
                index={1}
                icon={MessageSquareWarning}
                label="Client blockers"
                value={metrics.openQuestions}
                suffix="questions"
                progress={100 - Math.min(92, metrics.openQuestions * 7)}
                footer={`Across ${metrics.analyzedCount} parsed ${metrics.analyzedCount === 1 ? "scope" : "scopes"}`}
                tone={{
                  tag: "RISK",
                  icon: "border-accent-amber/20 bg-accent-amber/[0.08] text-accent-amber",
                  bar: "bg-[linear-gradient(90deg,#ffbe7a,#ff8f72)]",
                }}
              />
              <MetricCard
                index={2}
                icon={Activity}
                label="Avg scope health"
                value={metrics.avg}
                suffix="/100"
                progress={metrics.avg || 0}
                footer={metrics.avg === null ? "No parsed briefs yet" : `${portfolioBand.label} · ${metrics.signable} signable`}
                tone={{
                  tag: "CLARITY",
                  icon: "border-accent-cyan/20 bg-accent-cyan/[0.08] text-accent-cyan",
                  bar: "bg-[linear-gradient(90deg,#4fe3e8,#8992ff)]",
                }}
              />
              <MetricCard
                index={3}
                icon={ShieldCheck}
                label="Signed scopes"
                value={metrics.accepted}
                suffix="locked"
                progress={(metrics.accepted / Math.max(projects.length, 1)) * 100}
                footer="Protected against scope creep"
                tone={{
                  tag: "PROTECTED",
                  icon: "border-accent-lime/20 bg-accent-lime/[0.08] text-accent-lime",
                  bar: "bg-[linear-gradient(90deg,#c6f6a6,#5fd6a6)]",
                }}
              />
            </>
          )}
        </div>

        <div className="mt-4 grid grid-cols-1 items-stretch gap-4 xl:grid-cols-12">
          {/* Height anchor contract: the right column is in normal flow and sizes the row;
              the left column is taken out of flow on xl so its long list can never stretch
              the row — it fills the row the right column set and scrolls inside. */}
          <div
            id="brief-pipeline"
            className="relative min-w-0 scroll-mt-24 xl:col-span-8 xl:min-h-0"
          >
            <div className="flex h-full min-h-0 flex-col xl:absolute xl:inset-0">
              <Spotlight
                className="glass flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl"
                contentClassName="flex min-h-0 flex-1 flex-col"
                glow="139,124,255"
              >
                <div className="flex shrink-0 flex-col gap-3 border-b border-white/[0.06] px-4 py-4 sm:flex-row sm:items-center sm:px-5">
                  <div className="flex items-center gap-2.5">
                    <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-white">Brief pipeline</h2>
                    <span className="rounded-md border border-white/[0.07] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[9px] text-ink-300">
                      {filteredProjects.length}
                    </span>
                  </div>

                  <div className="no-scrollbar -mx-1 flex items-center gap-0.5 overflow-x-auto rounded-xl border border-white/[0.06] bg-white/[0.02] p-1 sm:ml-auto">
                    {FILTERS.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setFilter(item.id)}
                        className={cn(
                          "relative whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[10.5px] font-medium transition",
                          filter === item.id
                            ? "bg-white/[0.09] text-white shadow-[inset_0_1px_0_rgba(255,255,255,.08)]"
                            : "text-ink-400 hover:text-ink-100"
                        )}
                      >
                        {item.label}
                        <span className={cn("ml-1.5 font-mono text-[9px]", filter === item.id ? "text-accent-violet" : "text-ink-500")}>
                          {counts[item.id] ?? 0}
                        </span>
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={manualRefresh}
                    className="icon-btn hidden h-8 w-8 shrink-0 border-transparent bg-transparent sm:inline-flex"
                    aria-label="Refresh briefs"
                    title={lastSync ? `Last sync ${timeAgo(lastSync)}` : "Refresh"}
                  >
                    <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />
                  </button>
                </div>

                <div className="flex min-h-0 flex-1 flex-col p-2.5 sm:p-3">
                  {loading ? (
                    <PipelineSkeleton />
                  ) : error && projects.length === 0 ? (
                    <div className="flex flex-col items-center px-6 py-12 text-center">
                      <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-accent-rose/20 bg-accent-rose/[0.06] text-accent-rose">
                        <WifiOff className="h-5 w-5" />
                      </span>
                      <h3 className="mt-4 text-[16px] font-semibold text-white">
                        {connection?.title || "Unable to reach BriefReady"}
                      </h3>
                      <p className="mt-1.5 max-w-[330px] text-[11.5px] leading-relaxed text-ink-400">
                        {connection?.copy ||
                          "We couldn't connect to the BriefReady server right now — it may be waking up. Please try again in a moment."}
                      </p>
                      {connection?.devHint && (
                        <code className="mt-3 rounded-lg border border-white/[0.07] bg-ink-900/80 px-3 py-2 font-mono text-[10px] text-ink-300">
                          {connection.devHint}
                        </code>
                      )}
                      <GlowButton variant="secondary" size="sm" icon={RefreshCw} onClick={manualRefresh} className="mt-4">
                        Retry connection
                      </GlowButton>
                    </div>
                  ) : projects.length === 0 && !search ? (
                    <EmptyStateBriefs
                      onNewBrief={() => setNewOpen(true)}
                      onLoadDemo={loadDemo}
                      loadingDemo={loadingDemo}
                    />
                  ) : filteredProjects.length === 0 ? (
                    <div className="flex flex-col items-center px-6 py-12 text-center">
                      <div className="relative flex h-16 w-16 items-center justify-center">
                        <span className="absolute inset-0 rounded-full border border-white/[0.06]" />
                        <span className="absolute inset-2 rounded-full border border-dashed border-accent-violet/25" />
                        <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-accent-violet/20 bg-accent-violet/[0.07] text-accent-violet">
                          <FilePlus className="h-4 w-4" />
                        </span>
                      </div>
                      <h3 className="mt-4 text-[16px] font-semibold text-white">
                        {search ? "Nothing matches that search" : "This lane is clear"}
                      </h3>
                      <p className="mt-1.5 max-w-[320px] text-[11.5px] leading-relaxed text-ink-400">
                        {search
                          ? "Try the client name, project name, or part of the brief."
                          : "Paste a dangerous client brief and BriefReady will expose what is missing."}
                      </p>
                      {!search && (
                        <GlowButton size="sm" icon={Plus} onClick={() => setNewOpen(true)} className="mt-4">
                          Open a brief
                        </GlowButton>
                      )}
                    </div>
                  ) : (
                    <div className="pipeline-scroll min-h-0 max-h-[420px] flex-1 space-y-0.5 overflow-y-auto overscroll-y-auto pr-1 sm:max-h-[min(62vh,520px)] xl:max-h-none">
                      {/* Bounded by the row the right column sets: scrolls internally instead of growing. */}
                      {filteredProjects.map((project, index) => {
                        const band = healthBand(project.health_score);
                        const openQuestions =
                          (project.analysis?.missing?.length || 0) +
                          (project.analysis?.unclear?.length || 0);
                        return (
                          <motion.button
                            key={project.id}
                            type="button"
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: Math.min(index * 0.04, 0.24), duration: 0.35 }}
                            onClick={() => navigate(`/workspace/${project.id}`)}
                            className={cn(
                              "table-row-glow group flex w-full items-center gap-3 rounded-2xl border border-transparent px-2.5 py-3 text-left transition duration-200 hover:border-white/[0.07] hover:bg-white/[0.025] sm:px-3",
                              project.status === "declined" && "opacity-55 hover:opacity-100"
                            )}
                          >
                            <Avatar name={project.client_name || project.title} size="md" />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="truncate text-[12.5px] font-medium text-white">{project.title}</p>
                                <StatusPill
                                  status={project.status}
                                  size="sm"
                                  clientReplied={Boolean(project.client_submitted_at)}
                                />
                              </div>
                              <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 truncate text-[10.5px] text-ink-400">
                                <span className="truncate">{project.client_name || "Unnamed client"}</span>
                                <span className="text-ink-600">·</span>
                                <span>{timeAgo(project.updated_at)}</span>
                                {project.analysis ? (
                                  <>
                                    <span className="text-ink-600">·</span>
                                    <span className={openQuestions > 0 ? "text-accent-amber/90" : "text-accent-lime/90"}>
                                      {openQuestions > 0 ? `${openQuestions} open` : "scope clear"}
                                    </span>
                                  </>
                                ) : (
                                  <>
                                    <span className="text-ink-600">·</span>
                                    <span>not extracted</span>
                                  </>
                                )}
                              </p>
                            </div>

                            <div className="hidden w-[86px] shrink-0 sm:block">
                              <div className="flex items-center justify-between">
                                <span className="text-[8px] font-semibold uppercase tracking-[0.12em] text-ink-500">
                                  Health
                                </span>
                                <span className={cn("font-mono text-[10px]", band.text)}>
                                  {typeof project.health_score === "number" ? project.health_score : "—"}
                                </span>
                              </div>
                              <div className="mt-1.5 h-[3px] overflow-hidden rounded-full bg-white/[0.06]">
                                <div
                                  className="h-full rounded-full transition-all duration-700"
                                  style={{
                                    width: `${typeof project.health_score === "number" ? Math.max(4, project.health_score) : 0}%`,
                                    background: `linear-gradient(90deg, ${band.from}, ${band.to})`,
                                  }}
                                />
                              </div>
                            </div>

                            <span className="hidden w-[52px] shrink-0 text-right font-mono text-[9.5px] text-ink-500 md:block">
                              {new Date(project.created_at).toLocaleDateString(undefined, {
                                month: "short",
                                day: "numeric",
                              })}
                            </span>

                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-transparent text-ink-500 transition group-hover:border-accent-violet/20 group-hover:bg-accent-violet/[0.08] group-hover:text-accent-violet">
                              <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                            </span>
                          </motion.button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-white/[0.055] px-5 py-3">
                  <p className="text-[10px] text-ink-500">
                    Open a brief to edit the living notebook and regenerate risk.
                  </p>
                  <button
                    type="button"
                    onClick={() => setNewOpen(true)}
                    className="inline-flex items-center gap-1 text-[10.5px] font-medium text-accent-violet transition hover:text-white"
                  >
                    <Plus className="h-3 w-3" />
                    Add scope
                  </button>
                </div>
              </Spotlight>
            </div>
          </div>

          <div className="flex flex-col gap-4 xl:col-span-4">
            <Spotlight className="aurora-card noise relative shrink-0 rounded-2xl border border-white/[0.08] p-5" clip={false}>
              <div className="flex items-center justify-between">
                <div>
                  <p className="label-caps">Portfolio clarity</p>
                  <h3 className="mt-1 text-[13px] font-medium text-white">Scope health index</h3>
                </div>
                <span className="rounded-full border border-white/[0.08] bg-white/[0.03] px-2 py-1 font-mono text-[9px] text-ink-300">
                  LIVE
                </span>
              </div>

              <div className="mt-3 flex items-center justify-center">
                <RadialGauge
                  value={metrics.avg || 0}
                  tone={portfolioBand}
                  size={168}
                  strokeWidth={9}
                  label="Average"
                >
                  <span className="num text-[40px] font-semibold leading-none text-white">
                    {metrics.avg === null ? "—" : metrics.avg}
                  </span>
                  <span className="mt-1.5 text-[8px] font-semibold uppercase tracking-[0.2em] text-ink-400">
                    Avg health
                  </span>
                </RadialGauge>
              </div>

              <div className="mt-1 text-center">
                <span className={cn("inline-flex rounded-full border px-2.5 py-1 text-[10px] font-medium", portfolioBand.soft)}>
                  {metrics.avg === null ? "Run your first extraction" : portfolioBand.label}
                </span>
                <p className="mx-auto mt-2 max-w-[230px] text-[10.5px] leading-relaxed text-ink-400">
                  {metrics.avg === null
                    ? "Health is calculated from confirmed, unclear and missing scope variables."
                    : portfolioBand.sentence}
                </p>
              </div>

              <div className="mt-4 grid grid-cols-3 overflow-hidden rounded-xl border border-white/[0.07] bg-ink-950/40">
                {[
                  ["Signable", metrics.signable, "text-accent-lime"],
                  ["At risk", metrics.atRisk, "text-accent-amber"],
                  ["Awaiting", metrics.pending, "text-accent-cyan"],
                ].map(([label, value, color], index) => (
                  <div key={label} className={cn("px-2 py-2.5 text-center", index < 2 && "border-r border-white/[0.06]")}>
                    <p className={cn("num text-[16px] font-semibold", color)}>{value}</p>
                    <p className="mt-0.5 text-[8.5px] uppercase tracking-[0.1em] text-ink-500">{label}</p>
                  </div>
                ))}
              </div>

              <button
                type="button"
                onClick={scrollToPipeline}
                className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/[0.07] bg-white/[0.03] py-2 text-[10.5px] font-medium text-ink-200 transition hover:border-accent-violet/25 hover:bg-accent-violet/[0.06] hover:text-white"
              >
                Inspect the pipeline
                <ArrowRight className="h-3 w-3" />
              </button>
            </Spotlight>

            <Spotlight
              className="glass flex flex-col rounded-2xl p-5"
              contentClassName="flex flex-col"
              glow="79,227,232"
            >
              <div className="flex shrink-0 items-center justify-between">
                <div>
                  <p className="label-caps">Activity</p>
                  <h3 className="mt-1 text-[13px] font-medium text-white">What moved</h3>
                </div>
                <Clock3 className="h-4 w-4 text-ink-500" />
              </div>

              <div className="mt-4 flex flex-col justify-start gap-1">
                {activity.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-white/[0.08] px-3 py-5 text-center text-[11px] text-ink-400">
                    Activity appears here as your pipeline moves.
                  </p>
                ) : (
                  activity.slice(0, 4).map((event) => {
                    const Icon = event.icon;
                    return (
                      <div key={event.id} className="flex items-start gap-2.5 rounded-xl px-1 py-2 transition hover:bg-white/[0.02]">
                        <span className={cn("mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border", event.tone)}>
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[11.5px] font-medium text-ink-100">{event.title}</p>
                          <p className="mt-0.5 truncate text-[10px] text-ink-500">{event.meta}</p>
                        </div>
                        <span className="mt-0.5 shrink-0 text-[9px] text-ink-500">{event.when}</span>
                      </div>
                    );
                  })
                )}
              </div>

              <div className="mt-3 flex shrink-0 items-center gap-1.5 border-t border-white/[0.055] pt-3">
                <span className="status-dot bg-accent-lime" />
                <p className="text-[9.5px] text-ink-500">
                  Client answers stream in automatically every 8 seconds.
                </p>
              </div>
            </Spotlight>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 px-1">
          <p className="text-[9.5px] uppercase tracking-[0.16em] text-ink-600">
            BriefReady · scope risk priced before you sign
          </p>
          <div className="flex items-center gap-2 text-[9.5px] text-ink-500">
            <span className={cn("h-1.5 w-1.5 rounded-full", error ? "bg-accent-rose" : "bg-accent-lime")} />
            {error ? "Sync paused" : "All systems nominal"}
            {lastSync && <span className="font-mono text-ink-600">· synced {timeAgo(lastSync.toISOString())}</span>}
          </div>
        </div>
      </div>

      <NewBriefModal open={newOpen} onClose={() => setNewOpen(false)} />
      <LinksModal open={linksOpen} onClose={() => setLinksOpen(false)} projects={projects} />
    </div>
  );
}
