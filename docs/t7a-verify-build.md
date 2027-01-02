# T7A verification build — build identity supply (F3.2/F3.1 prerequisite)

The verification app reads two build-time identifiers at runtime (in
`src/verification/VerificationApp.tsx`); they are inlined by Metro from
`process.env.EXPO_PUBLIC_*` at bundle time. For the **exact authorized EAS
preview build** these are supplied as EAS build environment variables so the
on-device evidence carries a reliable, exact build association and a stable
common test-run/phase id.

- `EXPO_PUBLIC_T7A_BUILD_COMMIT` — the **exact git commit SHA** that produced
  this exact long EAS preview build. Supply it as the EAS Build environment
  variable with the commit of the authorized SHA (e.g. the `t7a-verify` HEAD)
  at submit time. It must equal the SHA the exact-head preflight ran on.
- `EXPO_PUBLIC_T7A_PHASE` — a **stable common test-run/phase identifier** (e.g.
  `t7a-verify-initial`) shared across all exports of this verification campaign
  (before and after app restart) so before/after-restart evidence JSON exports
  correlate with each other. Do not rotate it within a campaign.

## How to supply on the EAS build (authorized) step

EAS Build reads `EXPO_PUBLIC_*` from the machine environment at bundle time.
Pass them when submitting the authorized preview build, e.g.:

```sh
export EXPO_PUBLIC_T7A_BUILD_COMMIT="$(git rev-parse HEAD)"
export EXPO_PUBLIC_T7A_PHASE="t7a-verify-initial"
npx eas-cli build --platform android --profile preview --non-interactive
```

Because `EXPO_PUBLIC_*` are inlined into the JS bundle at build time, the
built APK's evidence `build.commit` and `run.phaseId` are fixed for that exact
artifact — they cannot be spoofed after the build and are reproducible for the
exact authorized revision. No new persistence subsystem is introduced.
