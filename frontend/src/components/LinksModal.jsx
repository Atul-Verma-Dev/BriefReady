import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, ArrowUpRight, Check, Copy, ExternalLink, Link2, Sparkles } from "lucide-react";
import Modal from "./ui/Modal";
import Avatar from "./ui/Avatar";
import StatusPill from "./ui/StatusPill";
import GlowButton from "./ui/GlowButton";
import { clientQaUrl, isLocalOrigin, publicOrigin } from "../lib/clientLink";
import { copyText, timeAgo } from "../lib/utils";
import { useToast } from "./Toast";

export default function LinksModal({ open, onClose, projects = [] }) {
  const { toast } = useToast();
  const navigate = useNavigate();
  const [copiedId, setCopiedId] = useState(null);
  const timers = useRef(new Map());
  const origin = publicOrigin;
  const localOnly = isLocalOrigin();
  // Only open briefs can accept client answers; closed briefs are noise here.
  const openProjects = projects.filter(
    (project) => project.status === "drafting" || project.status === "pending_client"
  );

  useEffect(
    () => () => {
      timers.current.forEach((timer) => clearTimeout(timer));
      timers.current.clear();
    },
    []
  );

  async function copyLink(project) {
    const url = clientQaUrl(project.client_token);
    const ok = await copyText(url);
    if (!ok) {
      toast({ title: "Copy blocked", description: "Select the link and copy manually.", type: "error" });
      return;
    }
    setCopiedId(project.id);
    const existing = timers.current.get(project.id);
    if (existing) clearTimeout(existing);
    timers.current.set(
      project.id,
      setTimeout(() => setCopiedId((current) => (current === project.id ? null : current)), 2000)
    );
    toast({ title: "Magic link copied", description: "Send it to your client — answers sync back live.", type: "success" });
  }

  return (
    <Modal open={open} onClose={onClose} size="lg" className="p-0" label="Client Q&A links">
      <div className="p-6 sm:p-7">
        <div className="mb-5 flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-accent-cyan/25 bg-accent-cyan/[0.08] text-accent-cyan">
            <Link2 className="h-4 w-4" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[20px] font-semibold tracking-[-0.03em] text-white">Client magic links</h2>
              <span className="rounded-md border border-white/[0.07] bg-white/[0.03] px-1.5 py-0.5 font-mono text-[9px] text-ink-300">
                {openProjects.length} active
              </span>
            </div>
            <p className="mt-1 text-[12px] leading-relaxed text-ink-300">
              Every open brief has a private client-facing portal. No login, no app — just the questions.
            </p>
          </div>
        </div>

        {localOnly && (
          <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-accent-amber/25 bg-accent-amber/[0.06] px-3 py-2.5">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-amber" />
            <p className="text-[10.5px] leading-relaxed text-accent-amber/90">
              These links point at <span className="font-mono">{origin}</span>, so they only open on
              this computer. Set <span className="font-mono">VITE_PUBLIC_APP_URL</span> to a public URL
              (or tunnel) in <span className="font-mono">frontend/.env</span> and restart the dev server
              before sending them to a client.
            </p>
          </div>
        )}

        <div className="space-y-2">
          {openProjects.length === 0 && (
            <div className="rounded-2xl border border-dashed border-white/[0.09] px-4 py-10 text-center">
              <Link2 className="mx-auto h-5 w-5 text-ink-500" />
              <p className="mt-3 text-[12.5px] text-ink-300">
                No active client Q&amp;A links — all current briefs are finalized or none have been created yet.
              </p>
              <p className="mt-1 text-[11px] text-ink-500">
                {projects.length > 0
                  ? "Reopen a brief to send its link again."
                  : "Create a brief, parse it, then generate its link."}
              </p>
            </div>
          )}

          {openProjects.map((project) => {
            const ready = Boolean(project.analysis && project.question_count > 0);
            const url = clientQaUrl(project.client_token);
            const bandHealth =
              typeof project.health_score === "number"
                ? `${project.health_score}/100`
                : "not parsed";
            return (
              <div
                key={project.id}
                className="flex flex-col gap-3 rounded-2xl border border-white/[0.065] bg-white/[0.022] p-3 transition hover:border-white/[0.12] sm:flex-row sm:items-center"
              >
                <Avatar name={project.client_name || project.title} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-[12.5px] font-medium text-white">{project.title}</p>
                    <StatusPill status={project.status} size="sm" clientReplied={Boolean(project.client_submitted_at)} />
                  </div>
                  <p className="mt-1 truncate text-[10.5px] text-ink-400">
                    {project.client_name || "Unnamed client"} · {bandHealth} · updated {timeAgo(project.updated_at)}
                  </p>
                </div>

                {ready ? (
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => copyLink(project)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.035] px-2.5 text-[10.5px] font-medium text-ink-200 transition hover:border-accent-violet/35 hover:text-white"
                    >
                      {copiedId === project.id ? (
                        <Check className="h-3 w-3 text-accent-lime" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedId === project.id ? "Copied" : "Copy link"}
                    </button>
                    <a
                      href={url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.035] text-ink-300 transition hover:text-white"
                      aria-label={`Preview ${project.title} client portal`}
                    >
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      navigate(`/workspace/${project.id}`);
                      onClose?.();
                    }}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-accent-violet/20 bg-accent-violet/[0.06] px-2.5 text-[10.5px] font-medium text-accent-violet transition hover:bg-accent-violet/[0.12]"
                  >
                    <Sparkles className="h-3 w-3" />
                    Extract first
                    <ArrowUpRight className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="mt-6 flex items-center justify-between gap-3">
          <p className="text-[10.5px] leading-relaxed text-ink-500">
            Links are unguessable UUIDs. The client only sees their own questions.
          </p>
          <GlowButton variant="ghost" size="sm" onClick={onClose}>
            Close
          </GlowButton>
        </div>
      </div>
    </Modal>
  );
}
