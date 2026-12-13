import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  FileSignature,
  Fingerprint,
  Loader2,
  Printer,
  ShieldAlert,
} from "lucide-react";
import Modal from "./ui/Modal";
import ActionModal from "./ui/ActionModal";
import GlowButton, { buttonStyles } from "./ui/GlowButton";
import { useToast } from "./Toast";
import { api, ApiError } from "../lib/api";
import { cn, copyText, timeAgo } from "../lib/utils";

function escapeHtml(value = "") {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Tiny inline renderer: **bold** and `code` only. No dependency, no HTML injection. */
function inline(text) {
  const parts = String(text).split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.filter(Boolean).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={index} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code
          key={index}
          className="rounded bg-white/[0.07] px-1 py-0.5 font-mono text-[10.5px] text-accent-cyan"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={index}>{part}</span>;
  });
}

function MarkdownView({ markdown }) {
  const blocks = useMemo(() => {
    const lines = String(markdown || "").split("\n");
    const out = [];
    let list = [];

    const flush = () => {
      if (list.length) {
        out.push({ type: "ul", items: [...list] });
        list = [];
      }
    };

    lines.forEach((line) => {
      const trimmed = line.trimEnd();
      if (!trimmed.trim()) {
        flush();
        return;
      }
      if (trimmed.startsWith("- ")) {
        list.push(trimmed.slice(2));
        return;
      }
      flush();
      if (trimmed.startsWith("### ")) out.push({ type: "h3", text: trimmed.slice(4) });
      else if (trimmed.startsWith("## ")) out.push({ type: "h2", text: trimmed.slice(3) });
      else if (trimmed.startsWith("# ")) out.push({ type: "h1", text: trimmed.slice(2) });
      else if (trimmed.startsWith("> ")) out.push({ type: "quote", text: trimmed.slice(2) });
      else if (trimmed === "---") out.push({ type: "hr" });
      else if (trimmed.startsWith("<!--")) return;
      else out.push({ type: "p", text: trimmed });
    });
    flush();
    return out;
  }, [markdown]);

  return (
    <div className="space-y-2.5 text-[12px] leading-relaxed text-ink-200">
      {blocks.map((block, index) => {
        if (block.type === "h1") {
          return (
            <h2 key={index} className="text-[19px] font-semibold tracking-[-0.02em] text-white">
              {block.text}
            </h2>
          );
        }
        if (block.type === "h2") {
          return (
            <h3
              key={index}
              className="mt-4 border-b border-white/[0.07] pb-1.5 text-[13px] font-semibold uppercase tracking-[0.08em] text-ink-100"
            >
              {block.text}
            </h3>
          );
        }
        if (block.type === "h3") {
          return (
            <h4 key={index} className="mt-3 text-[12px] font-semibold text-ink-100">
              {block.text}
            </h4>
          );
        }
        if (block.type === "ul") {
          return (
            <ul key={index} className="space-y-1 pl-1">
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex} className="flex gap-2">
                  <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-ink-500" />
                  <span>{inline(item)}</span>
                </li>
              ))}
            </ul>
          );
        }
        if (block.type === "quote") {
          return (
            <blockquote
              key={index}
              className="border-l-2 border-accent-lime/40 bg-accent-lime/[0.04] px-3 py-2 text-[11.5px] text-ink-200"
            >
              {inline(block.text)}
            </blockquote>
          );
        }
        if (block.type === "hr") {
          return <hr key={index} className="border-white/[0.08]" />;
        }
        return (
          <p key={index} className="text-[12px]">
            {inline(block.text)}
          </p>
        );
      })}
    </div>
  );
}

