// Runnable check for client_portal date-lifecycle helpers. Plain Node + assert,
// no test framework (none installed in this portal). Run:
//   node client_portal/src/pages/campaignDateLifecycle.check.mjs
import assert from 'node:assert/strict';
import { formatDate, importedDate, leadResultInfo, requeueScheduleInfo } from './campaignDateLifecycle.js';

// ── formatDate: Firestore Timestamp shapes, string/Date, null/invalid ──
assert.equal(formatDate(null), 'Not recorded');
assert.equal(formatDate(undefined), 'Not recorded');
assert.equal(formatDate(''), 'Not recorded');
assert.equal(formatDate('not-a-date'), 'Not recorded');
assert.equal(formatDate({ toDate: () => new Date('2026-01-15T10:30:00Z') }), formatDate(new Date('2026-01-15T10:30:00Z')));
assert.equal(formatDate({ seconds: 1768469400 }), formatDate(new Date(1768469400 * 1000)));
assert.equal(formatDate('2026-01-15T10:30:00Z'), formatDate(new Date('2026-01-15T10:30:00Z')));
assert.notEqual(formatDate(new Date('2026-01-15T10:30:00Z')), 'Not recorded');

// ── leadResultInfo: per-status timestamp selection, not substituting fields ──
assert.equal(leadResultInfo({ status: 'pending' }), null, 'pending has no result yet — future event, omitted');
assert.equal(leadResultInfo({ status: 'assigned' }), null, "'assigned' is a dead status (never written) — no fabricated timestamp");

const started = leadResultInfo({ status: 'in_progress', lockedAt: { seconds: 1768469400 } });
assert.equal(started.label, 'Started');
assert.notEqual(started.date, 'Not recorded');
assert.equal(leadResultInfo({ status: 'in_progress' }).date, 'Not recorded', 'no lockedAt yet — must not fake a start time');

const approvedWithTs = leadResultInfo({ status: 'approved', approvedAt: { seconds: 1768469400 } });
assert.equal(approvedWithTs.label, 'Approved');
assert.notEqual(approvedWithTs.date, 'Not recorded');

const approvedNoTs = leadResultInfo({ status: 'approved' });
assert.equal(approvedNoTs.label, 'Approved');
assert.equal(approvedNoTs.date, 'Not recorded', 'legacy approvals may lack approvedAt; never fabricate one');

const rejected = leadResultInfo({ status: 'rejected', updatedAt: { seconds: 1768469400 }, requeueAfter: { seconds: 1768469400 } });
assert.equal(rejected.label, 'Rejected');
assert.equal(rejected.date, 'Not recorded', 'legacy rejections may lack rejectedAt; never substitute updatedAt/requeueAfter');

const completed = leadResultInfo({ status: 'completed', lastOutcomeAt: { seconds: 1768469400 } });
assert.equal(completed.label, 'Submitted');
assert.notEqual(completed.date, 'Not recorded');

const requeue = leadResultInfo({ status: 'requeue_pending', lastOutcomeAt: { seconds: 1768469400 }, requeueAfter: { seconds: 1768555800 } });
assert.equal(requeue.label, 'Queued', 'requeue result date is the past submission time, distinct from the future requeueAfter return time');

const qaRejectedRequeue = leadResultInfo({ status: 'requeue_pending', requeueReason: 'qa_rejected', lastOutcomeAt: { seconds: 1768469400 }, rejectedAt: { seconds: 1768555800 } });
assert.equal(qaRejectedRequeue.label, 'Rejected', 'qa_rejected requeue must show the reject decision, not the original call time');
assert.notEqual(qaRejectedRequeue.date, formatDate({ seconds: 1768469400 }), 'must not reuse lastOutcomeAt for a qa_rejected requeue');

// ── importedDate: lead-sheet import time, independent of status ──
assert.equal(importedDate({}), null);
assert.equal(importedDate({ createdAt: { seconds: 1768469400 } }), formatDate({ seconds: 1768469400 }));

// ── requeueScheduleInfo: future-event countdown row, separate from result date ──
const now = 1768469400 * 1000;
const dueLater = requeueScheduleInfo({ status: 'requeue_pending', requeueAfter: { seconds: 1768469400 + 3600 }, requeueReason: 'callback' }, now);
assert.equal(dueLater.reason, 'Callback');
assert.match(dueLater.countdown, /^\d{2}:\d{2}:\d{2}$/);
assert.equal(requeueScheduleInfo({ status: 'approved', requeueAfter: { seconds: 1768469400 } }, now), null, 'schedule only applies to requeue_pending leads');
assert.equal(requeueScheduleInfo({ status: 'requeue_pending' }, now), null, 'no requeueAfter means no schedule row');

console.log('campaignDateLifecycle.check.mjs: all assertions passed');
