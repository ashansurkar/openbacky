# V1 physical-device acceptance

Assigned to the operator on September 14, 2026. Automated browser emulation is separate evidence; tick these only after using the real device with the final release candidate.

Record device, OS, browser version, build revision, date, result and any issue reference for each run. Use a test household and disposable files.

- [ ] Android: install from Chrome, launch standalone, navigate Library, Albums, Search, Inbox and account controls; verify the keyboard does not cover form actions.
- [ ] iPhone/iPad: install from Safari’s Share menu, launch standalone, rotate the device and navigate all primary views.
- [ ] Upload a photo, video and PDF; background and restore the app; interrupt connectivity; reselect the original file and verify resumed bytes and one completed entry.
- [ ] Accept a pending application update after uploads complete; confirm the update cannot interrupt an active upload.
- [ ] Disconnect while browsing a previously loaded folder; verify the dated metadata snapshot is clearly stale and originals are unavailable offline.
- [ ] Reconnect after account disable or grant revocation; verify inaccessible content disappears and mutation attempts cannot succeed.
- [ ] Open a private recipient link through sign-in, open a password public link, and verify expiry and revoked-link states.
- [ ] Browse a large album, zoom/pan photos, move between items, seek videos, and use the unsupported-codec download fallback.
- [ ] Create/remove reactions and private/shared tags; verify search filters and inbox navigation; verify a second member cannot see private tags.
- [ ] Complete the final verified-guest contribution flow; interrupt and resume an upload; revoke guest access during upload and confirm no incomplete file is exposed.
- [ ] Test touch targets, screen reader labels, external keyboard navigation, 200% zoom and OS reduced-motion settings.
- [ ] Sign out and verify the application’s private metadata snapshots are cleared. Reopen the app on the shared device.

Failures remain release blockers until addressed and repeated successfully. This checklist does not replace provider qualification, restore drills or the independent security review.

Automated follow-up: Chromium, Firefox and reduced-motion offline reload checks pass. Desktop/mobile WebKit automation reports an internal navigation error on offline reload; verify the full offline launch/reload and reconnect flow on physical Safari/iOS and report the result. This is unresolved acceptance, not a passed check.