function markdownToHtml(markdown) {
  const lines = String(markdown || "").split("\n");
  const html = [];
  let inList = false;
  const closeList = () => {
    if (inList) {
      html.push("</ul>");
      inList = false;
    }
  };
  const inlineHtml = (text) =>
    escapeHtml(text)
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/`([^`]+)`/g, "<code>$1</code>");

  lines.forEach((line) => {
    const trimmed = line.trimEnd();
    if (!trimmed.trim()) {
      closeList();
      return;
    }
    if (trimmed.startsWith("<!--")) return;
    if (trimmed.startsWith("- ")) {
      if (!inList) {
        html.push("<ul>");
        inList = true;
      }
      html.push(`<li>${inlineHtml(trimmed.slice(2))}</li>`);
      return;
    }
    closeList();
    if (trimmed.startsWith("### ")) html.push(`<h3>${inlineHtml(trimmed.slice(4))}</h3>`);
    else if (trimmed.startsWith("## ")) html.push(`<h2>${inlineHtml(trimmed.slice(3))}</h2>`);
    else if (trimmed.startsWith("# ")) html.push(`<h1>${inlineHtml(trimmed.slice(2))}</h1>`);
    else if (trimmed.startsWith("> ")) html.push(`<blockquote>${inlineHtml(trimmed.slice(2))}</blockquote>`);
    else if (trimmed === "---") html.push("<hr />");
    else html.push(`<p>${inlineHtml(trimmed)}</p>`);
  });
  closeList();
  return html.join("\n");
}

// ── Executive print template ─────────────────────────────────────────────────
// Pure DOM + CSS: no PDF package, no canvas, no server render. The browser's
// own print dialog turns this into a paper contract.
const DATE_KEYS = ["deadline", "date", "timeline", "launch", "milestone", "delivery", "schedule"];
const MONEY_KEYS = [
  "budget",
  "price",
  "fee",
  "cost",
  "payment",
  "rate",
  "invoice",
  "deposit",
  "upfront",
];
const REVISION_KEYS = [
  "revision",
  "round",
  "acceptance",
  "sign-off",
  "sign off",
  "approval",
  "iteration",
];

function collect(items, keys) {
  return items.filter((item) => {
    const haystack = `${item.label || ""} ${item.detail || ""}`.toLowerCase();
    return keys.some((key) => haystack.includes(key));
  });
}

// Raw extraction keys are lowercase ("deployment environment"). The printed
// contract reads them in clean Title Case, with known acronyms kept uppercase.
const ACRONYMS = new Set([
  "api",
  "cms",
  "crm",
  "seo",
  "qa",
  "ui",
  "ux",
  "mvp",
  "saas",
  "ios",
  "sms",
  "pdf",
  "sdk",
  "cdn",
  "url",
  "urls",
]);
const SEVERITY_LEVELS = ["critical", "high", "medium", "low"];

function titleCase(value = "") {
  return String(value)
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .map((word) =>
      word
        .split(/([/-])/)
        .map((part) => {
          if (!part || part === "/" || part === "-") return part;
          const lower = part.toLowerCase();
          if (ACRONYMS.has(lower)) return lower.toUpperCase();
          return part.charAt(0).toUpperCase() + part.slice(1);
        })
        .join("")
    )
    .join(" ");
}

function severityPill(raw) {
  const lowered = String(raw || "medium").trim().toLowerCase();
  const level = SEVERITY_LEVELS.includes(lowered) ? lowered : "medium";
  return `<span class="sev sev-${level}">${level}</span>`;
}

function printRow(label, value, note) {
  const extra = note
    ? `<div class="cell-note">${escapeHtml(note)}</div>`
    : "";
  return `<tr><th>${escapeHtml(titleCase(label))}${extra}</th><td>${escapeHtml(value)}</td></tr>`;
}

function printTable(rows, empty) {
  if (!rows.length) return `<p class="empty">${escapeHtml(empty)}</p>`;
  // Fixed 32 / 68 split: the variable column holds the short label, the answer
  // column takes the long text. Colgroup widths win over any table CSS.
  return `<table class="grid"><colgroup><col style="width:32%"><col style="width:68%"></colgroup><tbody>${rows.join("")}</tbody></table>`;
}

function shortDate(value) {
  const date = new Date(value || "");
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function buildPrintDoc({ snapshot, project }) {
  const analysis = project?.analysis || {};
  const confirmed = (analysis.confirmed || []).map((item) => ({
    id: item.id,
    label: item.label || "Scope detail",
    detail: item.resolved_value || item.detail || item.answer || "",
    question: item.question || "",
    source: item.source || "",
  }));
  const risks = snapshot?.unresolved_risks || [];
  const forced = Boolean(snapshot?.forced_override);
  const score = snapshot?.scope_health_score;
  const hash = String(snapshot?.content_hash || "");
  const answers = confirmed.filter((item) => item.source === "client" && item.detail);

  const masthead = `
    <header class="mast">
      <p class="kicker">BriefReady · Scope-Lock Contract</p>
      <h1>Statement of Work &amp; Scope Lock</h1>
      <p class="lede">A signed snapshot of the confirmed commercial terms, the scope boundaries and every unpriced variable for this engagement.</p>
      <div class="metagrid">
        <div><span>Project</span><strong>${escapeHtml(project?.title || "Untitled brief")}</strong></div>
        <div><span>Client</span><strong>${escapeHtml(project?.client_name || "Unnamed client")}</strong></div>
        <div><span>Issued</span><strong>${escapeHtml(shortDate(snapshot?.created_at))}</strong></div>
        <div><span>Version</span><strong>v${escapeHtml(String(snapshot?.version ?? 1))}${forced ? " · forced override" : ""}</strong></div>
        <div><span>Scope Health</span><strong>${score === null || score === undefined ? "not scored" : `${escapeHtml(String(score))} / 100`}</strong></div>
        <div><span>Risk override</span><strong>${forced ? "Applied" : "None"}</strong></div>
        <div class="wide"><span>Scope-Lock SHA-256</span><code>${escapeHtml(hash.slice(0, 32))}${hash.length > 32 ? "…" : ""}</code></div>
      </div>
    </header>`;

  const deliverables = printTable(
    confirmed.map((item) => printRow(item.label, item.detail || "Confirmed in scope", item.source === "client" ? "Client-confirmed" : "")),
    "No deliverable has been confirmed in writing yet."
  );

  const outOfScope = risks.length
    ? `<ul class="plain">${risks
        .map((risk) => `<li>${escapeHtml(titleCase(risk.label || "Scope detail"))}</li>`)
        .join("")}</ul>`
    : `<p class="empty">Nothing is listed as excluded. The scope boundaries above are the full contract.</p>`;

  const timeline = printTable(
    collect(confirmed, DATE_KEYS).map((item) => printRow(item.label, item.detail)),
    "No dated milestone has been confirmed."
  );
  const money = printTable(
    collect(confirmed, MONEY_KEYS).map((item) => printRow(item.label, item.detail)),
    "No budget figure or payment schedule has been confirmed."
  );
  const revisions = printTable(
    collect(confirmed, REVISION_KEYS).map((item) => printRow(item.label, item.detail)),
    "No revision cap or acceptance test has been confirmed."
  );
  const qa = printTable(
    answers.map((item) =>
      printRow(item.label, item.detail, item.question ? `Asked: ${item.question}` : "")
    ),
    "No client Q&A answer has been confirmed yet."
  );

  const callout = forced
    ? `<aside class="callout">
        <h2>Assumed Risks &amp; Explicit Exclusions (Unpriced Variables)</h2>
        <p class="callout-lede">The provider accepted this scope with the variables below still open. They are <strong>excluded from the fixed price</strong> and are not committed deliverables. Any work needed to close them is a separate, chargeable change order.</p>
        <table class="grid exclusions">
          <colgroup><col style="width:26%"><col style="width:14%"><col style="width:60%"></colgroup>
          <thead><tr><th>Unpriced variable</th><th>Severity</th><th>Open question</th></tr></thead>
          <tbody>${risks
            .map(
              (risk) =>
                `<tr><td class="var">${escapeHtml(
                  titleCase(risk.label || "Scope detail")
                )}</td><td>${severityPill(risk.severity)}</td><td>${escapeHtml(
                  risk.question || "To be confirmed."
                )}</td></tr>`
            )
            .join("")}</tbody>
        </table>
      </aside>`
    : risks.length
      ? `<section><h2><span>5</span> Open Items</h2><p class="callout-lede">These variables were open when this snapshot was generated. They are not yet priced and must be closed before the scope is signed.</p>${outOfScope}</section>`
      : "";

  const fallback = confirmed.length
    ? ""
    : `<section><h2><span>1</span> Contract Body</h2>${markdownToHtml(snapshot?.markdown || "")}</section>`;

  return `
    ${masthead}
    ${fallback}
    <section>
      <h2><span>1</span> Confirmed Deliverables &amp; Scope Boundaries</h2>
      ${deliverables}
      <h3>Explicitly out of scope</h3>
      ${outOfScope}
    </section>
    <section>
      <h2><span>2</span> Timeline, Budget &amp; Payment Terms</h2>
      <h3>Timeline &amp; milestones</h3>
      ${timeline}
      <h3>Budget &amp; payment</h3>
      ${money}
    </section>
    <section>
      <h2><span>3</span> Revision &amp; Acceptance Criteria</h2>
      ${revisions}
    </section>
    <section>
      <h2><span>4</span> Client-Confirmed Q&amp;A Record</h2>
      ${qa}
    </section>
    ${callout}
    <section class="signatures">
      <h2>Signatures</h2>
      <p class="callout-lede">Both parties confirm the scope, the price and the exclusions above. Written changes need a new versioned snapshot.</p>
      <div class="sigrow">
        <div class="sig">
          <p class="sig-role">For the Client</p>
          <div class="sig-line"><span>Signature</span></div>
          <div class="sig-line"><span>Printed name</span></div>
          <div class="sig-line"><span>Date</span></div>
          <p class="sig-name">${escapeHtml(project?.client_name || "")}</p>
        </div>
        <div class="sig">
          <p class="sig-role">For the Provider</p>
          <div class="sig-line"><span>Signature</span></div>
          <div class="sig-line"><span>Printed name</span></div>
          <div class="sig-line"><span>Date</span></div>
          <p class="sig-name">${escapeHtml(project?.freelancer_email || "")}</p>
        </div>
      </div>
    </section>
    <footer class="docfoot">
      Scope-Lock SHA-256 <code>${escapeHtml(hash)}</code>
      <span>Generated by BriefReady · v${escapeHtml(String(snapshot?.version ?? 1))}</span>
    </footer>`;
}

const PRINT_STYLE = `
  #sow-print-root { display: none; }
  @media print {
    html, body.printing-sow { background: #ffffff !important; }
    body.printing-sow > *:not(#sow-print-root) { display: none !important; }
    body.printing-sow #sow-print-root {
      display: block !important;
      position: static;
      margin: 0;
      padding: 0;
      background: #ffffff !important;
      color: #111827;
      font-family: Georgia, "Times New Roman", serif;
      font-size: 10.5pt;
      line-height: 1.55;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    body.printing-sow #sow-print-root .mast {
      border-bottom: 2pt solid #111827;
      padding-bottom: 10pt;
      margin-bottom: 14pt;
    }
    body.printing-sow #sow-print-root .kicker {
      margin: 0 0 6pt;
      font-family: Helvetica, Arial, sans-serif;
      font-size: 7.5pt;
      font-weight: 700;
      letter-spacing: .2em;
      text-transform: uppercase;
      color: #4B5563;
    }
    body.printing-sow #sow-print-root h1 {
      margin: 0;
      font-size: 21pt;
      line-height: 1.15;
      letter-spacing: -.01em;
      color: #111827;
      break-after: avoid;
      page-break-after: avoid;
    }
    body.printing-sow #sow-print-root .lede {
      margin: 7pt 0 0;
      max-width: 150mm;
      font-size: 9.5pt;
      color: #4B5563;
    }
    body.printing-sow #sow-print-root .metagrid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6pt 14pt;
      margin-top: 12pt;
      padding-top: 9pt;
      border-top: 0.5pt solid #E5E7EB;
    }
    body.printing-sow #sow-print-root .metagrid div { break-inside: avoid; }
    body.printing-sow #sow-print-root .metagrid .wide { grid-column: 1 / -1; }
    body.printing-sow #sow-print-root .metagrid span {
      display: block;
      font-family: Helvetica, Arial, sans-serif;
      font-size: 6.8pt;
      font-weight: 700;
      letter-spacing: .14em;
      text-transform: uppercase;
      color: #4B5563;
    }
    body.printing-sow #sow-print-root .metagrid strong {
      display: block;
      margin-top: 1.5pt;
      font-size: 10pt;
      color: #111827;
    }
    body.printing-sow #sow-print-root .metagrid code, body.printing-sow #sow-print-root .docfoot code { font-family: "Courier New", monospace; font-size: 8pt; color: #111827; }
    body.printing-sow #sow-print-root section { margin: 0 0 13pt; }
    body.printing-sow #sow-print-root h2 {
      display: flex;
      gap: 6pt;
      align-items: baseline;
      margin: 0 0 6pt;
      padding-bottom: 3pt;
      border-bottom: 0.75pt solid #E5E7EB;
      font-family: Helvetica, Arial, sans-serif;
      font-size: 8.5pt;
      font-weight: 700;
      letter-spacing: .13em;
      text-transform: uppercase;
      color: #111827;
      break-after: avoid;
      page-break-after: avoid;
      break-inside: avoid;
    }
    body.printing-sow #sow-print-root h2 span { color: #4B5563; }
    body.printing-sow #sow-print-root h3 {
      margin: 9pt 0 3pt;
      font-family: Helvetica, Arial, sans-serif;
      font-size: 7.5pt;
      font-weight: 700;
      letter-spacing: .12em;
      text-transform: uppercase;
      color: #4B5563;
      break-after: avoid;
      page-break-after: avoid;
    }
    body.printing-sow #sow-print-root table {
      width: 100% !important;
      table-layout: fixed;
      border-collapse: collapse;
    }
    body.printing-sow #sow-print-root table.grid {
      width: 100% !important;
      margin: 0;
      font-size: 9pt;
      /* A long table may break between rows, never inside one. */
      break-inside: auto;
      page-break-inside: auto;
    }
    body.printing-sow #sow-print-root table.grid th,
    body.printing-sow #sow-print-root table.grid td {
      border: 0.5pt solid #E5E7EB;
      padding: 5pt 7pt;
      text-align: left;
      vertical-align: top;
      overflow-wrap: break-word;
      word-wrap: break-word;
      hyphens: auto;
    }
    body.printing-sow #sow-print-root table.grid th {
      font-family: Helvetica, Arial, sans-serif;
      font-size: 8pt;
      font-weight: 700;
      color: #111827;
      background: #F9FAFB;
    }
    body.printing-sow #sow-print-root table.grid td { color: #111827; }
    body.printing-sow #sow-print-root table.grid thead { display: table-header-group; }
    body.printing-sow #sow-print-root table.grid tfoot { display: table-footer-group; }
    body.printing-sow #sow-print-root table.grid thead th {
      font-size: 7pt;
      letter-spacing: .1em;
      text-transform: uppercase;
      color: #4B5563;
      background: #FFFFFF;
      border-bottom: 0.75pt solid #D1D5DB;
    }
    body.printing-sow #sow-print-root table.grid tr,
    body.printing-sow #sow-print-root .sow-row {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    body.printing-sow #sow-print-root table.exclusions td.var {
      font-family: Helvetica, Arial, sans-serif;
      font-size: 8.5pt;
      font-weight: 600;
    }
    body.printing-sow #sow-print-root .sev {
      display: inline-block;
      padding: 1.5pt 5pt;
      border-radius: 8pt;
      font-family: Helvetica, Arial, sans-serif;
      font-size: 6.5pt;
      font-weight: 700;
      letter-spacing: .08em;
      text-transform: uppercase;
      line-height: 1.35;
    }
    body.printing-sow #sow-print-root .sev-critical { background: #FEE2E2; color: #991B1B; }
    body.printing-sow #sow-print-root .sev-high { background: #FFEDD5; color: #9A3412; }
    body.printing-sow #sow-print-root .sev-medium { background: #FEF3C7; color: #92400E; }
    body.printing-sow #sow-print-root .sev-low { background: #F3F4F6; color: #4B5563; }
    body.printing-sow #sow-print-root .cell-note {
      margin-top: 2pt;
      font-family: Georgia, serif;
      font-size: 7.5pt;
      font-style: italic;
      font-weight: 400;
      color: #4B5563;
    }
    body.printing-sow #sow-print-root ul.plain { margin: 0 0 0 14pt; padding: 0; }
    body.printing-sow #sow-print-root ul.plain li { margin: 1.5pt 0; color: #111827; }
    body.printing-sow #sow-print-root .empty {
      margin: 0;
      font-size: 9pt;
      font-style: italic;
      color: #4B5563;
    }
    body.printing-sow #sow-print-root .callout {
      margin: 0 0 14pt;
      padding: 11pt 13pt;
      border: 0.5pt solid #FDE68A;
      border-left: 3pt solid #D97706;
      background: #FFFBEB !important;
      /* The box may split between rows; rows and headings stay whole. */
      break-inside: auto;
      page-break-inside: auto;
    }
    body.printing-sow #sow-print-root .callout h2 {
      border: 0;
      margin-bottom: 4pt;
      color: #92400E;
    }
    body.printing-sow #sow-print-root .callout-lede { margin: 0 0 6pt; font-size: 9pt; color: #4B5563; }
    body.printing-sow #sow-print-root .callout table.grid {
      width: 100% !important;
      table-layout: fixed;
      background: #FFFFFF !important;
      margin-top: 6pt;
    }
    body.printing-sow #sow-print-root .callout table.grid th,
    body.printing-sow #sow-print-root .callout table.grid td {
      border: 0.5pt solid #E5E7EB;
      background: #FFFFFF !important;
    }
    body.printing-sow #sow-print-root .callout h2 { break-after: avoid; page-break-after: avoid; }
    body.printing-sow #sow-print-root .signatures {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    body.printing-sow #sow-print-root .sigrow {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 14pt;
      margin-top: 8pt;
    }
    body.printing-sow #sow-print-root .sig { break-inside: avoid; }
    body.printing-sow #sow-print-root .sig-role {
      margin: 0 0 10pt;
      font-family: Helvetica, Arial, sans-serif;
      font-size: 7.5pt;
      font-weight: 700;
      letter-spacing: .12em;
      text-transform: uppercase;
      color: #4B5563;
    }
    body.printing-sow #sow-print-root .sig-line {
      display: flex;
      align-items: flex-end;
      gap: 5pt;
      margin-bottom: 12pt;
      border-bottom: 0.75pt solid #111827;
      padding-bottom: 2pt;
    }
    body.printing-sow #sow-print-root .sig-line span {
      font-family: Helvetica, Arial, sans-serif;
      font-size: 6.5pt;
      letter-spacing: .1em;
      text-transform: uppercase;
      color: #4B5563;
    }
    body.printing-sow #sow-print-root .sig-name { margin: 0; font-size: 8.5pt; color: #4B5563; }
    body.printing-sow #sow-print-root .docfoot {
      display: flex;
      justify-content: space-between;
      gap: 10pt;
      margin-top: 12pt;
      padding-top: 6pt;
      border-top: 0.5pt solid #E5E7EB;
      font-family: Helvetica, Arial, sans-serif;
      font-size: 7pt;
      color: #4B5563;
      break-inside: avoid;
    }
    body.printing-sow #sow-print-root blockquote {
      margin: 4pt 0;
      padding: 4pt 8pt;
      border-left: 2pt solid #E5E7EB;
      color: #4B5563;
    }
    @page { size: A4; margin: 16mm 15mm; }
  }
