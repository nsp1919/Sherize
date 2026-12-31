// Firestore Timestamp (seconds/toDate), string, Date, or missing -> "Not recorded".
function formatDate(ts) {
  if (ts == null || ts === '') return 'Not recorded';
  const d = typeof ts.toDate === 'function' ? ts.toDate()
    : typeof ts.seconds === 'number' ? new Date(ts.seconds * 1000) : new Date(ts);
  if (Number.isNaN(d.getTime())) return 'Not recorded';
  return d.toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
  });
}

// Which campaign_leads timestamp is authoritative for each lifecycle state.
// requeue_pending splits a QA rejection that chose reassignment
// (Rejected/rejectedAt) from a scheduler retry (Queued/lastOutcomeAt); the
// future retry time itself is shown separately by requeueScheduleInfo.
function leadResultDate(lead) {
  switch (lead.status) {
    case 'in_progress':
      return { label: 'Started', date: formatDate(lead.lockedAt) };
    case 'assigned':
      return { label: 'Assigned', date: formatDate(lead.assignedAt) };
    case 'completed':
      return { label: 'Submitted', date: formatDate(lead.lastOutcomeAt) };
    case 'approved':
      return { label: 'Approved', date: formatDate(lead.approvedAt) };
    case 'rejected':
      return { label: 'Rejected', date: formatDate(lead.rejectedAt) };
    case 'requeue_pending':
      return lead.requeueReason === 'qa_rejected'
        ? { label: 'Rejected', date: formatDate(lead.rejectedAt) }
        : { label: 'Queued', date: formatDate(lead.lastOutcomeAt) };
    case 'unreachable':
      return { label: 'Unreachable', date: formatDate(lead.updatedAt) };
    case 'wrong_number':
      return { label: 'Reported', date: formatDate(lead.lastOutcomeAt) };
    default:
      return null; // pending / not-yet-touched — future event, nothing to show.
  }
}

// Lead-sheet import time, shown alongside the per-status result above.
function importedDate(lead) {
  return lead.createdAt ? formatDate(lead.createdAt) : null;
}

export function leadStateInfo(lead, task, campaignStatus) {
  const status = lead.status || 'pending';
  const worker = lead.assignedTo || lead.lastCalledBy || '';
  const resultDate = leadResultDate(lead);
  const imported = importedDate(lead);
  const build = (info) => ({ ...info, resultDate, importedDate: imported });
  if (status === 'pending') {
    let label = 'IN MARKETPLACE';
    let location = 'Marketplace';
    if (!lead.taskId) {
      label = 'NOT ALLOCATED';
      location = 'Awaiting task allocation';
    } else if (!task) {
      label = 'TASK MISSING';
      location = 'Needs admin attention';
    } else if (campaignStatus !== 'active') {
      label = 'CAMPAIGN INACTIVE';
      location = 'Not available';
    } else if (task.status === 'pending_team_leader') {
      label = 'AWAITING TEAM LEADER';
      location = 'Not published';
    } else if (task.status !== 'active') {
      label = 'TASK INACTIVE';
      location = 'Not available';
    } else if (task.distributionMode === 'individual') {
      label = 'INDIVIDUAL QUEUE';
      location = 'Assigned task pool';
    } else if (Number(task.acceptedCount || 0) >= Number(task.totalSlots ?? task.maxSlots ?? 1)) {
      label = 'SLOTS OCCUPIED';
      location = 'Awaiting free slot';
    }
    return build({ label, location, badge: label === 'IN MARKETPLACE' ? 'badge-neutral' : 'badge-warning', holder: '', held: false });
  }
  switch (status) {
    case 'in_progress':
    case 'assigned':
      return build({ label: 'WITH EMPLOYEE', badge: 'badge-warning', holder: lead.assignedTo || worker, held: true });
    case 'completed':
      return build({ label: 'WITH REVIEW TEAM', badge: 'badge-warning', holder: worker, held: false });
    case 'approved':
      return build({ label: 'COMPLETED', badge: 'badge-success', holder: worker, held: false });
    case 'requeue_pending':
      return build({ label: 'RETRY QUEUED', location: 'Waiting for retry time', badge: 'badge-warning', holder: '', held: false });
    case 'unreachable':
      return build({ label: 'UNREACHABLE', badge: 'badge-neutral', holder: worker, held: false });
    case 'wrong_number':
      return build({ label: 'WRONG NUMBER', badge: 'badge-neutral', holder: worker, held: false });
    case 'rejected':
      return build({ label: 'REJECTED', badge: 'badge-danger', holder: worker, held: false });
    default:
      return build({ label: 'UNKNOWN STATE', location: 'Needs admin attention', badge: 'badge-warning', holder: '', held: false });
  }
}