import assert from 'node:assert/strict';
import { leadStateInfo } from './TaskManagement.status.js';

const pending = { status: 'pending', taskId: 'task-1' };
const market = { status: 'active', distributionMode: 'marketplace', totalSlots: 1, acceptedCount: 0 };
assert.equal(leadStateInfo(pending, market, 'active').label, 'IN MARKETPLACE');
for (const [lead, task, campaign, expected] of [
  [{ status: 'pending' }, market, 'active', 'NOT ALLOCATED'],
  [pending, undefined, 'active', 'TASK MISSING'],
  [pending, market, 'paused', 'CAMPAIGN INACTIVE'],
  [pending, { ...market, status: 'pending_team_leader' }, 'active', 'AWAITING TEAM LEADER'],
  [pending, { ...market, status: 'paused' }, 'active', 'TASK INACTIVE'],
  [pending, { ...market, status: 'completed' }, 'active', 'TASK INACTIVE'],
  [pending, { ...market, distributionMode: 'individual' }, 'active', 'INDIVIDUAL QUEUE'],
  [pending, { ...market, acceptedCount: 1 }, 'active', 'SLOTS OCCUPIED'],
  [{ ...pending, status: 'requeue_pending' }, market, 'active', 'RETRY QUEUED'],
  [{ ...pending, status: 'rejected' }, market, 'active', 'REJECTED'],
  [{ ...pending, status: 'unreachable' }, market, 'active', 'UNREACHABLE'],
  [{ ...pending, status: 'other' }, market, 'active', 'UNKNOWN STATE'],
]) {
  const state = leadStateInfo(lead, task, campaign);
  assert.equal(state.label, expected);
  assert.notEqual(state.location, 'Marketplace');
}
assert.equal(leadStateInfo({ status: 'in_progress', assignedTo: 'worker-1' }).holder, 'worker-1');
assert.equal(leadStateInfo({ status: 'completed', lastCalledBy: 'worker-1' }).label, 'WITH REVIEW TEAM');

// ── resultDate: correct field per status, honest "Not recorded" gaps ──
assert.equal(leadStateInfo(pending).resultDate, null, 'pending lead has no result yet — future event, omitted');
assert.equal(leadStateInfo({ status: 'in_progress', lockedAt: { seconds: 1700000000 } }).resultDate.label, 'Started');
assert.notEqual(leadStateInfo({ status: 'in_progress', lockedAt: { seconds: 1700000000 } }).resultDate.date, 'Not recorded');
assert.equal(leadStateInfo({ status: 'in_progress' }).resultDate.date, 'Not recorded', 'missing lockedAt must not fall back to another field');
assert.equal(leadStateInfo({ status: 'assigned' }).resultDate.label, 'Assigned', "'assigned' must not borrow the in_progress 'Started' label");
assert.equal(leadStateInfo({ status: 'assigned', lockedAt: { seconds: 1700000000 } }).resultDate.date, 'Not recorded', "'assigned' has no lockedAt yet — must not fake a start time from it");
assert.equal(leadStateInfo({ status: 'completed', lastOutcomeAt: { seconds: 1700000000 } }).resultDate.label, 'Submitted');
assert.equal(leadStateInfo({ status: 'approved', approvedAt: { seconds: 1700000000 } }).resultDate.label, 'Approved');
assert.equal(leadStateInfo({ status: 'approved' }).resultDate.date, 'Not recorded', 'missing approvedAt must not substitute another field');
assert.equal(leadStateInfo({ status: 'rejected', updatedAt: { seconds: 1700000000 } }).resultDate.date, 'Not recorded', 'missing rejectedAt must not substitute updatedAt');
assert.equal(leadStateInfo({ status: 'requeue_pending', lastOutcomeAt: { seconds: 1700000000 } }).resultDate.label, 'Queued');
assert.equal(leadStateInfo({ status: 'requeue_pending', requeueReason: 'qa_rejected', lastOutcomeAt: { seconds: 1700000000 }, rejectedAt: { seconds: 1750000000 } }).resultDate.label, 'Rejected', 'qa_rejected requeue must show the reject decision, not the original call time');
assert.equal(leadStateInfo({ status: 'unreachable', updatedAt: { seconds: 1700000000 } }).resultDate.label, 'Unreachable');
assert.equal(leadStateInfo({ status: 'wrong_number', lastOutcomeAt: { seconds: 1700000000 } }).resultDate.label, 'Reported');

// ── importedDate: lead-sheet import time, independent of status ──
assert.equal(leadStateInfo(pending).importedDate, null);
assert.notEqual(leadStateInfo({ status: 'pending', createdAt: { seconds: 1700000000 } }).importedDate, null);

console.log('lead sheet location checks passed');