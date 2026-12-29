# Shared cross-platform styling (D118)

Single authoritative styling area: `src/ui/styles/`.

- `tokens.ts` — typed design tokens (colors, typography, spacing, sizing); one definition per shared value.
- `appStyles.ts` (and later small, predictably named component/screen style files in the same directory) — named React Native `StyleSheet` declarations built from the tokens and consumed by RN/RNW.
- Components import from `src/ui/styles`; no static style literals, duplicated design values, per-platform stylesheets or inline static styling in component/domain/engine files.
- Runtime computed geometry (hit/playhead positions, measured widths) stays in presentation/projection logic, not in the stylesheet area.
- Necessary static platform variants or exceptions stay in this directory next to the shared definitions with a documented reason.
- Use framework-native StyleSheet mechanisms. No CSS-in-JS or styling packages without separate owner approval.
