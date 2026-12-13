import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Cloud,
  CloudOff,
  Fingerprint,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  XCircle,
} from "lucide-react";
import AnnotatedBriefPanel from "../components/AnnotatedBriefPanel";
import ScopeThermometer from "../components/ScopeThermometer";
import AnalysisChecklist from "../components/AnalysisChecklist";
import RiskUltimatum from "../components/RiskUltimatum";
import NegotiationTimeline from "../components/NegotiationTimeline";
import RiskMemoryPanel from "../components/RiskMemoryPanel";
import SowPanel from "../components/SowPanel";
import StatusPill from "../components/ui/StatusPill";
import GlowButton from "../components/ui/GlowButton";
import ActionModal from "../components/ui/ActionModal";
import Avatar from "../components/ui/Avatar";
import { useAuth } from "../components/AuthProvider";
import { useToast } from "../components/Toast";
import { api } from "../lib/api";
import { clientQaUrl, isLocalOrigin } from "../lib/clientLink";
import { cn, copyText, timeAgo } from "../lib/utils";
import { sessionId, shortSession } from "../lib/session";
import { markBriefOpened } from "../lib/recentBriefs";

const BRIEF_PLACEHOLDER =
  "Paste the client's email, Slack message or proposal request. Toxic language is highlighted the moment you type — no server roundtrip.";

function magicUrlFor(project) {
  if (!project?.client_token || !project?.analysis) return "";
  if (project.status === "drafting") return "";
  return clientQaUrl(project.client_token);
}

function AnalysisSkeleton() {
  return (
    <div className="space-y-3">
      <div className="glass rounded-2xl p-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="shimmer h-9 w-9 rounded-[11px]" />
            <div className="space-y-1.5">
              <div className="shimmer h-2.5 w-24 rounded-full" />
              <div className="shimmer h-2 w-20 rounded-full" />
            </div>
          </div>
          <div className="shimmer h-6 w-24 rounded-full" />
        </div>
        <div className="mt-4 flex items-center gap-4">
          <div className="shimmer h-[168px] w-[168px] shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-2.5">
            <div className="shimmer h-5 w-24 rounded-full" />
            <div className="shimmer h-2.5 w-full rounded-full" />
            <div className="shimmer h-2.5 w-4/5 rounded-full" />
            <div className="shimmer h-2.5 w-2/3 rounded-full" />
          </div>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-1.5">
          {[0, 1, 2].map((index) => (
            <div key={index} className="rounded-xl border border-white/[0.065] bg-white/[0.022] px-2.5 py-2">
              <div className="shimmer h-2 w-14 rounded-full" />
              <div className="shimmer mt-2 h-4 w-8 rounded" />
            </div>
          ))}
        </div>
        <p className="mt-4 flex items-center justify-center gap-1.5 text-[9.5px] text-ink-500">
          <Loader2 className="h-3 w-3 animate-spin" />
          Extracting scope with the strict schema engine…
        </p>
      </div>
      <div className="glass rounded-2xl p-5">
        <div className="shimmer h-2.5 w-28 rounded-full" />
        <div className="mt-4 shimmer h-3 w-3/4 rounded-full" />
        <div className="shimmer mt-2 h-3 w-1/2 rounded-full" />
        <div className="shimmer mt-5 h-10 w-full rounded-xl" />
      </div>
      <div className="glass rounded-2xl p-5">
        <div className="shimmer h-2.5 w-32 rounded-full" />
        <div className="mt-3 space-y-2">
          {[92, 74, 88, 60].map((width, index) => (
            <div key={index} className="shimmer h-3 rounded-full" style={{ width: `${width}%` }} />
          ))}
        </div>
      </div>
    </div>
  );
}

