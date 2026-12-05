/**
 * Zero-dependency, zero-latency risk lexicon.
 * Every rule is a signal — not a verdict. The AI layer does the reasoning;
 * this pass gives the freelancer an instant mirror while they paste.
 */
export const TOXIC_RULES = [
  {
    id: "fixed-price",
    label: "Fixed price anchor",
    severity: "medium",
    pattern: /(?:[$€£]\s?\d[\d,]*(?:\.\d+)?)/,
    why: "A single number with no deliverable list becomes the ceiling for everything the client can imagine.",
    ask: "What exactly is included for that number, and what triggers a change order?",
  },
  {
    id: "urgency",
    label: "Compressed timeline",
    severity: "high",
    pattern:
      /\b(asap|as soon as possible|as soon as you can|urgent(?:ly)?|immediately|right away|by (?:eod|cob|tonight|tomorrow)|end of (?:the )?(?:day|week)|this week|next week)\b/i,
    why: "Urgency without a locked deliverable list is the fastest route to unpaid overtime.",
    ask: "What is the hard launch date, and which deliverables sit inside that window?",
  },
  {
    id: "underestimation",
    label: "Effort minimisation",
    severity: "high",
    pattern:
      /\b(simple|quick|easy|effortless|straightforward|tiny|small (?:job|task|project)|just a (?:few|quick|small|simple))\b/i,
    why: "\"Simple\" is a feeling, not a specification. It hides integrations, edge cases and QA.",
    ask: "Which screens, flows and integrations make this \"simple\" build?",
  },
  {
    id: "clone",
    label: "Clone / copy request",
    severity: "high",
    pattern:
      /\b(clone|copy|replica|knock-?off)\s+(?:of|like)\b|\b(?:exact|identical)\s+(?:copy|clone)\b|\bclone\b/i,
    why: "A clone of a mature product is a multi-year surface area sold as a single build.",
    ask: "Which specific behaviours of that product are in scope for v1 — and which are explicitly out?",
  },
  {
    id: "flexible-budget",
    label: "Unpriced budget",
    severity: "critical",
    pattern:
      /\bflexible budget\b|\bbudget (?:is )?flexible\b|\bopen (?:on|to) (?:the )?budget\b|\bcompetitive (?:rate|budget|price)\b|\bwe can (?:figure|work) (?:out|around) (?:the )?budget\b/i,
    why: "A flexible budget is usually a soft ceiling with no ceiling. You cannot price risk you cannot measure.",
    ask: "What is the approved budget range, and what triggers a change order above it?",
  },
  {
    id: "revisions",
    label: "Unbounded revisions",
    severity: "critical",
    pattern:
      /\bunlimited revisions?\b|\b(?:as many|endless|infinite) revisions?\b|\buntil (?:we'?re|you'?re|i'?m) (?:happy|satisfied)\b|\brevisions? until\b/i,
    why: "Unlimited revision clauses transfer all subjective risk onto you, forever.",
    ask: "How many revision rounds are included, and what counts as a new request?",
  },
  {
    id: "subjective",
    label: "Subjective acceptance",
    severity: "high",
    pattern:
      /\bwe'?ll know it when we see it\b|\bmake it pop\b|\bwow factor\b|\bworld[- ]class\b|\bmodern but\b|\bcan'?t explain\b|\byou'?ll know\b/i,
    why: "If acceptance cannot be described, it cannot be tested — and it can always be rejected.",
    ask: "What does a successful outcome look like, in observable terms, for sign-off?",
  },
  {
    id: "deferred-payment",
    label: "Deferred / soft payment",
    severity: "critical",
    pattern:
      /\b(?:exposure|equity|revenue share|royalt(?:y|ies))\b|\blong[- ]term (?:work|partnership|relationship)\b|\bfuture (?:work|projects?)\b|\bmore projects? (?:later|after)\b|\bongoing relationship\b/i,
    why: "Future work is not consideration. Exposure does not cover your rent this month.",
    ask: "What is the cash fee and payment schedule for this phase, independent of future work?",
  },
  {
    id: "scope-creep",
    label: "Scope creep language",
    severity: "high",
    pattern:
      /\b(?:a few|some) (?:more|extra|small) (?:things|features|tweaks|changes|additions)\b|\bwhile you'?re at it\b|\bcan you also\b|\bjust add\b|\bintegrate with everything\b|\ball platforms\b|\bevery device\b|\bfull feature set\b/i,
    why: "Open-ended add-ons are change requests waiting to be framed as \"part of the original scope\".",
    ask: "Which features belong in this paid phase, and how are additions priced?",
  },
  {
    id: "undecided",
    label: "Undecided requirement",
    severity: "high",
    pattern:
      /\b(?:tbd|tbc|to be (?:decided|confirmed|determined)|not sure yet|figure (?:it|that) out later|decide later|will share (?:more )?later|open to ideas)\b/i,
    why: "Decisions deferred to delivery become rework. You would be absorbing their indecision.",
    ask: "Who makes the final decision on this, and by what date?",
  },
  {
    id: "budget-pressure",
    label: "Budget pressure",
    severity: "medium",
    pattern:
      /\b(?:small|tight|limited) budget\b|\bnot much budget\b|\bcheap(?:er|est)?\b|\baffordable\b|\bdiscount\b/i,
    why: "A budget that is described only as small usually comes with enterprise expectations.",
    ask: "What is the actual number, and what is the minimum viable outcome for it?",
  },
  {
    id: "no-spec",
    label: "No specification",
    severity: "high",
    pattern:
      /\b(?:no spec|no brief|nothing formal|rough idea|in my head|just an idea)\b/i,
    why: "Discovery is real work. Doing it for free makes you the unpaid product manager.",
    ask: "Is discovery/scoping a separately paid phase before build?",
  },
  {
    id: "borrowed-reference",
    label: "Borrowed reference",
    severity: "medium",
    pattern:
      /\b(?:like|similar to|inspired by|same as|just like|the next)\s+[A-Z][A-Za-z0-9.&'-]{2,}/,
    why: "A logo is not a spec. References need to be translated into concrete requirements.",
    ask: "Which exact elements of that reference do you want, and which should we deliberately avoid?",
  },
  {
    id: "tweaks",
    label: "Minimised change",
    severity: "medium",
    pattern:
      /\ba few tweaks?\b|\bminor (?:changes|tweaks|edits)\b|\bquick (?:fix|turnaround|change)\b/i,
    why: "\"A few tweaks\" can mean a redesign once it reaches feedback. Estimation needs specifics.",
    ask: "What exactly changes, on which screens, and is this inside the current statement of work?",
  },
  {
    id: "ownership-gap",
    label: "Ownership gap",
    severity: "high",
    pattern:
      /\b(?:you (?:own|handle|take care of) (?:it|everything)|we'?ll figure out (?:the )?(?:hosting|domain|ownership|legal))\b/i,
    why: "Hosting, domains, legal and maintenance are recurring obligations. Someone must own them on day one.",
    ask: "Who owns hosting, domain, maintenance and content after handover?",
  },
  {
    id: "skip-qa",
    label: "Quality work removed",
    severity: "medium",
    pattern:
      /\b(?:no need for|skip) (?:testing|qa|security|docs|documentation)\b/i,
    why: "Testing and documentation are not optional garnish. Removing them shifts the risk to you.",
    ask: "What quality bar and handover documentation are expected before final payment?",
  },
];

export const SEVERITY_STYLES = {
  critical: {
    label: "Critical",
    text: "text-accent-rose",
    border: "border-accent-rose/25",
    bg: "bg-accent-rose/[0.08]",
    dot: "bg-accent-rose",
    hex: "#ff6e8a",
  },
  high: {
    label: "High",
    text: "text-accent-amber",
    border: "border-accent-amber/25",
    bg: "bg-accent-amber/[0.08]",
    dot: "bg-accent-amber",
    hex: "#ffbe7a",
  },
  medium: {
    label: "Medium",
    text: "text-accent-cyan",
    border: "border-accent-cyan/20",
    bg: "bg-accent-cyan/[0.06]",
    dot: "bg-accent-cyan",
    hex: "#4fe3e8",
  },
  low: {
    label: "Low",
    text: "text-ink-300",
    border: "border-white/10",
    bg: "bg-white/[0.04]",
    dot: "bg-ink-300",
    hex: "#8b93ad",
  },
};

function makeGlobal(rule) {
  return new RegExp(rule.pattern.source, rule.pattern.flags.includes("i") ? "gi" : "g");
}

/**
 * Returns non-overlapping hits in document order. Longest match wins at a
 * position so "flexible budget" isn't split into "budget".
 */
export function detectRisks(text = "") {
  if (!text || typeof text !== "string") return [];
  const hits = [];

  for (const rule of TOXIC_RULES) {
    const regex = makeGlobal(rule);
    let match;
    let guard = 0;
    while ((match = regex.exec(text)) !== null) {
      guard += 1;
      if (guard > 200) break;
      if (!match[0]) {
        regex.lastIndex += 1;
        continue;
      }
      hits.push({
        start: match.index,
        end: match.index + match[0].length,
        phrase: match[0],
        rule,
      });
    }
  }

  hits.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start));

  const kept = [];
  let cursor = -1;
  for (const hit of hits) {
    if (hit.start >= cursor) {
      kept.push(hit);
      cursor = hit.end;
    }
  }
  return kept;
}

export function riskSummary(hits = []) {
  const counts = new Map();
  for (const hit of hits) {
    const entry = counts.get(hit.rule.id) || { rule: hit.rule, count: 0 };
    entry.count += 1;
    counts.set(hit.rule.id, entry);
  }
  return [...counts.values()].sort((a, b) => b.count - a.count);
}

/** Handwritten red margin notes, one per flagged pattern. */
export const MARGIN_NOTES = {
  urgency: "COMPRESSED TIMELINE",
  underestimation: "SCOPE UNDEFINED",
  clone: "SCOPE UNDEFINED",
  "flexible-budget": "PRICE MISSING",
  revisions: "UNBOUNDED REVISIONS",
  subjective: "NEEDS CLARIFICATION",
  "deferred-payment": "UNPAID RISK",
  "scope-creep": "SCOPE CREEP",
  undecided: "UNDECIDED",
  "budget-pressure": "BUDGET RISK",
  "no-spec": "NO SPEC",
  "borrowed-reference": "AMBIGUOUS REFERENCE",
  tweaks: "CREEP RISK",
  "ownership-gap": "OWNERSHIP GAP",
  "skip-qa": "UNPRICED QA",
};
