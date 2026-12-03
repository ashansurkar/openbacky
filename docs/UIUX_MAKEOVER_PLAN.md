# Daylight Archive application and marketing makeover

Approved brief, 2026-10-16. Continue on agent/uiux-reset-1016b, preserving the
design reset and approved asset pack already in this worktree.

- Use Daylight Archive, Source Sans 3, Archive Fold and the approved smiling,
  expressive-eye Backy. Exact spelling: openBacky. Both audiences remain equal.
- Hosted signup leads marketing; self-hosting stays clear. Improve headlines
  and explanatory copy, preserving pricing, existing offers and factual claims.
- Improve navigation/layouts as needed. Preserve all features, authorization,
  hosting differences, file/data integrity and backup behavior.
- The Android app shares the Svelte interface inside Capacitor. Brand the shared
  controls while respecting native Back, insets/keyboard, 48dp targets, system
  pickers/permissions and native background upload/backup state. Do not substitute
  browser screenshots for native validation or invent an iOS app implementation.

## Coverage and sequence

1. Shared foundation: local font files, semantic tokens, branded buttons/native
   checkboxes, mixed/disabled/focus states, dialogs, menus, responsive navigation,
   truthful transfer state, branded loading/empty/error/recovery states.
2. Application: authentication/onboarding, Library's three modes and folders,
   Albums/viewer, result-first Search, incoming/outgoing sharing and guest/public
   access, account, household, storage/connectors, billing, inbox, trash/activity,
   admin/operations/configuration and device backup/library/session views.
3. Marketing home, pricing and privacy: one coherent light brand, hosted-first
   action, real product context, original-quality/files/family/storage narrative.
4. Platform identity: PWA/web metadata/icons, Android launcher/splash/system
   bars and labels. Keep native permission and backup contracts intact.
5. Prove: relevant behavior tests, type/Svelte checks, production build, desktop/
   mobile browser flows and synthetic screenshots; Android compile/tests plus
   device/emulator evidence when available. Independent finish review and docs.

Evidence belongs in factory/evidence/daylight-makeover-1016a. No production
publish, remote migrations, merge or phone installation is implied. All work
remains local until the user requests shipping/deployment.
