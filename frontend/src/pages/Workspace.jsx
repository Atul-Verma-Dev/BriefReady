import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowLeft,
  Cloud,
  CloudOff,
  Fingerprint,
  Loader2,
  PenLine,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import HighlightedBrief from "../components/HighlightedBrief";
import ScopeThermometer from "../components/ScopeThermometer";
import AnalysisChecklist from "../components/AnalysisChecklist";
import RiskUltimatum from "../components/RiskUltimatum";
import StatusPill from "../components/ui/StatusPill";
import GlowButton from "../components/ui/GlowButton";
import Avatar from "../components/ui/Avatar";
import { useAuth } from "../components/AuthProvider";
import { useToast } from "../components/Toast";
import { api } from "../lib/api";
import { cn, copyText, timeAgo, wordCount } from "../lib/utils";
import { detectRisks } from "../lib/toxic";
import { sessionId, shortSession } from "../lib/session";

const BRIEF_PLACEHOLDER =
  "Paste the client's email, Slack message or proposal request. Toxic language is highlighted the moment you type — no server roundtrip.";

function magicUrlFor(project) {
  if (!project?.client_token || !project?.analysis) return "";
  if (project.status === "drafting") return "";
  return `${window.location.origin}/q/${project.client_token}`;
}

function WorkspaceSkeleton() {
  return (
    <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,.92fr)]">
      <div className="glass flex min-h-[520px] flex-col overflow-hidden rounded-2xl lg:min-h-0">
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
  const { email, openAuth } = useAuth();
  const { toast } = useToast();

  const [project, setProject] = useState(null);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [savedAt, setSavedAt] = useState(null);
  const [magicUrl, setMagicUrl] = useState("");
  const [copied, setCopied] = useState(false);

  const projectRef = useRef(null);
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

  async function analyze() {
    if (analyzing) return;
    const answered = project?.analysis?.newly_confirmed?.length || 0;
    if (answered > 0) {
      const confirmed = window.confirm(
        "Re-parsing replaces the current extraction and removes the client's answers. Continue?"
      );
      if (!confirmed) return;
    }
    setAnalyzing(true);
    try {
      const started = performance.now();
      const updated = await api.analyzeProject(id, draft);
      applyProject(updated, { resetDraft: true });
      setSavedAt(new Date());
      const parsed = updated.analysis;
      toast({
        title: parsed?.engine === "groq" ? "Scope parsed with Groq" : "Scope parsed locally",
        description: parsed
          ? `${parsed.confirmed.length} confirmed · ${parsed.unclear.length} unclear · ${parsed.missing.length} missing · ${Math.round(performance.now() - started)}ms`
          : "The extraction is ready.",
        type: "success",
      });
    } catch (requestError) {
      toast({
        title: "Extraction failed",
        description: requestError.message,
        type: "error",
      });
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
      setMagicUrl(magicUrlFor(updated) || `${window.location.origin}/q/${updated.client_token}`);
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
    toast({ title: "Client link copied", description: "Send it however you talk to the client.", type: "success" });
  }

  async function acceptScope() {
    setAccepting(true);
    try {
      const updated = await api.acceptProject(id);
      applyProject(updated);
      toast({
        title: "Scope accepted",
        description: "The brief is now locked and reflected on your dashboard.",
        type: "success",
      });
    } catch (requestError) {
      toast({ title: "Could not accept scope", description: requestError.message, type: "error" });
    } finally {
      setAccepting(false);
    }
  }

  const riskCount = detectRisks(draft).length;
  const words = wordCount(draft);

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
              Claim session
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
            icon={analyzing ? undefined : Sparkles}
            loading={analyzing}
            onClick={analyze}
            disabled={loading || !project}
          >
            <span className="hidden sm:inline">
              {analyzing ? "Parsing…" : project?.analysis ? "Re-analyze" : "Analyze scope"}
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
          <div className="grid min-h-0 gap-3 lg:h-full lg:grid-cols-[minmax(0,1.08fr)_minmax(0,.92fr)]">
            <section className="glass flex min-h-[520px] flex-col overflow-hidden rounded-2xl lg:min-h-0">
              <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.06] px-4 py-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-[10px] border border-accent-violet/20 bg-accent-violet/[0.07] text-accent-violet">
                  <PenLine className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <p className="text-[9.5px] font-semibold uppercase tracking-[0.17em] text-ink-300">
                    Living notebook
                  </p>
                  <p className="mt-0.5 text-[9px] text-ink-500">
                    Local regex · zero latency · autosaved
                  </p>
                </div>

                <div className="ml-auto flex items-center gap-1.5">
                  <span className="rounded-md border border-white/[0.07] bg-white/[0.025] px-2 py-1 font-mono text-[9px] text-ink-400">
                    {words} {words === 1 ? "word" : "words"}
                  </span>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[9px]",
                      riskCount > 0
                        ? "border-accent-rose/20 bg-accent-rose/[0.06] text-accent-rose"
                        : "border-accent-lime/15 bg-accent-lime/[0.04] text-accent-lime/80"
                    )}
                  >
                    <span className={cn("h-1 w-1 rounded-full", riskCount > 0 ? "bg-accent-rose" : "bg-accent-lime")} />
                    {riskCount > 0 ? `${riskCount} risks` : "clean"}
                  </span>
                </div>
              </div>

              <HighlightedBrief
                value={draft}
                onChange={handleDraftChange}
                placeholder={BRIEF_PLACEHOLDER}
                disabled={analyzing}
              />

              <div className="flex items-center justify-between gap-2 border-t border-white/[0.055] bg-ink-950/20 px-4 py-2.5">
                <p className="text-[9px] text-ink-500">
                  Every word is saved to this silent session automatically.
                </p>
                <span className="inline-flex items-center gap-1.5 font-mono text-[8.5px] uppercase tracking-[0.12em] text-ink-500">
                  <span className="h-1 w-1 rounded-full bg-accent-cyan/70" />
                  {project.analysis ? `${project.analysis.confirmed?.length || 0} facts captured` : "awaiting parse"}
                </span>
              </div>
            </section>

            <aside className="no-scrollbar flex min-h-0 flex-col gap-3 lg:overflow-y-auto lg:pr-0.5">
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
                  onAccept={acceptScope}
                />
              </div>
              <div className="shrink-0">
                <AnalysisChecklist analysis={project.analysis} />
              </div>
              <p className="pb-2 pt-0.5 text-center text-[9px] text-ink-600">
                Scope health recalculates as the client answers · BriefReady
              </p>
            </aside>
          </div>
        ) : null}
      </div>
    </div>
  );
}
