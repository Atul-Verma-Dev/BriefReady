import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, ClipboardPaste, FileText, Sparkles, Wand2 } from "lucide-react";
import Modal from "./ui/Modal";
import GlowButton from "./ui/GlowButton";
import { TextAreaField, TextField } from "./ui/Field";
import { api } from "../lib/api";
import { cn } from "../lib/utils";
import { readSeenSampleIds, rememberSampleId } from "../lib/sampleBrief";
import { markBriefOpened } from "../lib/recentBriefs";
import { useAuth } from "./AuthProvider";
import { useToast } from "./Toast";

export default function NewBriefModal({ open, onClose }) {
  const navigate = useNavigate();
  const { email } = useAuth();
  const { toast } = useToast();
  const [title, setTitle] = useState("");
  const [clientName, setClientName] = useState("");
  const [brief, setBrief] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);
  const [error, setError] = useState("");
  // The id of the sample currently in the form, so the server never returns it
  // twice in a row.
  const sampleIdRef = useRef("");

  useEffect(() => {
    if (!open) return;
    setTitle("");
    setClientName("");
    setBrief("");
    setError("");
    setBusy(false);
    setLoadingSample(false);
    sampleIdRef.current = "";
  }, [open]);

  async function submit(event) {
    event.preventDefault();
    if (!title.trim()) {
      setError("Give the brief a name so you can find it later.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const project = await api.createProject({
        title: title.trim(),
        client_name: clientName.trim() || "Unnamed client",
        brief_text: brief,
      });
      toast({
        title: "Workspace opened",
        description: brief.trim()
          ? "Your brief is loaded. Run the extraction when ready."
          : "Paste the client message, then run the extraction.",
        type: "success",
      });
      // A brand-new brief is the most recent one on this device and every other.
      markBriefOpened(project.id, email);
      onClose?.();
      navigate(`/workspace/${project.id}`);
    } catch (requestError) {
      const status = requestError?.status;
      if (status === 429 || status === 503) {
        const seconds = Number(requestError.retryAfter) || (status === 429 ? 20 : 10);
        setError(
          requestError.quotaScope === "day"
            ? "Daily AI request limit reached — please try again later."
            : `Too many requests — please try again in ${seconds}s.`
        );
      } else {
        setError(requestError.message || "Could not create the workspace.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function useSample() {
    if (loadingSample) return;
    setLoadingSample(true);
    setError("");
    // Every seen id (this session and older ones) is excluded, plus the sample
    // now in the form. Nothing is filled before the server answers.
    const excludeIds = readSeenSampleIds();
    if (sampleIdRef.current && !excludeIds.includes(sampleIdRef.current)) {
      excludeIds.push(sampleIdRef.current);
    }
    try {
      const sample = await api.getSampleBrief(excludeIds);
      sampleIdRef.current = sample.id;
      rememberSampleId(sample.id, sample.total_samples || sample.total);
      setTitle(sample.title);
      setClientName(sample.client_name);
      setBrief(sample.brief_text);
    } catch (requestError) {
      setError(requestError?.message || "Could not load a sample brief. Try again.");
    } finally {
      setLoadingSample(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} size="lg" className="p-0" label="New brief">
      <div className="relative p-6 sm:p-8">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -left-24 -top-28 h-64 w-64 rounded-full bg-accent-violet/15 blur-3xl"
        />

        <div className="relative flex items-start justify-between gap-4">
          <div>
            <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-accent-violet/25 bg-accent-violet/[0.09] text-accent-violet">
              <FileText className="h-5 w-5" />
            </div>
            <h2 className="text-[26px] font-semibold tracking-[-0.035em] text-white">
              Open a new scope
            </h2>
            <p className="mt-2 max-w-[420px] text-[13px] leading-relaxed text-ink-300">
              Paste the client&apos;s message exactly as they sent it. Mess is useful — it&apos;s
              where the risk hides.
            </p>
          </div>
          <button
            type="button"
            onClick={useSample}
            disabled={loadingSample}
            className="mt-1 hidden shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 text-[10.5px] font-medium text-ink-300 transition hover:border-accent-cyan/30 hover:text-accent-cyan disabled:opacity-60 sm:inline-flex"
          >
            <Wand2 className={cn("h-3 w-3", loadingSample && "animate-pulse")} />
            {loadingSample ? "Loading…" : "Try sample data"}
          </button>
        </div>

        <form onSubmit={submit} className="relative mt-7 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Project name"
              placeholder="e.g. Woofly — marketplace MVP"
              value={title}
              onChange={(event) => {
                setTitle(event.target.value);
                setError("");
              }}
              required
              maxLength={140}
              autoFocus
            />
            <TextField
              label="Client / company"
              placeholder="e.g. Maya Chen · Woofly"
              value={clientName}
              onChange={(event) => setClientName(event.target.value)}
              maxLength={120}
            />
          </div>

          <TextAreaField
            label="The raw brief"
            icon={ClipboardPaste}
            rows={7}
            placeholder="Paste the email, Slack message, or proposal request here…"
            value={brief}
            onChange={(event) => setBrief(event.target.value)}
            hint={`${brief.trim() ? brief.trim().split(/\s+/).length : 0} words · the regex engine highlights toxic language live`}
          />

          <button
            type="button"
            onClick={useSample}
            disabled={loadingSample}
            className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-white/[0.09] py-2 text-[11px] text-ink-400 transition hover:border-accent-violet/30 hover:text-accent-violet disabled:opacity-60 sm:hidden"
          >
            <Wand2 className={cn("h-3 w-3", loadingSample && "animate-pulse")} />
            {loadingSample ? "Loading sample…" : "Try sample data"}
          </button>

          {error && (
            <div className="rounded-xl border border-accent-rose/20 bg-accent-rose/[0.06] px-3.5 py-2.5 text-[12px] text-accent-rose">
              {error}
            </div>
          )}

          <div className="flex flex-col-reverse items-stretch gap-2.5 pt-2 sm:flex-row sm:items-center sm:justify-end">
            <GlowButton variant="ghost" onClick={onClose} className="sm:mr-auto">
              Cancel
            </GlowButton>
            <GlowButton type="submit" size="md" loading={busy} icon={Sparkles} iconRight={ArrowRight}>
              Create workspace
            </GlowButton>
          </div>
        </form>

        <div className="relative mt-6 grid gap-px overflow-hidden rounded-xl border border-white/[0.06] bg-white/[0.04] text-[10.5px] sm:grid-cols-3">
          {[
            ["01", "Paste the message"],
            ["02", "Parse scope with Groq"],
            ["03", "Send the Q&A link"],
          ].map(([step, label], index) => (
            <div
              key={step}
              className={cn(
                "flex items-center gap-2 bg-ink-950/85 px-3.5 py-2.5",
                index === 0 ? "text-ink-200" : "text-ink-400"
              )}
            >
              <span className="font-mono text-[9px] text-accent-violet/80">{step}</span>
              {label}
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}
