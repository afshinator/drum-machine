# drum-machine

Local-first React Native/Expo/React Native Web drum machine for native iOS/Android and desktop browsers. The canonical living project record (goals, approved decisions D1–D115, requirements, exclusions, verification gates) is `~/Downloads/drum-machine-architecture (3).md`; preserve its decisions and do not duplicate it here.

Engineering rules: strict TypeScript and Zod at untrusted boundaries; behavior-first tests with independently established expectations (D93); no production implementation, device tests, paid builds, dependency changes, issue publication or deployment without explicit owner authorization; do not modify the separate audio feasibility spike at `~/Documents/dev/drum-machine-audio-spike`.

## Agent skills

### Issue tracker

Issues and specs live in GitHub Issues (`afshinator/drum-machine`) via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default Matt Pocock triage roles: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout: root `GLOSSARY.md` and `docs/adr/`. See `docs/agents/domain.md`.
