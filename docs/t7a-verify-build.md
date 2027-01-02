# T7A verification build — build identity supply (F3.2/F3.1 prerequisite)

The verification app reads two build-time identifiers at runtime (in
`src/verification/VerificationApp.tsx`); they are inlined by Metro from
`process.env.EXPO_PUBLIC_*` at bundle time. To reach the **remote EAS cloud
builder** (so the on-device evidence carries an exact-build association and a
stable campaign id), they must be supplied through EAS Build's **cloud
environment mechanism**, not local shell exports alone — a `export` in a local
terminal does not exist in the remote build worker.

## Recommended mechanism: EAS Build environment variables

`EXPO_PUBLIC_*` inlining happens during the Metro bundle step, which runs **on
the EAS cloud builder**. Supply both as EAS Build environment variables for the
exact authorized preview build. EAS applies project-level environment
variables from the EAS project (set via the Expo dashboard → Build Settings →
Environment Variables, or `eas env:create`), and they are available to every
EAS build on that project. Setting them there guarantees they are present in
the remote builder for the authorized SHA.

- `EXPO_PUBLIC_T7A_BUILD_COMMIT` — the exact git commit SHA being built.
  Set it to the exact authorized `t7a-verify` SHA before submitting the build.
- `EXPO_PUBLIC_T7A_PHASE` — a stable, human-readable campaign/phase id shared
  across all exports of the campaign (e.g. `t7a-verify-initial`), so
  before/after-restart exports correlate. Do not rotate within a campaign.

## Alternative: per-profile env in `eas.json` (committed)

A reproducible, committed option is to pin the values in the EAS build profile:

```json
{
  "cli": { "version": ">= 13.0.0", "appVersionSource": "local" },
  "build": {
    "preview": {
      "distribution": "internal",
      "android": { "buildType": "apk" },
      "env": {
        "EXPO_PUBLIC_T7A_PHASE": "t7a-verify-initial",
        "EXPO_PUBLIC_T7A_BUILD_COMMIT": "<exact-sha>"
      }
    }
  }
}
```

Use ONLY the exact authorized commit SHA in place of `<exact-sha>` for the
build; keep `EXPO_PUBLIC_T7A_PHASE` fixed across the campaign.

## Why not plain local exports

`export EXPO_PUBLIC_...` in a shell only sets the variable in that shell; the
EAS cloud builder is a separate process/worker and does not see it. The value
must be provided to EAS (project environment variables or `eas.json` profile
`env`) so it is present at Metro bundle time on the worker.

## Constraint

No remote EAS project/configuration change has been made and none will be made
until separately authorized. This document only specifies the mechanism for the
authorized build step. The built APK's `build.commit` and `run.phaseId` are
inlined at bundle time, are fixed for that exact artifact, and are reproducible
for the exact authorized revision.
