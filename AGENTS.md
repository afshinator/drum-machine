# drum-machine

Local-first React Native/Expo/React Native Web drum machine for native iOS/Android and desktop browsers. The owner-supplied canonical living project record owns approved decisions, status/evidence and owner instructions; the production GitHub repository is authoritative for actual code, committed documentation and tracker state when inspected. Verify the living record's current revision; pause and reconcile if sources are stale, unavailable or disagree. Do not duplicate or copy the living record here.

Before consequential work, read this file, `docs/engineering-quality.md`, relevant `GLOSSARY.md`/ADRs, installed skill instructions, the approved spec/ticket and the current living record. Follow `docs/engineering-quality.md` (repo derivative of living-record D116–D117) and the installed Matt Pocock skills plus Ponytail. Strict TypeScript and Zod at untrusted boundaries; exact production dependency pins are not approved (spike versions are candidates only; verify released-version compatibility at authorized scaffold). Public repo and issues hold safe references only — no machine paths, private evidence or living-record copies. Do not modify the separate audio feasibility spike repository.

Approval gates: no commit/push of docs or setup, issue publication, ticket creation, dependency change, implementation, device test/build, sample acquisition or deployment without explicit owner authorization. Never add co-authors to commits. Handoffs report the living-record revision used, commit/branch/tracker refs, deliverables, evidence, findings, outstanding gates and next owner decision. Shared visual styling stays in one authoritative RN StyleSheet-style/token source in `src/ui/styles/` per `docs/styling.md` and `docs/engineering-quality.md` §2 (D118); no styling packages without approval.

## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues (`afshinator/drum-machine`) via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default Matt Pocock triage roles: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout: root `GLOSSARY.md` and `docs/adr/`. See `docs/agents/domain.md`.