`;

function printSow({ snapshot, project }) {
  document.getElementById("sow-print-style")?.remove();
  document.getElementById("sow-print-root")?.remove();

  const style = document.createElement("style");
  style.id = "sow-print-style";
  style.textContent = PRINT_STYLE;

  const root = document.createElement("div");
  root.id = "sow-print-root";
  // Every value is escaped by the builder; no raw HTML reaches the document.
  root.innerHTML = buildPrintDoc({ snapshot, project });

  document.head.appendChild(style);
  document.body.appendChild(root);
  document.body.classList.add("printing-sow");

  const cleanup = () => {
    document.body.classList.remove("printing-sow");
    root.remove();
    style.remove();
    window.removeEventListener("afterprint", cleanup);
  };
  window.addEventListener("afterprint", cleanup);
  window.print();
  setTimeout(cleanup, 4000);
}

export default function SowPanel({ project, onGenerated }) {
  const { toast } = useToast();
  const [generating, setGenerating] = useState(false);
  const [snapshot, setSnapshot] = useState(null);
  const [conflict, setConflict] = useState(null);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const analysis = project?.analysis;
  const blocked = (analysis?.missing?.length || 0) > 0 || (analysis?.health_score ?? 0) < 68;

  async function generate(force = false) {
    if (generating || !project?.id) return;
    setGenerating(true);
    try {
      const result = await api.generateSow(project.id, { force });
      setSnapshot(result);
      setConflict(null);
      setOpen(true);
      onGenerated?.();
      toast({
        title: `SOW v${result.version} compiled`,
        description: force
          ? "Every open variable is stamped as an explicit exclusion."
          : "The scope-lock hash is ready to share.",
        type: "success",
      });
    } catch (requestError) {
      const detail = requestError instanceof ApiError ? requestError.details?.detail : null;
      if (requestError?.status === 409 && detail?.blocking) {
        setConflict(detail);
      } else {
        toast({
          title: "Could not compile the contract",
          description: requestError.message,
          type: "error",
        });
      }
    } finally {
      setGenerating(false);
    }
  }

  async function copyMarkdown() {
    if (!snapshot) return;
    const ok = await copyText(snapshot.markdown);
    setCopied(ok);
    if (ok) setTimeout(() => setCopied(false), 2000);
    toast({
      title: ok ? "Markdown copied" : "Copy blocked",
      description: ok ? "Paste it into your contract tool." : "Select the text and copy manually.",
      type: ok ? "success" : "error",
    });
  }

  function downloadMarkdown() {
    if (!snapshot) return;
    const slug = (project?.title || "statement-of-work")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60);
    const blob = new Blob([snapshot.markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${slug || "statement-of-work"}-v${snapshot.version}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <section className="glass rounded-2xl p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-[10px] border border-accent-cyan/20 bg-accent-cyan/[0.07] text-accent-cyan">
            <FileSignature className="h-4 w-4" />
          </span>
          <span className="text-[9.5px] font-semibold uppercase tracking-[0.17em] text-ink-300">
            Scope-lock contract
          </span>
          {project?.sow_version ? (
            <span className="ml-auto rounded-full border border-accent-cyan/20 bg-accent-cyan/[0.07] px-2 py-0.5 font-mono text-[8.5px] text-accent-cyan">
              v{project.sow_version}
            </span>
          ) : (
            <span className="ml-auto rounded-full border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[8.5px] text-ink-400">
              Not compiled
            </span>
          )}
        </div>

        <p className="mt-2.5 text-[10.5px] leading-relaxed text-ink-400">
          Compiles the brief, the confirmed answers and every open risk into one signed
          Statement of Work with a SHA-256 scope lock.
        </p>

        <div className="mt-3 flex gap-2">
          <GlowButton
            variant="secondary"
            size="sm"
            icon={generating ? undefined : FileSignature}
            loading={generating}
            onClick={() => generate(false)}
            disabled={!analysis}
            className="flex-1"
          >
            Generate SOW
          </GlowButton>
          {project?.sow_version ? (
            <button
              type="button"
              onClick={async () => {
                try {
                  const latest = await api.getLatestSow(project.id);
                  setSnapshot(latest);
                  setOpen(true);
                } catch (requestError) {
                  toast({
                    title: "No contract to open",
                    description: requestError.message,
                    type: "error",
                  });
                }
              }}
              className="inline-flex h-9 items-center justify-center rounded-[10px] border border-white/[0.08] bg-white/[0.03] px-2.5 text-[11px] text-ink-300 transition hover:text-white"
            >
              View v{project.sow_version}
            </button>
          ) : null}
        </div>

        {blocked && analysis ? (
          <p className="mt-2 flex items-start gap-1.5 text-[9.5px] leading-relaxed text-accent-amber/85">
            <AlertTriangle className="mt-0.5 h-2.5 w-2.5 shrink-0" />
            Open variables or a score below 68 will return the Risk Ultimatum first.
          </p>
        ) : null}
      </section>

      <ActionModal
        open={Boolean(conflict)}
        onClose={() => setConflict(null)}
        onConfirm={() => {
          setConflict(null);
          generate(true);
        }}
        icon={ShieldAlert}
        tone="danger"
        eyebrow="Risk ultimatum"
        title={`${conflict?.blocking?.length || 0} unpriced ${
          (conflict?.blocking?.length || 0) === 1 ? "variable blocks" : "variables block"
        } this contract`}
        description={
          conflict?.force_hint ||
          "Compile anyway and every open variable is stamped as an explicit exclusion in the contract."
        }
        confirmLabel="Override & stamp exclusions"
        cancelLabel="Keep clarifying"
        loading={generating}
      >
        {conflict?.blocking?.length ? (
          <ul className="mt-3 space-y-1.5 rounded-xl border border-accent-rose/15 bg-accent-rose/[0.04] p-3">
            {conflict.blocking.slice(0, 6).map((item) => (
              <li key={item.id} className="flex items-start gap-2 text-[11px] text-ink-200">
                <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-accent-rose" />
                <span>
                  {item.label}
                  <span className="ml-1.5 font-mono text-[8.5px] uppercase tracking-[0.08em] text-ink-500">
                    {item.severity}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </ActionModal>

      <Modal
        open={open && Boolean(snapshot)}
        onClose={() => setOpen(false)}
        size="xl"
        className="p-0"
        label="Statement of Work preview"
      >
        <div className="sticky top-0 z-10 border-b border-white/[0.07] bg-ink-950/85 px-5 py-3.5 backdrop-blur-xl">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-300">
              Statement of Work
            </span>
            <span className="rounded-full border border-accent-violet/25 bg-accent-violet/[0.08] px-2 py-0.5 font-mono text-[9px] text-accent-violet">
              v{snapshot?.version}
            </span>
            {snapshot?.forced_override ? (
              <span className="rounded-full border border-accent-amber/25 bg-accent-amber/[0.08] px-2 py-0.5 text-[8.5px] font-semibold uppercase tracking-[0.08em] text-accent-amber">
                Forced override
              </span>
            ) : null}
            <span
              title={snapshot?.content_hash}
              className="ml-auto flex items-center gap-1.5 font-mono text-[8.5px] text-ink-500"
            >
              <Fingerprint className="h-3 w-3 text-accent-lime/70" />
              SHA-256 {String(snapshot?.content_hash || "").slice(0, 16)}…
            </span>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <button type="button" onClick={copyMarkdown} className={buttonStyles("secondary", "xs")}>
              {copied ? <Check className="h-3 w-3 text-accent-lime" /> : <Copy className="h-3 w-3" />}
              {copied ? "Copied" : "Copy Markdown"}
            </button>
            <button type="button" onClick={downloadMarkdown} className={buttonStyles("secondary", "xs")}>
              <Download className="h-3 w-3" />
              Download .md
            </button>
            <button
              type="button"
              onClick={() => printSow({ snapshot, project })}
              className={buttonStyles("outline", "xs")}
            >
              <Printer className="h-3 w-3" />
              Export PDF
            </button>
            {generating ? (
              <span className="inline-flex items-center gap-1 text-[9.5px] text-ink-400">
                <Loader2 className="h-3 w-3 animate-spin" /> compiling
              </span>
            ) : null}
          </div>
        </div>

        <div className="px-5 py-5 sm:px-7">
          <div
            className={cn(
              "rounded-2xl border border-white/[0.07] bg-ink-950/45 p-4 sm:p-6",
              snapshot?.forced_override && "border-accent-amber/20"
            )}
          >
            <MarkdownView markdown={snapshot?.markdown || ""} />
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[9.5px] text-ink-500">
            <span>
              {(snapshot?.unresolved_risks || []).length} open{" "}
              {(snapshot?.unresolved_risks || []).length === 1 ? "variable" : "variables"} named in
              this snapshot.
            </span>
            <span className="font-mono">compiled {timeAgo(snapshot?.created_at)}</span>
          </div>
        </div>
      </Modal>
    </>
  );
}
