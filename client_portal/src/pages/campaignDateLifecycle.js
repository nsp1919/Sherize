// Pure date-lifecycle helpers for Campaigns.jsx, split out (no React/Firebase
// deps) so campaignDateLifecycle.check.mjs can verify them directly with node.

export function formatDate(ts) {
  if (ts == null || ts === '') return 'Not recorded';
  const d = typeof ts.toDate === 'function' ? ts.toDate()
    : typeof ts.seconds === 'number' ? new Date(ts.seconds * 1000) : new Date(ts);
  if (Number.isNaN(d.getTime())) return 'Not recorded';
  return d.toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
  });
}

// Per-lead lifecycle result date: which timestamp is authoritative depends on
// status. requeue_pending splits a QA rejection that chose reassignment
// (Rejected/rejectedAt) from a scheduler retry (Queued/lastOutcomeAt) — the
// future retry time itself is shown separately by requeueScheduleInfo.
export function leadResultInfo(lead) {
  switch (lead.status) {
    case 'in_progress':
      return { label: 'Started', date: formatDate(lead.lockedAt) };
    case 'approved':
      return { label: 'Approved', date: formatDate(lead.approvedAt) };
    case 'rejected':
      return { label: 'Rejected', date: formatDate(lead.rejectedAt) };
    case 'completed':
      return { label: 'Submitted', date: formatDate(lead.lastOutcomeAt) };
    case 'wrong_number':
      return { label: 'Reported', date: formatDate(lead.lastOutcomeAt) };
    case 'unreachable':
      return { label: 'Unreachable', date: formatDate(lead.updatedAt) };
    case 'requeue_pending':
      return lead.requeueReason === 'qa_rejected'
        ? { label: 'Rejected', date: formatDate(lead.rejectedAt) }
        : { label: 'Queued', date: formatDate(lead.lastOutcomeAt) };
    default:
      return null; // pending/assigned — no result yet, omit the row.
  }
}

// Lead-sheet import time, shown alongside the per-status result above.
export function importedDate(lead) {
  return lead.createdAt ? formatDate(lead.createdAt) : null;
}

export function requeueScheduleInfo(lead, now) {
  if (lead.status !== 'requeue_pending' || !lead.requeueAfter) return null;
  const date = lead.requeueAfter.toDate
    ? lead.requeueAfter.toDate()
    : new Date((lead.requeueAfter.seconds || 0) * 1000);
  const remaining = Math.max(0, date.getTime() - now);
  const totalSeconds = Math.floor(remaining / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const countdown = remaining === 0
    ? 'Due now · waiting for scheduler'
    : `${days ? `${days}d ` : ''}${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  const reasons = { callback: 'Callback', no_answer: 'No Answer', qa_rejected: 'QA Rejected' };
  return {
    reason: reasons[lead.requeueReason] || 'Retry',
    time: date.toLocaleString('en-IN', {
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    }),
    countdown,
  };
}