function WorkspaceSkeleton() {
  return (
    <div className="grid min-h-0 grid-cols-1 flex-1 gap-3 md:grid-cols-2 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,.92fr)]">
      <div className="glass flex min-h-[440px] flex-col overflow-hidden rounded-2xl sm:min-h-[520px] lg:min-h-0">
        <div className="flex items-center gap-2.5 border-b border-white/[0.06] px-4 py-3.5">
          <div className="shimmer h-8 w-8 rounded-lg" />
          <div className="space-y-1.5">
            <div className="shimmer h-2.5 w-28 rounded-full" />
            <div className="shimmer h-2 w-20 rounded-full" />
          </div>
          <div className="shimmer ml-auto h-6 w-24 rounded-full" />
        </div>
        <div className="space-y-3 p-6">
          {[92, 78, 86, 62, 74, 42].map((width, index) => (
            <div key={index} className="shimmer h-3 rounded-full" style={{ width: `${width}%` }} />
          ))}
        </div>
      </div>
      <div className="space-y-3">
        <div className="glass h-[248px] rounded-2xl p-5">
          <div className="shimmer h-4 w-32 rounded-full" />
          <div className="mt-6 flex gap-4">
            <div className="shimmer h-36 w-36 rounded-full" />
            <div className="flex-1 space-y-2.5 pt-2">
              <div className="shimmer h-3 w-24 rounded-full" />
              <div className="shimmer h-2.5 w-full rounded-full" />
              <div className="shimmer h-2.5 w-4/5 rounded-full" />
            </div>
          </div>
        </div>
        <div className="glass h-[210px] rounded-2xl p-5">
          <div className="shimmer h-4 w-36 rounded-full" />
          <div className="shimmer mt-4 h-3 w-3/4 rounded-full" />
          <div className="shimmer mt-2 h-3 w-1/2 rounded-full" />
          <div className="shimmer mt-6 h-10 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

export default function Workspace() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { email, openAuth } = useAuth();
  const { toast } = useToast();

  const [project, setProject] = useState(null);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  // Seconds left before the analyze button re-enables after a 429 / 503.
  const [coolDown, setCoolDown] = useState(0);
  const [dailyLimit, setDailyLimit] = useState(false);
  const [autoAnalyzing, setAutoAnalyzing] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [isAcceptWarningOpen, setAcceptWarningOpen] = useState(false);
  const [acceptBlocking, setAcceptBlocking] = useState([]);
  const [isDeclineModalOpen, setDeclineModalOpen] = useState(false);
  const [isReopenOpen, setReopenOpen] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sendingCounter, setSendingCounter] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [savedAt, setSavedAt] = useState(null);
  const [magicUrl, setMagicUrl] = useState("");
  const [copied, setCopied] = useState(false);

  const projectRef = useRef(null);
  const autoAnalyzedRef = useRef(null);
  const latestDraftRef = useRef("");
  const lastSavedDraftRef = useRef("");
  const copyTimerRef = useRef(null);

  useEffect(() => {
    projectRef.current = project;
  }, [project]);

  const applyProject = useCallback((incoming, { resetDraft = false } = {}) => {
    if (!incoming) return;
    setProject(incoming);
    projectRef.current = incoming;
    setMagicUrl(magicUrlFor(incoming));
    if (resetDraft) {
      setDraft(incoming.brief_text || "");
      latestDraftRef.current = incoming.brief_text || "";
      lastSavedDraftRef.current = incoming.brief_text || "";
      setDirty(false);
    } else if (latestDraftRef.current === lastSavedDraftRef.current) {
      // The notebook has no unsaved edits, so adopt server-side rewrites — e.g. the
      // brief text merged from a client Q&A submission.
      const serverText = incoming.brief_text || "";
      if (serverText !== lastSavedDraftRef.current) {
        setDraft(serverText);
        latestDraftRef.current = serverText;
        lastSavedDraftRef.current = serverText;
        setDirty(false);
      }
    }
  }, []);

  const fetchProject = useCallback(
    async ({ silent = false } = {}) => {
      if (!silent) setLoading(true);
      try {
        const incoming = await api.getProject(id);
        const previous = projectRef.current;

        if (
          silent &&
          previous &&
          incoming.client_submitted_at &&
          incoming.client_submitted_at !== previous.client_submitted_at
        ) {
          toast({
            title: "Client answers received",
            description: "New confirmations merged — your scope health was recalculated.",
            type: "success",
          });
        }

        applyProject(incoming, { resetDraft: !silent });
        setError("");
      } catch (requestError) {
        if (!silent) setError(requestError.message || "Could not open this brief.");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [id, applyProject, toast]
  );

  useEffect(() => {
    fetchProject();
  }, [fetchProject]);

  // Recent briefs: update the local cache at once, sync the DB in the
  // background. A failed sync stays silent and never blocks the workspace.
  useEffect(() => {
    if (!id) return;
    markBriefOpened(id, email);
  }, [id, email]);

  // Auto-extract a fresh brief the moment a workspace loads with unanalyzed
  // text, so nobody has to find the "Analyze" button before seeing risk.
  useEffect(() => {
    if (!project || loading) return undefined;
    const text = (project.brief_text || "").trim();
    if (project.analysis || project.status === "accepted" || text.length < 20) return undefined;
    if (autoAnalyzedRef.current === project.id) return undefined;
    autoAnalyzedRef.current = project.id;

    const workspaceId = project.id;
    setAutoAnalyzing(true);
    api
      .analyzeProject(workspaceId, text)
      .then((updated) => {
        // A different brief may have been opened while this ran.
        if (projectRef.current?.id !== workspaceId) return;
        applyProject(updated, { resetDraft: true });
        setSavedAt(new Date());
      })
      .catch(() => {
        /* the manual Analyze button remains available */
      })
      .finally(() => {
        if (projectRef.current?.id === workspaceId) setAutoAnalyzing(false);
      });
  }, [project, loading, applyProject]);

  useEffect(() => {
    if (!project || project.status !== "pending_client") return undefined;
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") fetchProject({ silent: true });
    }, 7000);
    const onFocus = () => fetchProject({ silent: true });
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [project?.status, fetchProject]);

  useEffect(() => {
    if (!dirty) return undefined;
    const valueToSave = draft;
    const timer = setTimeout(async () => {
      setSaving(true);
      try {
        const updated = await api.updateProject(id, { brief_text: valueToSave });
        lastSavedDraftRef.current = valueToSave;
        setProject((current) =>
          current
            ? { ...current, brief_text: valueToSave, updated_at: updated.updated_at }
            : current
        );
        setSavedAt(new Date());
        setDirty(latestDraftRef.current !== valueToSave);
      } catch (requestError) {
        toast({
          title: "Autosave failed",
          description: requestError.message,
          type: "error",
        });
      } finally {
        setSaving(false);
      }
    }, 850);
    return () => clearTimeout(timer);
  }, [draft, dirty, id, toast]);

  useEffect(
    () => () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    },
    []
  );

  function handleDraftChange(next) {
    setDraft(next);
    latestDraftRef.current = next;
    setDirty(true);
  }

  useEffect(() => {
    if (coolDown <= 0) return undefined;
    const timer = window.setTimeout(
      () => setCoolDown((value) => (value > 0 ? value - 1 : 0)),
      1000
    );
    return () => window.clearTimeout(timer);
  }, [coolDown]);

  // Re-analyze always reads the original brief text. Client replies live in
  // negotiation_turns, so they are never erased and never fed back into the
  // parse. The click runs the extraction at once: no dialog, no extra step.
  async function analyze() {
    if (analyzing || autoAnalyzing) return;
    setAnalyzing(true);
    try {
      const started = performance.now();
      const updated = await api.analyzeProject(id, draft);
      applyProject(updated, { resetDraft: true });
      setSavedAt(new Date());
      const parsed = updated.analysis;
      // The pill in the brief panel reads analysis.latency_ms, so the toast must
      // read the same server-side number (not the client round-trip) and print
      // it in the same format, or the two disagree on screen. A cached response
      // reports the first run's time, never the cache read.
      const wasCached = Boolean(parsed?.is_cached);
      const latencyMs = wasCached
        ? (parsed.original_latency ?? parsed.latency_ms)
        : typeof parsed?.latency_ms === "number"
          ? parsed.latency_ms
          : Math.round(performance.now() - started);
      const counts = parsed
        ? `${parsed.confirmed.length} confirmed · ${parsed.unclear.length} unclear · ${parsed.missing.length} missing`
        : "";
      toast({
        title: wasCached
          ? "Brief unchanged"
          : parsed?.engine === "groq"
            ? "Scope parsed with Groq"
            : "Scope parsed locally",
        description: parsed
          ? wasCached
            ? `Reused the stored extraction · original run ${(latencyMs / 1000).toFixed(1)}s`
            : `${counts} · ${(latencyMs / 1000).toFixed(1)}s`
          : "The extraction is ready.",
        type: "success",
      });
    } catch (requestError) {
      const status = requestError?.status;
      if (status === 429 || status === 503) {
        const seconds = Number(requestError.retryAfter) || (status === 429 ? 20 : 10);
        const daily = requestError.quotaScope === "day";
        setDailyLimit(daily);
        setCoolDown(seconds);
        toast({
          title: daily
            ? "Daily AI request limit reached"
            : status === 429
              ? "Too many requests"
              : "AI is busy",
          description: daily ? "Please try again later." : `Please try again in ${seconds}s.`,
          type: "error",
        });
      } else {
        toast({
          title: "Extraction failed",
          description: requestError.message,
          type: "error",
        });
      }
    } finally {
      setAnalyzing(false);
    }
  }

  async function generateLink() {
    if (!project?.analysis) {
      toast({
        title: "Extract the brief first",
        description: "The client link is generated from the missing and unclear variables.",
        type: "info",
      });
      return;
    }
    setGenerating(true);
    try {
      const updated = await api.shareProject(id);
      applyProject(updated);
      setMagicUrl(magicUrlFor(updated) || clientQaUrl(updated.client_token));
      toast({
        title: "Magic Q&A link live",
        description: "Share it with the client. Their answers update this workspace automatically.",
        type: "success",
      });
    } catch (requestError) {
      toast({ title: "Could not generate link", description: requestError.message, type: "error" });
    } finally {
      setGenerating(false);
    }
  }

  async function copyMagicUrl() {
    if (!magicUrl) return;
    const ok = await copyText(magicUrl);
    if (!ok) {
      toast({ title: "Copy blocked", description: "Select the link and copy it manually.", type: "error" });
      return;
    }
    setCopied(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    toast({
      title: "Client link copied",
      description: isLocalOrigin()
        ? "This is a local URL — it only opens on this computer. Set VITE_PUBLIC_APP_URL to share it."
        : "Send it however you talk to the client.",
      type: isLocalOrigin() ? "info" : "success",
    });
  }

  const missingCount = project?.analysis?.missing?.length || 0;
  const unclearCount = project?.analysis?.unclear?.length || 0;
  const healthScore =
    typeof project?.analysis?.health_score === "number" ? project.analysis.health_score : 0;
  // Same 65 line as the server gate: green only when nothing blocks.
  const canAcceptDirectly =
    Boolean(project?.analysis) &&
    missingCount === 0 &&
    !project.analysis.open_critical &&
    healthScore >= 65;

  async function acceptScope({ force = false } = {}) {
    setAccepting(true);
    try {
      const updated = await api.acceptProject(id, { force });
      applyProject(updated);
      toast({
        title: force ? "Scope accepted with open risk" : "Scope accepted",
        description: force
          ? `${missingCount} unpriced ${missingCount === 1 ? "variable was" : "variables were"} absorbed. The brief is locked as yours to defend.`
          : "The brief is now locked and reflected on your dashboard.",
        type: force ? "info" : "success",
      });
    } catch (requestError) {
      // A 409 is never a dead end: the server names what blocks, and the risk
      // override modal lets the freelancer confirm anyway with force=true.
      if (requestError.status === 409) {
        const blocking = requestError.details?.detail?.blocking;
        setAcceptBlocking(Array.isArray(blocking) ? blocking : []);
        setAcceptWarningOpen(true);
        return;
      }
      toast({ title: "Could not accept scope", description: requestError.message, type: "error" });
    } finally {
      setAccepting(false);
    }
  }

  // Accept is never disabled: a fully priced brief accepts instantly (frictionless
  // happy path), anything still blocking intercepts with the risk modal first.
  function requestAccept() {
    if (accepting) return;
    if (!canAcceptDirectly) {
      setAcceptBlocking([]);
      setAcceptWarningOpen(true);
      return;
    }
    acceptScope();
  }

  function confirmAcceptRisk() {
    setAcceptWarningOpen(false);
    acceptScope({ force: true });
  }

  function requestDecline() {
    if (declining) return;
    setDeclineModalOpen(true);
  }

  // The freelancer alone opens the next negotiation round. Nothing is auto-sent.
  async function sendFollowUp(payload) {
    if (sendingCounter) return false;
    setSendingCounter(true);
    try {
      const updated = await api.sendCounterRound(id, payload);
      applyProject(updated);
      toast({
        title: "Follow-up round sent",
        description: "The client link now shows your question. Answers update this workspace.",
        type: "success",
      });
      return true;
    } catch (requestError) {
      toast({
        title: "Could not send the follow-up",
        description: requestError.message,
        type: "error",
      });
      return false;
    } finally {
      setSendingCounter(false);
    }
  }

  async function reopenBrief() {
    if (reopening) return;
    setReopening(true);
    try {
      const updated = await api.reopenBrief(id);
      applyProject(updated);
      setReopenOpen(false);
      toast({
        title: "Brief reopened",
        description: "Back in active review. Negotiation history and SOW snapshots are intact.",
        type: "success",
      });
    } catch (requestError) {
      toast({ title: "Could not reopen the brief", description: requestError.message, type: "error" });
    } finally {
      setReopening(false);
    }
  }

  async function declineBrief() {
    setDeclining(true);
    try {
      await api.declineProject(id);
      setDeclineModalOpen(false);
      toast({
        title: "Brief declined",
        description: "Archived and cleared from your active briefs.",
        type: "info",
      });
      navigate("/dashboard");
    } catch (requestError) {
      toast({ title: "Could not decline the brief", description: requestError.message, type: "error" });
    } finally {
      setDeclining(false);
    }
  }

  const parsing = analyzing || autoAnalyzing;
  // A signed or declined brief is terminal: re-analysis would reopen it.
  const briefLocked = project?.status === "accepted" || project?.status === "declined";

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-40 border-b border-white/[0.055] bg-ink-950/75 backdrop-blur-2xl">
        <div className="flex h-16 items-center gap-2 px-3 sm:gap-3 sm:px-5">
          <Link to="/dashboard" className="icon-btn" aria-label="Back to dashboard">
            <ArrowLeft className="h-4 w-4" />
          </Link>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-[13px] font-semibold tracking-[-0.01em] text-white sm:text-[13.5px]">
                {project?.title || (loading ? "Opening brief…" : "Brief")}
              </h1>
              {project && (
                <StatusPill
                  status={project.status}
                  size="sm"
                  clientReplied={Boolean(project.client_submitted_at)}
                  className="hidden sm:inline-flex"
                />
              )}
            </div>
            <p className="mt-0.5 flex items-center gap-1.5 truncate text-[9.5px] text-ink-400 sm:text-[10px]">
              <span className="truncate">{project?.client_name || "Client"}</span>
              <span className="text-ink-600">·</span>
              <span className="font-mono uppercase tracking-[0.08em] text-ink-500">
                {shortSession(sessionId, 8)}
              </span>
              {project && (
                <>
                  <span className="hidden text-ink-600 sm:inline">·</span>
                  <span className="hidden items-center gap-1 sm:flex">
                    {saving ? (
                      <Loader2 className="h-2.5 w-2.5 animate-spin" />
                    ) : dirty ? (
                      <CloudOff className="h-2.5 w-2.5 text-accent-amber/80" />
                    ) : (
                      <Cloud className="h-2.5 w-2.5 text-accent-lime/70" />
                    )}
                    {saving ? "Saving" : dirty ? "Unsaved" : savedAt ? `Saved ${timeAgo(savedAt.toISOString())}` : "Saved"}
                  </span>
                </>
              )}
            </p>
          </div>

          {!email && (
            <GlowButton
              variant="ghost"
              size="sm"
              icon={Fingerprint}
              onClick={openAuth}
              className="hidden md:inline-flex"
            >
              Save &amp; Sync
            </GlowButton>
          )}
          {email && (
            <div className="hidden items-center gap-2 rounded-xl border border-white/[0.06] bg-white/[0.025] px-2 py-1 lg:flex">
              <Avatar name={email} size="xs" />
              <span className="max-w-[130px] truncate text-[10px] text-ink-300">{email}</span>
            </div>
          )}

          <GlowButton
            size="sm"
            icon={parsing ? undefined : Sparkles}
            loading={parsing}
            onClick={analyze}
            disabled={loading || !project || parsing || briefLocked || coolDown > 0}
          >
            <span className="hidden sm:inline">
              {dailyLimit && coolDown > 0
                ? "Daily limit reached"
                : coolDown > 0
                ? `Retry in ${coolDown}s`
                : parsing
                  ? project?.analysis
                    ? "Re-analyzing…"
                    : "Parsing…"
                  : project?.analysis
                    ? "Re-analyze"
                    : "Analyze scope"}
            </span>
            <span className="sm:hidden">Parse</span>
          </GlowButton>
        </div>
      </header>

      <div className="mx-auto w-full max-w-[1680px] px-3 py-3 sm:px-4 lg:h-[calc(100dvh-64px)] lg:overflow-hidden">
        {loading ? (
          <WorkspaceSkeleton />
        ) : error ? (
          <div className="flex min-h-[60vh] flex-col items-center justify-center px-6 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-accent-rose/20 bg-accent-rose/[0.06] text-accent-rose">
              <AlertTriangle className="h-6 w-6" />
            </span>
            <h2 className="mt-4 text-[20px] font-semibold tracking-[-0.03em] text-white">
              This brief won&apos;t open
            </h2>
            <p className="mt-2 max-w-[360px] text-[12px] leading-relaxed text-ink-300">{error}</p>
            <div className="mt-5 flex gap-2">
              <GlowButton variant="secondary" icon={ArrowLeft} onClick={() => window.history.back()}>
                Go back
              </GlowButton>
              <GlowButton icon={RefreshCw} onClick={() => fetchProject()}>
                Retry
              </GlowButton>
            </div>
          </div>
        ) : project ? (
          <div className="grid min-h-0 grid-cols-1 gap-3 md:h-full md:grid-cols-2 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,.92fr)]">
            <AnnotatedBriefPanel
              project={project}
              value={draft}
              onChange={handleDraftChange}
              placeholder={BRIEF_PLACEHOLDER}
              disabled={analyzing}
              analyzing={parsing}
              saving={saving}
              dirty={dirty}
            />

            <aside className="no-scrollbar flex min-h-0 flex-col gap-3 lg:overflow-y-auto lg:pr-0.5">
              {parsing && !project.analysis ? (
                <AnalysisSkeleton />
              ) : (
                <>
                  <div className="shrink-0">
                    <ScopeThermometer analysis={project.analysis} analyzing={analyzing} />
                  </div>
                  <div className="shrink-0">
                    <RiskUltimatum
                      project={project}
                      analysis={project.analysis}
                      magicUrl={magicUrl}
                      generating={generating}
                      accepting={accepting}
                      copied={copied}
                      onGenerate={generateLink}
                      onCopy={copyMagicUrl}
                      onAccept={requestAccept}
                      onDecline={requestDecline}
                      onReopen={() => setReopenOpen(true)}
                      reopening={reopening}
                    />
                  </div>
                  <div className="shrink-0">
                    <SowPanel
                      project={project}
                      onGenerated={() => fetchProject({ silent: true })}
                    />
                  </div>
                  <div className="shrink-0">
                    <NegotiationTimeline
                      turns={project.turns || []}
                      openItems={[
                        ...(project.analysis?.missing || []),
                        ...(project.analysis?.unclear || []),
                      ]}
                      onSendFollowUp={sendFollowUp}
                      sending={sendingCounter}
                      disabled={!project.analysis || project.status === "accepted"}
                    />
                  </div>
                  <div className="shrink-0">
                    <RiskMemoryPanel
                      matches={project.similar_risks || []}
                      memoryStatus={project.memory_status || "unavailable"}
                    />
                  </div>
                  <div className="shrink-0">
                    <AnalysisChecklist analysis={project.analysis} />
                  </div>
                </>
              )}
              <p className="pb-2 pt-0.5 text-center text-[9px] text-ink-600">
                Scope health recalculates as the client answers · BriefReady
              </p>
            </aside>
          </div>
        ) : null}
      </div>

      <ActionModal
        open={isAcceptWarningOpen}
        onClose={() => setAcceptWarningOpen(false)}
        onConfirm={confirmAcceptRisk}
        icon={ShieldAlert}
        tone="danger"
        eyebrow="Unpriced risk"
        title="Accept this scope anyway?"
        description={
          acceptBlocking.length > 0
            ? `The server blocked a direct accept: ${acceptBlocking.length} ${
                acceptBlocking.length === 1 ? "reason remains" : "reasons remain"
              }. Accepting means absorbing unpriced risk — you own the scope you never priced.`
            : `This request has ${missingCount} missing and ${unclearCount} unclear ${
                missingCount + unclearCount === 1 ? "variable" : "variables"
              }. Accepting means absorbing unpriced risk — you own the scope you never priced.`
        }
        confirmLabel="Accept anyway"
        cancelLabel="Keep working"
        loading={accepting}
      >
        {acceptBlocking.length > 0 ? (
          <div className="space-y-1 rounded-xl border border-accent-rose/20 bg-accent-rose/[0.05] p-3">
            <p className="text-[9px] font-semibold uppercase tracking-[0.12em] text-accent-rose/80">
              Blocking reasons
            </p>
            {acceptBlocking.slice(0, 5).map((item) => (
              <p key={item.id || item.label} className="text-[10.5px] leading-relaxed text-ink-200">
                {item.label}
              </p>
            ))}
          </div>
        ) : null}
      </ActionModal>

      <ActionModal
        open={isDeclineModalOpen}
        onClose={() => setDeclineModalOpen(false)}
        onConfirm={declineBrief}
        icon={XCircle}
        tone="warning"
        eyebrow="Archive brief"
        title="Decline this brief?"
        description="Are you sure you want to decline? This will archive the brief and clear it from your active briefs."
        confirmLabel="Decline brief"
        cancelLabel="Keep it open"
        loading={declining}
      />

      <ActionModal
        open={isReopenOpen}
        onClose={() => setReopenOpen(false)}
        onConfirm={reopenBrief}
        icon={RefreshCw}
        tone="neutral"
        eyebrow="Reopen brief"
        title="Return this brief to active review?"
        description="The brief goes back to active review so you can revise or reverse the decision. Saved negotiation history, confirmed variables and SOW snapshots stay intact."
        confirmLabel="Reopen brief"
        cancelLabel="Keep as is"
        loading={reopening}
      />
    </div>
  );
}
