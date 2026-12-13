from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, EmailStr, Field, field_validator, model_validator

ProjectStatus = Literal["drafting", "pending_client", "accepted", "declined"]
Severity = Literal["critical", "high", "medium", "low"]


class ProjectCreate(BaseModel):
    title: str = Field(min_length=1, max_length=140)
    client_name: str = Field(default="", max_length=120)
    brief_text: str = Field(default="", max_length=300000)

    @field_validator("title", "client_name", "brief_text", mode="before")
    @classmethod
    def _strip(cls, value):
        return value.strip() if isinstance(value, str) else value


class ProjectUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=140)
    client_name: str | None = Field(default=None, max_length=120)
    brief_text: str | None = Field(default=None, max_length=300000)
    status: ProjectStatus | None = None

    @field_validator("title", "client_name", "brief_text", mode="before")
    @classmethod
    def _strip(cls, value):
        return value.strip() if isinstance(value, str) else value


class AnalyzeRequest(BaseModel):
    # The schema only guards against absurd payloads; engine selection is the
    # router's job (see analyze_brief), so a long brief is no longer rejected here.
    text: str | None = Field(default=None, max_length=300000)

    @field_validator("text", mode="before")
    @classmethod
    def _strip(cls, value):
        return value.strip() if isinstance(value, str) else value


# ── Auth ─────────────────────────────────────────────────────────────────────


class OtpRequest(BaseModel):
    email: EmailStr


class OtpVerify(BaseModel):
    email: EmailStr
    code: str = Field(min_length=6, max_length=6)
    # claim=False validates the code without touching the caller's session or
    # burning the code. "Switch account" uses it as a pre-flight check so a typo
    # can never detach the workspace the person is already signed into.
    claim: bool = True

    @field_validator("code", mode="before")
    @classmethod
    def _digits(cls, value):
        cleaned = str(value or "").strip()
        if not cleaned.isdigit():
            raise ValueError("The verification code must be six digits.")
        return cleaned


class OtpSent(BaseModel):
    sent: bool
    channel: str
    dev_code: str | None = None
    expires_in: int


class OtpVerified(BaseModel):
    email: str
    claimed_projects: int
    total_projects: int = 0


class NameUpdate(BaseModel):
    name: str = Field(min_length=2, max_length=80)

    @field_validator("name", mode="before")
    @classmethod
    def _clean_name(cls, value):
        cleaned = " ".join(str(value or "").split())
        return cleaned


class NameUpdated(BaseModel):
    name: str
    email: str | None = None


class AuthMe(BaseModel):
    session_id: str
    email: str | None = None
    name: str | None = None


# ── Public client Q&A ────────────────────────────────────────────────────────


class AnswerSubmission(BaseModel):
    answers: dict[str, str] = Field(default_factory=dict)
    respondent_email: EmailStr | None = None

    @field_validator("answers")
    @classmethod
    def _clean_answers(cls, value: dict[str, str]) -> dict[str, str]:
        if len(value) > 40:
            raise ValueError("Too many answers submitted.")
        cleaned: dict[str, str] = {}
        for key, raw in value.items():
            if not isinstance(key, str) or len(key) > 64:
                continue
            if not isinstance(raw, str):
                continue
            text = " ".join(raw.split()).strip()
            if len(text) > 2000:
                raise ValueError("Each answer must be 2,000 characters or fewer.")
            if text:
                cleaned[key] = text
        if not cleaned:
            raise ValueError("Answer at least one question before submitting.")
        return cleaned


class PublicQuestion(BaseModel):
    id: str
    label: str
    question: str
    why: str | None = None
    severity: str = "high"
    kind: str
    answer: str | None = None


class PublicBrief(BaseModel):
    title: str
    client_name: str
    status: str
    health_score: int | None = None
    questions: list[PublicQuestion]
    total_questions: int
    answered_count: int
    already_submitted: bool
    submitted_at: str | None = None


class AnswerResult(BaseModel):
    health_score: int
    previous_health_score: int | None = None
    answered_count: int
    confirmed_count: int
    submitted_at: str


# ── Multi-turn negotiation ───────────────────────────────────────────────────


