import { registerRootComponent } from 'expo';
import { VerificationApp } from './VerificationApp';

// Verify-only Expo entry. Selected by pointing the build at this file (e.g. a
// package.json "main" override or eas build --config) so the ordinary
// production entry (index.ts -> App.tsx) is untouched and never imports the
// verification harness.
registerRootComponent(VerificationApp);
