# Sherize Team Leader Portal

Operations portal for issuing employee IDs and passwords, viewing a shared employee roster, resetting employee passwords, dispatching pending tasks, and managing campaigns and leads.

## Local development

```bash
npm install
npm run dev
```

Production checks:

```bash
npm run lint
npm run build
node standalone-build.check.mjs
```

## Access setup

1. Deploy the Firebase Functions and Firestore rules from `../human_bpo`.
2. Sign in to the Super Admin Portal.
3. Create an administrator with the **Team Leader** role.
4. Use that account's email and password to sign in here.

Every active team leader and platform admin can view the shared employee roster and assign pending tasks to any active worker with approved or verified KYC. Live assignments and recent history are shared across leaders.

The three-dot employee menu opens details with the creator's name and ADM ID. Assignments show their assigning leader's name and ADM ID. Historical attribution resolves the stored creator/assigner reference; missing accounts or IDs display as unavailable, never as a raw Firebase UID. Marketplace self-selection is labelled separately.

The roster is fetched through `getTeamLeaderEmployees`, which projects operational fields and excludes bank details and KYC documents. It refreshes on entry, window focus, every minute, after employee creation, or using Refresh. Full cross-team user documents remain inaccessible. Active team leaders can reset any employee-only account from the employee's Reset password action, including employees created by another leader. Administrator, client, team-leader and mixed privileged-role accounts remain protected.

## Tasks and campaigns

The Campaigns tab renders a local copy of the Super Admin `TaskManagement` component and scopes its stylesheet to this workspace. Campaign creation, dates, CSV preview/upload, subtask splitting/TAT, and campaign/lead detail dialogs use the same UI as Super Admin. Lead details resolve employee names and IDs from the permitted shared roster. Campaign deletion remains Super Admin-only.

This repository builds independently on Vercel; no sibling repository is required. Use the Vite preset, `npm run build`, and output directory `dist` (repository root for a standalone checkout). Commit the local components, styles, helper, and logo along with import changes before deploying. The Vite alias binds the campaign screen to this portal's Firebase instance; do not load the Super Admin authentication provider.

The copied files are `src/pages/TaskManagement.jsx`, `src/pages/TaskManagement.status.js`, `src/styles/campaigns.css` (from Super Admin `src/index.css`), `src/components/EmployeeIdCard.jsx`, `src/components/EmployeeIdCard.css`, and `public/logo-transparent.png`. Future shared UI fixes must be synchronized deliberately. Run `node standalone-build.check.mjs` after updating them; it builds a temporary copy outside the monorepo using installed dependencies and removes that copy afterward.

Team Leader mutations use the protected `manageTeamCampaign` callable, never direct browser writes. CSV uploads use idempotent chunks of up to 200 rows per task. Splitting previously uploaded, unallocated leads is atomic and currently limited to 450 unallocated leads and 49 subtasks per request; already-allocated leads do not count against that limit. Larger sheets can be divided during upload. Campaign status propagation supports up to 499 tasks. These limits fail explicitly without partial allocation.

Local regression checks (synthetic/offline):

```bash
node ../human_bpo/functions/tasks/assignEmployeeTask.check.js
node ../human_bpo/functions/campaigns/manageTeamCampaign.check.js
node reset-password.check.mjs
cd ../human_bpo
firebase emulators:exec --only firestore --project demo-retry-recovery --config firebase.revoke-test.json "node functions/tasks/recovery.emulator.check.js"
```

## Required backend deployment

The portal uses `createEmployeeAccount`, `assignEmployeeTask`, `getTeamLeaderEmployees`, `getTaskAssignmentEmployees`, `resetUserPassword`, `revokeTaskAssignment`, `updateTaskDistribution`, `manageTeamCampaign`, and `syncCampaignLeadCounts`.

The 2026-09-24 campaign/password-reset changes are not deployed. Release `manageTeamCampaign`, `resetUserPassword`, and the updated roster callable `getTeamLeaderEmployees`, plus the reviewed canonical Firestore rules/indexes, before publishing the new portal. Review unrelated working-tree changes separately; do not deploy all functions indiscriminately.

For the shared-roster change, obtain production approval and review the canonical rules diff before deploying. Do not deploy all functions from an unrelated dirty worktree. The changed callable scope is:

```bash
cd ../human_bpo
firebase deploy --project sherize-bpo --only functions:assignEmployeeTask,functions:getTeamLeaderEmployees,functions:getTaskAssignmentEmployees
firebase deploy --project sherize-bpo --only firestore:rules
```

Deploy the canonical rules from `human_bpo`, not a copied portal rules file. Set `FUNCTIONS_DISCOVERY_TIMEOUT=60000` for this backend's discovery step. Publish `team_leader_portal` to its Vercel project only after the backend succeeds. Previously unshipped revoke changes require separate review and approval. Handover copies are not updated automatically.

After release, verify with a newly created team-leader-only account: shared roster, creator details, assigning leader ADM ID, cross-team assignment, and shared history.

Deployment status (2026-09-21): the three shared-roster callables and canonical Firestore rules are deployed and verified. Existing indexes were sufficient; none changed. The authenticated local preview loads the shared roster and assignment ADM labels without an error banner. Vercel and handover builds remain unchanged. No live task assignment was performed as part of deployment verification.