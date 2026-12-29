# Engineering quality and verification protocol

Supplements the installed Matt Pocock skills and Ponytail. Code quality, architectural integrity and verifiable correctness are the highest-priority requirements for this project. Decision basis verified against living record revision 30 (D1–D118); this repo document is the concise operational derivative of the living record's D116–D117, not a second project specification or canonical record.

## 1. Evidence requirements

- Every consequential assertion needs independently verifiable supporting evidence: code references, named tests, reproducible commands, actual results, authoritative documentation.
- Reference stable symbols and relevant commit IDs rather than brittle line numbers.
- Distinguish verified results, assumptions, recommendations and unverified claims.
- A successful command, agent assertion or passing mock test is not proof of behaviour it does not verify.
- Never declare your own work correct merely because you completed it.

## 2. Engineering standards

- Deep, cohesive modules with narrow, meaningful interfaces.
- Strict TypeScript; Zod at untrusted boundaries.
- Musical domain logic independently testable from React, presentation, physical audio devices and platform APIs.
- Separate pure state transitions from side effects where appropriate.
- No speculative abstractions, unnecessary wrappers, redundant state, duplicated logic or premature generalization.
- Use existing libraries and framework capabilities instead of unnecessary custom infrastructure.
- Do not hardcode deployment destinations, machine-specific paths or unjustified resource limits.
- Shared visual styling (D118): keep one authoritative styling source in a clearly discoverable UI styling area with typed design tokens and named React Native StyleSheet-style declarations consumed by RN/RNW; no duplicated design values, scattered static inline styles, competing web/native stylesheets or styling libraries/CSS-in-JS without justification and approval. Runtime computed geometry stays in presentation/projection logic, not the stylesheet area; necessary static platform variants and exceptions stay centrally discoverable next to shared definitions with documented reasons; no theming/design-system mandate. Area and rules: `docs/styling.md` (`src/ui/styles/`).
- Apply Ponytail and the project's approved static analysis and formatting tools.
- Do not optimize for arbitrary file lengths, test counts or coverage percentages.

## 3. Definition of done by deliverable

| Deliverable | Required before acceptance |
|---|---|
| Research | Authoritative sources, reproducible evidence where applicable, alternatives, limitations, explicit conclusions. |
| Specification | Traceability to approved requirements, internally consistent scope, defined exclusions, test seams, verifiable acceptance criteria, review. |
| Implementation ticket | Clear deliverable, explicit dependencies, independently verifiable prerequisites, acceptance criteria, testing approach, bounded scope. |
| Implementation | Acceptance criteria satisfied, meaningful regression tests, relevant checks passing, code review completed, evidence attached. |
| Feasibility experiment | Reproducible environment, independent expectations, actual results, measurement limitations, explicit conclusion. |
| Integration | Interfaces and interactions verified together, regression checks completed, unresolved platform-specific limitations disclosed. |
| Documentation | Verified against authoritative sources and actual project state; no unsupported claims, stale references or duplicated sources of truth. |

## 4. Independent review

Implementation and verification are distinct responsibilities. For consequential deliverables, use a fresh-context review session with access to the original requirements, relevant code or documents and supporting evidence, not only the producing agent's summary. The reviewer looks for:

- Missing or incorrectly interpreted requirements.
- Scope creep and unnecessary complexity.
- Weak or circular test expectations.
- Architecture boundary violations.
- Data loss, race conditions and lifecycle failures.
- Unsupported completion claims.
- Regressions introduced by the proposed changes.

Resolve material findings and reverify the affected behaviour before declaring a deliverable ready. Use Matt Pocock's existing review workflow (`/code-review`) wherever applicable rather than inventing another review framework.

## 5. Testing expectations

- Tests verify behaviour, not implementation details.
- Expectations are independently established (hand-derived goldens, invariants, independent analyzers); review oracle changes independently from implementation and never auto-bless changed outputs.
- Include selective deliberate-fault demonstrations for consequential tests and negative cases, failure modes, cancellation, stale asynchronous completions and boundary conditions.
- Timing and audio expectations are derived independently of the implementation.
- Use deterministic headless tests where suitable; verify actual storage, native audio, browser and device behaviour separately.
- Never weaken a test to accommodate an incorrect implementation without explicit justification and review.

## 6. Workflow gates

Before advancing from one deliverable to the next: verify its definition of done; review it against its authoritative inputs; resolve material findings; report remaining limitations and evidence; obtain owner approval at the established workflow checkpoints.

Use GitHub's native blocking relationships for genuine ticket dependencies. Do not start blocked work or report it complete prematurely. Outstanding iOS verification never blocks unrelated work; all required iOS verification remains mandatory before V1 release.

Approval gates (no action without explicit owner authorization at each): docs/setup commit and push; specification acceptance and issue publication; ticket graph approval and issue publication plus native blocking-edge verification; implementation; physical/device runs and builds; sample acquisition; deployment. Never add co-authors to commits. A produced deliverable is not an accepted deliverable.

## 7. Reporting format

Keep reports concise: deliverable and status (PASS, FAIL, UNVERIFIED or BLOCKED); evidence; outstanding material findings; decisions requiring owner input; recommended next action. Avoid repetitive disposition lists and summaries of routine actions. Surface only information relevant to the owner's decisions.

## 8. Authority, session continuity and handoff

- Authority: the owner-supplied canonical living project record owns approved decisions, status/evidence and owner instructions; the production GitHub repository is authoritative for actual code, committed documentation and tracker state when inspected. Repository guidance is a derivative and must not duplicate or replace the living record.
- Durable project knowledge lives in version-controlled repo documentation (`AGENTS.md`, `docs/engineering-quality.md`, `docs/agents/*`, specs, ADRs, glossary) and the owner's living record — never only in chat history or model memory.
- Before consequential work, read `AGENTS.md`, this quality guidance, relevant `GLOSSARY.md`/ADRs, actual installed skill instructions, the approved spec/ticket and the current owner-supplied living record. After compaction, a new session or a harness switch, recover state by rereading these and verifying `git status`/`git log` and tracker state instead of trusting remembered summaries.
- Do not hardcode absolute personal paths, downloaded filename suffixes, a fixed living-record revision or deployment destinations. A spec/ticket/evidence report cites the actual revision it was reviewed against; update that basis only after reconciliation against the current owner-provided record.
- If sources are stale, unavailable or disagree, pause affected decisions and reconcile with the owner; the latest approved owner decision governs. Never silently replace a record with a stale copy or assume unavailable content.
- Public-data hygiene: keep private source history/evidence, machine paths and living-record copies out of the public repo and issues; approved spec/issues must be independently usable with safe references only.
- Record approvals, evidence and unresolved decisions in the repo document or living record that owns them; never silently reword an earlier approved decision.
- Handoff evidence: report the living-record revision used, actual commit/branch/tracker references, deliverables and material changes, findings, evidence, outstanding gates and next owner decision.