class QaReplyRequest(BaseModel):
    """One client turn, in either mode.

    ``answers`` is the Structured Form (question id -> free text). ``reply`` is
    the Quick Reply paragraph. ``notes`` is the optional counter-proposal box.
    The router composes one canonical reply text, so both modes run through the
    exact same evaluation path and cannot drift apart.
    """

    reply: str = Field(default="", max_length=4000)
    answers: dict[str, str] = Field(default_factory=dict)
    notes: str = Field(default="", max_length=2000)
    respondent_email: EmailStr | None = None

    @field_validator("reply", "notes", mode="before")
    @classmethod
    def _strip(cls, value):
        return " ".join(str(value or "").split()).strip()

    @field_validator("answers")
    @classmethod
    def _clean_answers(cls, value: dict[str, str]) -> dict[str, str]:
        if not isinstance(value, dict):
            return {}
        if len(value) > 40:
            raise ValueError("Too many answers submitted.")
        cleaned: dict[str, str] = {}
        for key, raw in value.items():
            if not isinstance(key, str) or not key or len(key) > 64:
                continue
            if not isinstance(raw, str):
                continue
            text = " ".join(raw.split()).strip()
            if len(text) > 2000:
                raise ValueError("Each answer must be 2,000 characters or fewer.")
            if text:
                cleaned[key] = text
        return cleaned

    @model_validator(mode="after")
    def _at_least_one(self):
        if not (self.reply.strip() or self.answers or self.notes.strip()):
            raise ValueError("Answer at least one question or write a reply.")
        return self


# The preview and the submit accept the same body. Keeping one model is what
# stops the live bar from disagreeing with what actually gets saved.
QaPreviewRequest = QaReplyRequest


class CounterRequest(BaseModel):
    # No minimum: the follow-up round is prepared automatically from the open
    # items, so the note is pure optional context.
    note: str = Field(default="", max_length=2000)
    target_item_ids: list[str] = Field(default_factory=list, max_length=40)

    @field_validator("note", mode="before")
    @classmethod
    def _strip_note(cls, value):
        return " ".join(str(value or "").split()).strip()


# ── Statement of Work ────────────────────────────────────────────────────────


class SowRequest(BaseModel):
    force: bool = False


class SowSnapshotOut(BaseModel):
    id: int | None = None
    brief_id: str
    version: int
    scope_health_score: int | None = None
    forced_override: bool = False
    unresolved_risks: list[dict] = Field(default_factory=list)
    markdown: str
    content_hash: str
    created_at: str


# ── AI extraction (strict) ───────────────────────────────────────────────────


class AIConfirmedItem(BaseModel):
    label: str = Field(min_length=2, max_length=90)
    detail: str = Field(min_length=2, max_length=260)


class AIQuestion(BaseModel):
    label: str = Field(min_length=2, max_length=90)
    question: str = Field(min_length=8, max_length=260)
    why: str = Field(min_length=8, max_length=260)
    # Required: every question must carry an impact tier so compute_health can
    # weight it. A response that omits severity fails validation and is repaired.
    severity: Severity = Field(
        ...,
        description="Impact tier: critical/high break the deal, medium is recoverable, low is cosmetic.",
    )


class AIExtraction(BaseModel):
    summary: str = Field(min_length=10, max_length=600)
    confirmed: list[AIConfirmedItem] = Field(min_length=1, max_length=6)
    unclear: list[AIQuestion] = Field(default_factory=list, max_length=5)
    missing: list[AIQuestion] = Field(default_factory=list, max_length=6)
    risk_flags: list[str] = Field(default_factory=list, max_length=6)
    verdict: str = Field(min_length=8, max_length=400)


# ── API output ───────────────────────────────────────────────────────────────


class ProjectOut(BaseModel):
    id: str
    title: str
    client_name: str
    status: str
    freelancer_email: str | None = None
    client_token: str
    health_score: int | None = None
    brief_text: str
    analysis: dict | None = None
    question_count: int = 0
    answered_count: int = 0
    client_submitted_at: str | None = None
    last_opened_at: str | None = None
    created_at: str
    updated_at: str
    # Round 3 additions. All defaulted, so every existing client keeps working.
    turns: list[dict[str, Any]] = Field(default_factory=list)
    similar_risks: list[dict[str, Any]] = Field(default_factory=list)
    memory_status: str = "unavailable"
    sow_version: int | None = None
    concessions: list[dict[str, Any]] = Field(default_factory=list)


class ProjectList(BaseModel):
    projects: list[ProjectOut]
