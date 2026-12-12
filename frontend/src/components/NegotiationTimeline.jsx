import { useEffect, useState } from "react";
import {
  ArrowRightLeft,
  CheckCircle2,
  MessageSquare,
  Send,
  ShieldAlert,
  Target,
} from "lucide-react";
import Modal from "./ui/Modal";
import GlowButton from "./ui/GlowButton";
import { cn, timeAgo } from "../lib/utils";

function DeltaBadge({ turn }) {
  const delta = typeof turn.score_delta === "number" ? turn.score_delta : null;
  if (delta === null || typeof turn.score_before !== "number") return null;
  return (
    <span
      className={cn(
        "rounded-md border px-1.5 py-px font-mono text-[8.5px]",
        delta > 0
          ? "border-accent-lime/25 bg-accent-lime/[0.07] text-accent-lime"
          : delta < 0
            ? "border-accent-rose/25 bg-accent-rose/[0.07] text-accent-rose"
            : "border-white/[0.08] bg-white/[0.03] text-ink-400"
      )}
    >
      {turn.score_before} → {turn.score_after} ({delta > 0 ? "+" : ""}
      {delta})
    </span>
  );
}

export default function NegotiationTimeline({
  turns = [],
  openItems = [],
  onSendFollowUp,
  sending = false,
  disabled = false,
}) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [targets, setTargets] = useState([]);
  const [error, setError] = useState("");

  // Newest turn first, so the latest negotiation update is visible at once.
  // A copy is sorted: the shared turns array is never mutated in place.
  const orderedTurns = [...turns].sort((left, right) => {
    const leftNumber = left.turn_number ?? 0;
    const rightNumber = right.turn_number ?? 0;
    if (rightNumber !== leftNumber) return rightNumber - leftNumber;
    return (Date.parse(right.created_at || "") || 0) - (Date.parse(left.created_at || "") || 0);
  });

  // The follow-up round is prepared automatically: every open item is checked
  // when the modal opens, so sending needs no typing at all.
  useEffect(() => {
    if (!open) return;
    setTargets(openItems.map((item) => item.id));
    setError("");
  }, [open, openItems]);

  function toggleTarget(id) {
    setTargets((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    );
  }

  async function submit(event) {
    event.preventDefault();
    if (sending) return;
    setError("");
    // An unselected list means "every open item", so an empty note still sends
    // a complete round of the remaining questions.
    const ok = await onSendFollowUp?.({
      note: note.trim(),
      target_item_ids: targets,
    });
    if (ok !== false) {
      setOpen(false);
      setNote("");
      setTargets([]);
    }
  }

  return (
    <>
      <section className="glass overflow-hidden rounded-2xl">
        <div className="flex items-center gap-2 border-b border-white/[0.06] px-4 py-3">
          <span className="flex h-8 w-8 items-center justify-center rounded-[10px] border border-accent-cyan/20 bg-accent-cyan/[0.07] text-accent-cyan">
            <ArrowRightLeft className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="label-caps">Negotiation diff</p>
            <p className="mt-0.5 text-[10px] text-ink-400">
              {turns.length
                ? `${turns.length} ${turns.length === 1 ? "turn" : "turns"} · scores, resolutions, concessions`
                : "Every client reply lands here with its score delta"}
            </p>
          </div>
        </div>

        {turns.length === 0 ? (
          <div className="px-4 py-5 text-center">
            <MessageSquare className="mx-auto h-4 w-4 text-ink-500" />
            <p className="mt-2 text-[10.5px] leading-relaxed text-ink-400">
              No turns yet. Share the magic Q&amp;A link and the first reply appears here.
            </p>
          </div>
        ) : (
          <div className="max-h-[300px] space-y-1.5 overflow-y-auto p-2.5">
            {orderedTurns.map((turn) => {
              const resolved = turn.resolved || [];
              const concessions = turn.concessions || [];
              const asked = turn.targets || [];
              return (
                <div
                  key={turn.id}
                  className={cn(
                    "rounded-xl border px-3 py-2.5",
                    turn.actor === "client"
                      ? "border-white/[0.07] bg-ink-950/40"
                      : "border-accent-violet/15 bg-accent-violet/[0.04]"
                  )}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={cn(
                        "rounded-full border px-1.5 py-px text-[8px] font-semibold uppercase tracking-[0.08em]",
                        turn.actor === "client"
                          ? "border-accent-cyan/25 bg-accent-cyan/[0.07] text-accent-cyan"
                          : "border-accent-violet/25 bg-accent-violet/[0.08] text-accent-violet"
                      )}
                    >
                      {turn.actor === "client" ? "Client" : "Freelancer"}
                    </span>
                    <span className="font-mono text-[8.5px] text-ink-500">#{turn.turn_number}</span>
                    <DeltaBadge turn={turn} />
                    <span className="ml-auto font-mono text-[8px] text-ink-600">
                      {timeAgo(turn.created_at)}
                    </span>
                  </div>

                  {turn.reply ? (
                    <p className="mt-1.5 text-[10.5px] leading-relaxed text-ink-200">{turn.reply}</p>
                  ) : null}
                  {turn.note ? (
                    <p className="mt-1.5 text-[10.5px] leading-relaxed text-ink-300">
                      <span className="font-medium text-accent-violet">Asked: </span>
                      {turn.note}
                    </p>
                  ) : null}

                  {asked.length > 0 ? (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {asked.map((item) => (
                        <span
                          key={item.id || item.label}
                          className="inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-white/[0.03] px-1.5 py-px text-[8.5px] text-ink-300"
                        >
                          <Target className="h-2 w-2" />
                          {item.label}
                        </span>
                      ))}
                    </div>
                  ) : null}

                  {resolved.length > 0 ? (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {resolved.map((item) => (
                        <span
                          key={item.id || item.label}
                          className="inline-flex items-center gap-1 rounded-md border border-accent-lime/20 bg-accent-lime/[0.06] px-1.5 py-px text-[8.5px] text-accent-lime"
                        >
                          <CheckCircle2 className="h-2 w-2" />
                          {item.label}
                        </span>
                      ))}
                    </div>
                  ) : null}

                  {concessions.length > 0 ? (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {concessions.map((item, index) => (
                        <span
                          key={`${item.label}-${index}`}
                          className="inline-flex items-center gap-1 rounded-md border border-accent-rose/20 bg-accent-rose/[0.06] px-1.5 py-px text-[8.5px] text-accent-rose/90"
                          title={item.kind === "contradiction" ? "Contradiction" : "New scope"}
                        >
                          <ShieldAlert className="h-2 w-2" />
                          {item.label}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 border-t border-white/[0.055] px-4 py-2.5">
          <p className="text-[9px] text-ink-500">
            {openItems.length} open {openItems.length === 1 ? "item" : "items"} left
          </p>
          <button
            type="button"
            onClick={() => setOpen(true)}
            disabled={disabled || sending || openItems.length === 0}
            className="inline-flex items-center gap-1 text-[9.5px] font-medium text-accent-violet transition hover:text-white disabled:cursor-not-allowed disabled:text-ink-600"
          >
            <Send className="h-2.5 w-2.5" />
            Send follow-up round
          </button>
        </div>
      </section>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        size="md"
        className="p-0"
        label="Send a follow-up round"
      >
        <form onSubmit={submit} className="p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-accent-violet/20 bg-accent-violet/[0.07] text-accent-violet">
              <Send className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-[16px] font-semibold tracking-[-0.02em] text-white">
                Send a follow-up round
              </h2>
              <p className="text-[10px] text-ink-400">
                Same client link. Nothing is sent unless you press send.
              </p>
            </div>
          </div>

          <label
            htmlFor="counter-note"
            className="mt-4 block text-[9.5px] font-semibold uppercase tracking-[0.12em] text-ink-400"
          >
            Optional note to client
          </label>
          <textarea
            id="counter-note"
            value={note}
            onChange={(event) => {
              setNote(event.target.value);
              setError("");
            }}
            rows={3}
            maxLength={2000}
            className="field mt-1.5 min-h-[80px] resize-y text-[12.5px] leading-relaxed"
            placeholder="Optional context or message (leave blank to send the remaining open questions as-is)"
          />

          {openItems.length > 0 ? (
            <div className="mt-4">
              <p className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-ink-400">
                Questions to send{" "}
                <span className="font-normal normal-case tracking-normal text-ink-500">
                  ({targets.length} of {openItems.length} selected · uncheck to skip)
                </span>
              </p>
              <div className="mt-2 max-h-[180px] space-y-1 overflow-y-auto rounded-xl border border-white/[0.07] p-2">
                {openItems.map((item) => {
                  const checked = targets.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => toggleTarget(item.id)}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] transition",
                        checked
                          ? "bg-accent-violet/[0.1] text-white"
                          : "text-ink-300 hover:bg-white/[0.03]"
                      )}
                    >
                      <span
                        className={cn(
                          "flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border",
                          checked
                            ? "border-accent-violet bg-accent-violet text-ink-950"
                            : "border-white/[0.15]"
                        )}
                      >
                        {checked ? <CheckCircle2 className="h-2.5 w-2.5" /> : null}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      <span className="font-mono text-[8px] uppercase text-ink-500">
                        {item.severity}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {error ? (
            <p className="mt-3 rounded-lg border border-accent-rose/20 bg-accent-rose/[0.06] px-3 py-2 text-[11px] text-accent-rose">
              {error}
            </p>
          ) : null}

          <p className="mt-3 text-[9.5px] leading-relaxed text-ink-500">
            Sending opens the next round on the same Magic Q&amp;A link. The client can answer
            whatever they know right now.
          </p>

          <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <GlowButton variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </GlowButton>
            <GlowButton type="submit" icon={Send} loading={sending} disabled={sending}>
              Send to client
            </GlowButton>
          </div>
        </form>
      </Modal>
    </>
  );
}
