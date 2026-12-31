import React, { useState, useEffect, useRef, useCallback } from 'react';
import { db, auth, functions } from '../services/firebase';
import {
  collection, query, where, getDocs, addDoc, serverTimestamp,
  doc, getDoc, onSnapshot, updateDoc, deleteDoc, writeBatch, limit
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  Plus, Search, Filter, MoreHorizontal, Megaphone, X, Eye,
  Loader, Edit2, Trash2, Copy, TrendingUp, Users, DollarSign,
  BarChart2, RefreshCw, AlertCircle, CheckCircle, PauseCircle, Clock,
  Download, FileText
} from 'lucide-react';
import { createPortal } from 'react-dom';
import Papa from 'papaparse';
import { useAuth } from '../context/AuthContext';
import { useClientPaymentsVisible } from '../hooks/usePlatformSettings';
import AuthenticatedAudio from '../components/AuthenticatedAudio';
import { formatDate, importedDate, leadResultInfo, requeueScheduleInfo } from './campaignDateLifecycle';

// Generate a short, human-friendly campaign code (CMP-XXXX) so raw Firestore
// document IDs are never shown to users. Verified unique with bounded retries.
async function generateUniqueCampaignCode() {
  for (let i = 0; i < 8; i++) {
    const code = `CMP-${Math.floor(1000 + Math.random() * 9000)}`;
    const dup = await getDocs(query(collection(db, 'campaigns'), where('campaignCode', '==', code), limit(1)));
    if (dup.empty) return code;
  }
  // ponytail: 4-digit space nearly exhausted — widen to 6 digits to stay unique.
  return `CMP-${Math.floor(100000 + Math.random() * 900000)}`;
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function statusConfig(status) {
  switch (status) {
    case 'active':
      return { bg: '#dcfce7', color: '#15803d', dot: '#22c55e', label: 'Active', icon: CheckCircle };
    case 'paused':
      return { bg: '#fef9c3', color: '#854d0e', dot: '#eab308', label: 'Paused', icon: PauseCircle };
    case 'pending':
      return { bg: '#eff6ff', color: '#1d4ed8', dot: '#3b82f6', label: 'Pending', icon: Clock };
    case 'assigned':
    case 'in_progress':
      return { bg: '#fffbeb', color: '#92400e', dot: '#f59e0b', label: 'In Progress', icon: Clock };
    // A finished call awaiting QA approval — worked but not yet billable.
    case 'completed':
      return { bg: '#eff6ff', color: '#1d4ed8', dot: '#3b82f6', label: 'In Review', icon: Clock };
    // Final, QA-approved state — this is what "completed" means for billing.
    case 'approved':
      return { bg: '#f0fdf4', color: '#166534', dot: '#16a34a', label: 'Completed', icon: CheckCircle };
    case 'requeue_pending':
      return { bg: '#fffbeb', color: '#92400e', dot: '#f59e0b', label: 'Retry Queued', icon: RefreshCw };
    case 'unreachable':
      return { bg: '#fef2f2', color: '#991b1b', dot: '#ef4444', label: 'Unreachable', icon: AlertCircle };
    case 'wrong_number':
      return { bg: '#f1f5f9', color: '#475569', dot: '#94a3b8', label: 'Wrong Number', icon: AlertCircle };
    case 'rejected':
      return { bg: '#fef2f2', color: '#991b1b', dot: '#ef4444', label: 'Rejected', icon: AlertCircle };
    default:
      return { bg: '#f1f5f9', color: '#64748b', dot: '#94a3b8', label: status || 'Unknown', icon: AlertCircle };
  }
}

function formatCurrency(n) {
  return `₹${Number(n || 0).toLocaleString('en-IN')}`;
}

// ─── Campaign Details Modal ──────────────────────────────────────────────────

const CampaignDetailsModal = ({ campaign, onClose }) => {
  const [leads, setLeads] = useState([]);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(Date.now());
  const paymentsVisible = useClientPaymentsVisible();
  const sc = statusConfig(campaign.status);

  useEffect(() => {
    const q = query(collection(db, 'campaign_leads'), where('campaignId', '==', campaign.id));
    const unsub = onSnapshot(q, (snap) => {
      setLeads(snap.docs.map(d => ({ id: d.id, ...d.data() })));
      setLoading(false);
    });
    return () => unsub();
  }, [campaign.id]);

  useEffect(() => {
    if (!leads.some(lead => lead.status === 'requeue_pending')) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [leads]);

  // Lead lifecycle: pending → assigned/in_progress → completed (submitted,
  // awaiting QA) → approved (final, billable) | rejected | unreachable |
  // wrong_number | requeue_pending. "Completed" for the client = approved, so
  // the completion % reflects leads that actually passed QA.
  const stats = {
    total: leads.length,
    completed: leads.filter(l => l.status === 'approved').length,
    inReview: leads.filter(l => l.status === 'completed').length,
    assigned: leads.filter(l => l.status === 'assigned' || l.status === 'in_progress').length,
    pending: leads.filter(l => !l.status || l.status === 'pending').length,
    requeue: leads.filter(l => l.status === 'requeue_pending').length,
    unreachable: leads.filter(l => l.status === 'unreachable').length,
    wrongNumber: leads.filter(l => l.status === 'wrong_number').length,
    rejected: leads.filter(l => l.status === 'rejected').length,
  };
  const pct = stats.total ? Math.round((stats.completed / stats.total) * 100) : 0;

  const campaignName = campaign.title || campaign.name || 'campaign';
  const safeFileName = campaignName.replace(/[^a-z0-9]+/gi, '_').replace(/^_+|_+$/g, '').toLowerCase() || 'campaign';

  const exportCsv = () => {
    // Machine-readable results: one row per lead + a summary block on top.
    const summaryRows = [
      { Field: 'Campaign', Value: campaignName },
      { Field: 'Status', Value: statusConfig(campaign.status).label },
      ...(paymentsVisible ? [
        { Field: 'Total Budget', Value: formatCurrency(campaign.budget) },
        { Field: 'Payout Per Lead', Value: formatCurrency(campaign.payout) },
      ] : []),
      { Field: 'Total Leads', Value: stats.total },
      { Field: 'Completed', Value: stats.completed },
      { Field: 'In Review', Value: stats.inReview },
      { Field: 'In Progress', Value: stats.assigned },
      { Field: 'Pending', Value: stats.pending },
      { Field: 'Retry Queued', Value: stats.requeue },
      { Field: 'Wrong Number', Value: stats.wrongNumber },
      { Field: 'Unreachable', Value: stats.unreachable },
      { Field: 'Rejected', Value: stats.rejected },
      { Field: 'Completion %', Value: `${pct}%` },
    ];
    const summaryCsv = Papa.unparse(summaryRows);

    const leadRows = leads.map((lead, i) => {
      const result = leadResultInfo(lead);
      return {
        '#': i + 1,
        Name: lead.name || '',
        Phone: lead.phone || '',
        Email: lead.email || '',
        Notes: lead.notes || '',
        Status: statusConfig(lead.status || 'pending').label,
        Imported: importedDate(lead) || '',
        Result: result ? result.label : '',
        'Result Date': result ? result.date : '',
      };
    });
    const leadsCsv = leads.length
      ? Papa.unparse(leadRows)
      : 'No leads uploaded';

    const csv = `Campaign Results Summary\n${summaryCsv}\n\nLead Results\n${leadsCsv}\n`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeFileName}_results.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const exportPdf = () => {
    // ponytail: use the browser's native print-to-PDF instead of pulling in a
    // PDF library. Opens a clean printable report and triggers the print dialog.
    const esc = (s) => String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const rows = leads.map((lead, i) => {
      const result = leadResultInfo(lead);
      const imported = importedDate(lead);
      return `
      <tr>
        <td>${i + 1}</td>
        <td>${esc(lead.name)}</td>
        <td>${esc(lead.phone)}</td>
        <td>${esc(lead.email)}</td>
        <td>${esc(lead.notes)}</td>
        <td>${esc(statusConfig(lead.status || 'pending').label)}</td>
        <td>${esc(imported || '—')}</td>
        <td>${esc(result ? `${result.label} — ${result.date}` : '—')}</td>
      </tr>`;
    }).join('');
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"/>
      <title>${esc(campaignName)} — Results</title>
      <style>
        body{font-family:Arial,Helvetica,sans-serif;color:#0f172a;padding:32px;}
        h1{font-size:22px;margin:0 0 4px;} h2{font-size:15px;margin:24px 0 8px;}
        .meta{color:#64748b;font-size:12px;margin-bottom:16px;}
        .cards{display:flex;flex-wrap:wrap;gap:12px;margin-bottom:8px;}
        .card{border:1px solid #e2e8f0;border-radius:8px;padding:10px 14px;min-width:120px;}
        .card .l{font-size:10px;text-transform:uppercase;color:#64748b;letter-spacing:.5px;}
        .card .v{font-size:18px;font-weight:700;}
        table{width:100%;border-collapse:collapse;font-size:12px;margin-top:8px;}
        th,td{border:1px solid #e2e8f0;padding:6px 8px;text-align:left;}
        th{background:#f8fafc;font-size:10px;text-transform:uppercase;color:#64748b;}
        @media print{body{padding:0;}}
      </style></head><body>
      <h1>${esc(campaignName)}</h1>
      <div class="meta">Status: ${esc(statusConfig(campaign.status).label)} &nbsp;•&nbsp; Generated: ${new Date().toLocaleString('en-IN')}</div>
      <div class="cards">
        ${paymentsVisible ? `<div class="card"><div class="l">Total Budget</div><div class="v">${esc(formatCurrency(campaign.budget))}</div></div>
        <div class="card"><div class="l">Payout / Lead</div><div class="v">${esc(formatCurrency(campaign.payout))}</div></div>` : ''}
        <div class="card"><div class="l">Total Leads</div><div class="v">${stats.total}</div></div>
        <div class="card"><div class="l">Completed</div><div class="v">${stats.completed}</div></div>
        <div class="card"><div class="l">In Review</div><div class="v">${stats.inReview}</div></div>
        <div class="card"><div class="l">Completion</div><div class="v">${pct}%</div></div>
      </div>
      <h2>Lead Results (${stats.total})</h2>
      <table>
        <thead><tr><th>#</th><th>Name</th><th>Phone</th><th>Email</th><th>Notes</th><th>Status</th><th>Imported</th><th>Result Date</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="8">No leads uploaded</td></tr>'}</tbody>
      </table>
      <script>window.onload=function(){window.print();}</script>
      </body></html>`;
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(html);
    w.document.close();
  };

  return createPortal(
    <div
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{
        position: 'fixed', inset: 0, zIndex: 9999,
        background: 'rgba(15,23,42,0.6)', backdropFilter: 'blur(6px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px'
      }}
    >
      <div style={{
        width: '100%', maxWidth: '960px', background: '#fff',
        borderRadius: '20px', maxHeight: 'calc(100vh - 48px)',
        overflowY: 'auto', boxShadow: '0 25px 60px rgba(0,0,0,0.25)'
      }}>
        {/* Header */}
        <div style={{
          padding: '28px 32px 24px',
          borderBottom: '1px solid #e2e8f0',
          background: 'linear-gradient(135deg, #f8fafc 0%, #eff6ff 100%)',
          borderRadius: '20px 20px 0 0'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
              <div style={{
                width: 48, height: 48, borderRadius: '14px',
                background: 'linear-gradient(135deg, #2563eb, #7c3aed)',
                display: 'flex', alignItems: 'center', justifyContent: 'center'
              }}>
                <Megaphone size={22} color="#fff" />
              </div>
              <div>
                <h2 style={{ margin: 0, fontSize: '22px', fontWeight: '700', color: '#0f172a' }}>
                  {campaign.title || campaign.name}
                </h2>
                <div style={{ display: 'flex', gap: '12px', marginTop: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <span style={{
                    display: 'inline-flex', alignItems: 'center', gap: '5px',
                    padding: '3px 10px', borderRadius: '20px', fontSize: '11px', fontWeight: '600',
                    background: sc.bg, color: sc.color
                  }}>
                    <span style={{ width: 6, height: 6, borderRadius: '50%', background: sc.dot }} />
                    {sc.label}
                  </span>
                  <span style={{ fontSize: '12px', color: '#64748b' }}>Created: {formatDate(campaign.createdAt)}</span>
                </div>
              </div>
            </div>
            <button
              onClick={onClose}
              style={{ width: 36, height: 36, borderRadius: '10px', border: '1px solid #e2e8f0', background: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            >
              <X size={18} color="#64748b" />
            </button>
          </div>
        </div>

        {/* Export toolbar */}
        <div style={{
          display: 'flex', gap: '10px', padding: '14px 32px',
          borderBottom: '1px solid #e2e8f0', background: '#fff'
        }}>
          <button
            onClick={exportCsv}
            disabled={loading}
            title="Download campaign results as a CSV file"
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '7px',
              padding: '8px 14px', borderRadius: '10px', fontSize: '13px', fontWeight: '600',
              border: '1px solid #e2e8f0', background: '#fff', color: '#1e293b',
              cursor: loading ? 'not-allowed' : 'pointer', opacity: loading ? 0.6 : 1
            }}
          >
            <Download size={15} /> Export CSV
          </button>
          <button
            onClick={exportPdf}
            disabled={loading}
            title="Open a printable report — use 'Save as PDF' in the print dialog"
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '7px',
              padding: '8px 14px', borderRadius: '10px', fontSize: '13px', fontWeight: '600',
              border: '1px solid #e2e8f0', background: '#fff', color: '#1e293b',
              cursor: loading ? 'not-allowed' : 'pointer', opacity: loading ? 0.6 : 1
            }}
          >
            <FileText size={15} /> Export PDF
          </button>
        </div>

        <div style={{ padding: '28px 32px' }}>
          {/* Key Metrics */}
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${paymentsVisible ? 4 : 2}, 1fr)`, gap: '16px', marginBottom: '28px' }}>
            {[
              ...(paymentsVisible ? [
                { label: 'Total Budget', value: formatCurrency(campaign.budget), color: '#3b82f6', bg: '#eff6ff' },
                { label: 'Payout/Lead', value: formatCurrency(campaign.payout), color: '#10b981', bg: '#ecfdf5' },
              ] : []),
              { label: 'Total Leads', value: stats.total, color: '#7c3aed', bg: '#f5f3ff' },
              { label: 'Completion', value: `${pct}%`, color: '#f59e0b', bg: '#fffbeb' },
            ].map((m) => (
              <div key={m.label} style={{
                background: m.bg, borderRadius: '12px', padding: '16px',
                border: `1px solid ${m.bg}`
              }}>
                <p style={{ margin: '0 0 4px', fontSize: '11px', fontWeight: '600', color: m.color, textTransform: 'uppercase', letterSpacing: '0.5px' }}>{m.label}</p>
                <p style={{ margin: 0, fontSize: '24px', fontWeight: '700', color: '#0f172a' }}>{m.value}</p>
              </div>
            ))}
          </div>

          {/* Progress Bar */}
          <div style={{ marginBottom: '28px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '8px' }}>
              <span style={{ fontSize: '13px', fontWeight: '600', color: '#1e293b' }}>Lead Progress</span>
              <span style={{ fontSize: '13px', color: '#64748b' }}>{stats.completed} of {stats.total} completed</span>
            </div>
            <div style={{ height: 8, background: '#e2e8f0', borderRadius: '99px', overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${pct}%`, background: 'linear-gradient(90deg, #2563eb, #7c3aed)', borderRadius: '99px', transition: 'width 0.6s ease' }} />
            </div>
            <div style={{ display: 'flex', gap: '20px', marginTop: '10px', flexWrap: 'wrap' }}>
              {[
                { label: 'Pending', count: stats.pending, color: '#94a3b8' },
                { label: 'In Progress', count: stats.assigned, color: '#f59e0b' },
                { label: 'In Review', count: stats.inReview, color: '#3b82f6' },
                { label: 'Completed', count: stats.completed, color: '#22c55e' },
                { label: 'Retry Queued', count: stats.requeue, color: '#f59e0b' },
                { label: 'Wrong Number', count: stats.wrongNumber, color: '#94a3b8' },
                { label: 'Unreachable', count: stats.unreachable, color: '#ef4444' },
                { label: 'Rejected', count: stats.rejected, color: '#ef4444' },
              ].filter(s => s.count > 0).map(s => (
                <span key={s.label} style={{ fontSize: '12px', color: '#64748b', display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: s.color }} />
                  {s.label}: <strong style={{ color: '#1e293b' }}>{s.count}</strong>
                </span>
              ))}
            </div>
          </div>

          {/* Description */}
          {campaign.description && (
            <div style={{ marginBottom: '28px' }}>
              <h3 style={{ fontSize: '14px', fontWeight: '600', color: '#1e293b', marginBottom: '10px' }}>Campaign Instructions</h3>
              <p style={{
                fontSize: '14px', color: '#475569', lineHeight: '1.7', margin: 0,
                background: '#f8fafc', padding: '16px', borderRadius: '10px',
                border: '1px solid #e2e8f0', whiteSpace: 'pre-wrap'
              }}>
                {campaign.description}
              </p>
            </div>
          )}

          {/* Leads Table */}
          <div>
            <h3 style={{ fontSize: '14px', fontWeight: '600', color: '#1e293b', marginBottom: '12px' }}>
              Uploaded Leads  <span style={{ color: '#64748b', fontWeight: '400' }}>({stats.total})</span>
            </h3>
            {loading ? (
              <div style={{ padding: '40px', textAlign: 'center' }}>
                <Loader size={24} style={{ animation: 'spin 1s linear infinite' }} color="#2563eb" />
              </div>
            ) : leads.length === 0 ? (
              <div style={{ padding: '40px', textAlign: 'center', background: '#f8fafc', borderRadius: '12px', border: '1px dashed #e2e8f0' }}>
                <Users size={32} color="#cbd5e1" style={{ marginBottom: 10 }} />
                <p style={{ color: '#94a3b8', fontSize: '14px', margin: 0 }}>No leads uploaded yet.</p>
              </div>
            ) : (
              <div style={{ borderRadius: '12px', border: '1px solid #e2e8f0', overflow: 'hidden' }}>
                <div style={{ overflowX: 'auto', maxHeight: '380px', overflowY: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                    <thead style={{ position: 'sticky', top: 0, background: '#f8fafc', zIndex: 2 }}>
                      <tr>
                        {['#', 'Name', 'Phone', 'Email', 'Notes', 'Status', 'Result Date', 'Marketplace Return', 'Recording'].map(h => (
                          <th key={h} style={{ padding: '10px 14px', textAlign: 'left', fontSize: '11px', fontWeight: '600', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.5px', borderBottom: '1px solid #e2e8f0', whiteSpace: 'nowrap' }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {leads.map((lead, i) => {
                        const lsc = statusConfig(lead.status || 'pending');
                        const schedule = requeueScheduleInfo(lead, now);
                        const result = leadResultInfo(lead);
                        const imported = importedDate(lead);
                        return (
                          <tr key={lead.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '10px 14px', color: '#94a3b8' }}>{i + 1}</td>
                            <td style={{ padding: '10px 14px', fontWeight: '500', color: '#1e293b' }}>{lead.name || '—'}</td>
                            <td style={{ padding: '10px 14px', fontFamily: 'monospace', color: '#3b82f6' }}>{lead.phone}</td>
                            <td style={{ padding: '10px 14px', color: '#64748b' }}>{lead.email || '—'}</td>
                            <td style={{ padding: '10px 14px', color: '#94a3b8', maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={lead.notes}>{lead.notes || '—'}</td>
                            <td style={{ padding: '10px 14px' }}>
                              <span style={{ padding: '2px 8px', borderRadius: '99px', fontSize: '10px', fontWeight: '600', background: lsc.bg, color: lsc.color }}>
                                {lsc.label.toUpperCase()}
                              </span>
                            </td>
                            <td style={{ padding: '8px 14px', fontSize: '11px', whiteSpace: 'nowrap' }}>
                              {imported && <div style={{ color: '#94a3b8' }}>Imported: {imported}</div>}
                              {result ? (
                                <div>
                                  <div style={{ color: '#475569', fontWeight: 600 }}>{result.label}</div>
                                  <div style={{ color: '#64748b', marginTop: '2px' }}>{result.date}</div>
                                </div>
                              ) : <span style={{ color: '#cbd5e1' }}>{imported ? '' : '—'}</span>}
                            </td>
                            <td style={{ padding: '8px 14px', fontSize: '11px', whiteSpace: 'nowrap' }}>
                              {schedule ? (
                                <div title={`Returns ${schedule.time}`}>
                                  <div style={{ color: '#b45309', fontWeight: 700 }}>{schedule.reason} · {schedule.countdown}</div>
                                  <div style={{ color: '#64748b', marginTop: '2px' }}>{schedule.time}</div>
                                </div>
                              ) : <span style={{ color: '#cbd5e1' }}>—</span>}
                            </td>
                            <td style={{ padding: '8px 14px', whiteSpace: 'nowrap' }}>
                              {lead.callId || lead.recordingUrl
                                ? <AuthenticatedAudio
                                    callId={lead.callId}
                                    recordingUrl={lead.recordingUrl}
                                    style={{ height: '30px', maxWidth: '190px' }}
                                  />
                                : <span style={{ color: '#cbd5e1' }}>—</span>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

// ─── Edit Campaign Modal ─────────────────────────────────────────────────────

const EditCampaignModal = ({ campaign, onClose, onSaved }) => {
  const [form, setForm] = useState({
    title: campaign.title || campaign.name || '',
    description: campaign.description || '',
    payout: campaign.payout || '',
    budget: campaign.budget || '',
    startDate: campaign.startDate || '',
    endDate: campaign.endDate || '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const paymentsVisible = useClientPaymentsVisible();

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      // Route through the server so budget changes atomically re-reserve/release
      // wallet funds and recompute clientPricePerLead. Prevents the reserved/
      // budget drift a direct updateDoc would cause.
      const editCampaignFn = httpsCallable(functions, 'editCampaign');
      await editCampaignFn({
        campaignId: campaign.id,
        title: form.title,
        description: form.description,
        payout: Number(form.payout),
        budget: Number(form.budget),
        startDate: form.startDate,
        endDate: form.endDate,
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{
        position: 'fixed', inset: 0, zIndex: 10000,
        background: 'rgba(15,23,42,0.6)', backdropFilter: 'blur(6px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px'
      }}
    >
      <div style={{ width: '100%', maxWidth: '600px', background: '#fff', borderRadius: '20px', boxShadow: '0 25px 60px rgba(0,0,0,0.25)' }}>
        <div style={{ padding: '24px 28px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{ width: 36, height: 36, borderRadius: '10px', background: '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Edit2 size={16} color="#2563eb" />
            </div>
            <h2 style={{ margin: 0, fontSize: '18px', fontWeight: '700' }}>Edit Campaign</h2>
          </div>
          <button onClick={onClose} style={{ width: 32, height: 32, borderRadius: '8px', border: '1px solid #e2e8f0', background: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <X size={16} color="#64748b" />
          </button>
        </div>

        <form onSubmit={handleSave} style={{ padding: '24px 28px' }}>
          {error && (
            <div style={{ padding: '10px 14px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '8px', color: '#dc2626', fontSize: '13px', marginBottom: '16px' }}>
              {error}
            </div>
          )}

          <div style={{ marginBottom: '16px' }}>
            <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#475569', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.4px' }}>Campaign Title *</label>
            <input
              required
              className="input-field"
              value={form.title}
              onChange={e => setForm({ ...form, title: e.target.value })}
              placeholder="e.g. Real Estate Q4 Outreach"
            />
          </div>

          <div style={{ marginBottom: '16px' }}>
            <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#475569', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.4px' }}>Description / Script</label>
            <textarea
              className="input-field"
              style={{ minHeight: '90px', resize: 'vertical' }}
              value={form.description}
              onChange={e => setForm({ ...form, description: e.target.value })}
              placeholder="Explain the goal and provide script bullet points..."
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: paymentsVisible ? '16px' : '0' }}>
            {paymentsVisible && (
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#475569', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.4px' }}>Payout / Lead (₹) *</label>
                <input required type="number" className="input-field" value={form.payout} onChange={e => setForm({ ...form, payout: e.target.value })} placeholder="50" />
              </div>
            )}
            {paymentsVisible && (
              <div>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#475569', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.4px' }}>Total Budget (₹) *</label>
                <input required type="number" className="input-field" value={form.budget} onChange={e => setForm({ ...form, budget: e.target.value })} placeholder="10000" />
              </div>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '24px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#475569', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.4px' }}>Start Date</label>
              <input type="date" className="input-field" value={form.startDate} onChange={e => setForm({ ...form, startDate: e.target.value })} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#475569', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.4px' }}>End Date</label>
              <input type="date" className="input-field" value={form.endDate} onChange={e => setForm({ ...form, endDate: e.target.value })} />
            </div>
          </div>

          <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-outline" onClick={onClose} disabled={saving}>Cancel</button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={saving}
              style={{ minWidth: 120 }}
            >
              {saving ? <Loader size={16} style={{ animation: 'spin 1s linear infinite' }} /> : null}
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};

// ─── Confirm Dialog ──────────────────────────────────────────────────────────

const ConfirmDialog = ({ title, message, onConfirm, onCancel, danger }) => createPortal(
  <div
    onClick={(e) => { if (e.target === e.currentTarget) onCancel(); }}
    style={{
      position: 'fixed', inset: 0, zIndex: 10001,
      background: 'rgba(15,23,42,0.6)', backdropFilter: 'blur(6px)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px'
    }}
  >
    <div style={{ width: '100%', maxWidth: '420px', background: '#fff', borderRadius: '16px', padding: '28px', boxShadow: '0 25px 60px rgba(0,0,0,0.25)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '14px' }}>
        <div style={{ width: 40, height: 40, borderRadius: '12px', background: danger ? '#fef2f2' : '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <AlertCircle size={20} color={danger ? '#ef4444' : '#3b82f6'} />
        </div>
        <h3 style={{ margin: 0, fontSize: '17px', fontWeight: '700' }}>{title}</h3>
      </div>
      <p style={{ margin: '0 0 24px', fontSize: '14px', color: '#64748b', lineHeight: '1.6' }}>{message}</p>
      <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
        <button className="btn btn-outline" onClick={onCancel}>Cancel</button>
        <button
          className="btn"
          onClick={onConfirm}
          style={{ background: danger ? '#ef4444' : '#2563eb', color: '#fff' }}
        >
          {danger ? 'Delete' : 'Confirm'}
        </button>
      </div>
    </div>
  </div>,
  document.body
);

// ─── Action Menu ─────────────────────────────────────────────────────────────

const ActionMenu = ({ campaign, onView, onEdit, onDelete, onDuplicate, onToggleStatus }) => {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0 });
  const ref = useRef();
  const btnRef = useRef();

  useEffect(() => {
    const close = (e) => {
      if (
        ref.current && !ref.current.contains(e.target) &&
        btnRef.current && !btnRef.current.contains(e.target)
      ) setOpen(false);
    };
    const closeOnScroll = () => setOpen(false);
    document.addEventListener('mousedown', close);
    window.addEventListener('scroll', closeOnScroll, true);
    return () => {
      document.removeEventListener('mousedown', close);
      window.removeEventListener('scroll', closeOnScroll, true);
    };
  }, []);

  const handleToggle = () => {
    if (!open && btnRef.current) {
      const rect = btnRef.current.getBoundingClientRect();
      const menuH = 190;
      const top = (window.innerHeight - rect.bottom < menuH)
        ? rect.top - menuH - 4
        : rect.bottom + 4;
      setMenuPos({ top, left: rect.right - 184 });
    }
    setOpen(v => !v);
  };

  const items = [
    { icon: Eye, label: 'View Details', action: onView, color: '#3b82f6' },
    { icon: Edit2, label: 'Edit Campaign', action: onEdit, color: '#7c3aed' },
    { icon: campaign.status === 'active' ? PauseCircle : CheckCircle, 
      label: campaign.status === 'active' ? 'Pause Campaign' : 'Resume Campaign', 
      action: onToggleStatus, 
      color: campaign.status === 'active' ? '#f59e0b' : '#10b981',
      disabled: campaign.status !== 'active' && campaign.status !== 'paused'
    },
    { icon: Copy, label: 'Duplicate', action: onDuplicate, color: '#0891b2' },
    { divider: true },
    { icon: Trash2, label: 'Delete Campaign', action: onDelete, color: '#ef4444', danger: true },
  ];

  return (
    <>
      <button
        ref={btnRef}
        onClick={handleToggle}
        style={{
          width: 32, height: 32, borderRadius: '8px',
          border: '1px solid #e2e8f0', background: open ? '#f1f5f9' : '#fff',
          cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
          transition: 'all 0.15s'
        }}
      >
        <MoreHorizontal size={16} color="#475569" />
      </button>

      {open && createPortal(
        <div
          ref={ref}
          style={{
            position: 'fixed',
            top: menuPos.top,
            left: menuPos.left,
            zIndex: 99999,
            background: '#fff',
            borderRadius: '12px',
            boxShadow: '0 8px 30px rgba(0,0,0,0.2)',
            border: '1px solid #e2e8f0',
            minWidth: '184px',
            padding: '6px',
            animation: 'fadeInScale 0.12s ease'
          }}
        >
          {items.map((item, i) =>
            item.divider ? (
              <div key={i} style={{ height: '1px', background: '#f1f5f9', margin: '4px 0' }} />
            ) : (
              <button
                key={item.label}
                onClick={() => { setOpen(false); item.action(); }}
                disabled={item.disabled}
                style={{
                  display: 'flex', alignItems: 'center', gap: '10px',
                  width: '100%', padding: '9px 12px', border: 'none',
                  background: 'transparent', cursor: item.disabled ? 'not-allowed' : 'pointer', borderRadius: '8px',
                  fontSize: '13px', fontWeight: '500',
                  color: item.danger ? item.color : (item.disabled ? '#94a3b8' : '#334155'),
                  opacity: item.disabled ? 0.6 : 1,
                  transition: 'background 0.1s'
                }}
                onMouseEnter={e => { if (!item.disabled) e.currentTarget.style.background = item.danger ? '#fef2f2' : '#f8fafc'; }}
                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
              >
                <item.icon size={15} color={item.disabled ? '#94a3b8' : item.color} />
                {item.label}
              </button>
            )
          )}
        </div>,
        document.body
      )}
    </>
  );
};

// ─── Status Badge ─────────────────────────────────────────────────────────────

const StatusBadge = ({ status }) => {
  const sc = statusConfig(status);
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: '5px',
      padding: '4px 10px', borderRadius: '20px',
      fontSize: '11px', fontWeight: '600',
      background: sc.bg, color: sc.color
    }}>
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: sc.dot }} />
      {sc.label}
    </span>
  );
};

// ─── Main Component ──────────────────────────────────────────────────────────

const Campaigns = () => {
  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [detailsTarget, setDetailsTarget] = useState(null);
  const [editTarget, setEditTarget] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [formData, setFormData] = useState({ title: '', description: '', payout: '', budget: '', startDate: '', endDate: '' });
  const [formError, setFormError] = useState('');
  const [creating, setCreating] = useState(false);
  const [commissionRate, setCommissionRate] = useState(10);

  const { user } = useAuth();
  const paymentsVisible = useClientPaymentsVisible();

  const fetchCampaigns = useCallback(async () => {
    if (!user?.uid) return;
    setLoading(true);
    try {
      const q = query(collection(db, 'campaigns'), where('clientId', '==', user.uid));
      const snap = await getDocs(q);
      const data = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      data.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      setCampaigns(data);
    } catch (err) {
      console.error('Error fetching campaigns:', err);
    } finally {
      setLoading(false);
    }
  }, [user?.uid]);

  useEffect(() => { 
    if (user?.uid) {
      fetchCampaigns(); 
    }
  }, [fetchCampaigns, user?.uid]);

  // Platform commission % (set by the super admin) — used to preview the
  // all-in client price per lead before a campaign is created.
  useEffect(() => {
    getDoc(doc(db, 'platform_settings', 'main'))
      .then(snap => {
        if (snap.exists() && snap.data().platformCommission != null) {
          setCommissionRate(Number(snap.data().platformCommission) || 0);
        }
      })
      .catch(() => { /* fall back to default 10% */ });
  }, []);

  const handleCreateCampaign = async (e) => {
    e.preventDefault();
    setFormError('');
    if (formData.startDate && formData.endDate && formData.endDate < formData.startDate) {
      setFormError('End date cannot be before start date.');
      return;
    }
    setCreating(true);
    try {
      // Campaign creation is server-side: it atomically reserves the budget
      // from the client's wallet (prevents over-committing funds).
      const createCampaignFn = httpsCallable(functions, 'createCampaign');
      await createCampaignFn({
        title: formData.title,
        description: formData.description,
        payout: Number(formData.payout) || 0,
        budget: Number(formData.budget) || 0,
        startDate: formData.startDate,
        endDate: formData.endDate,
      });
      setShowCreateModal(false);
      setFormData({ title: '', description: '', payout: '', budget: '', startDate: '', endDate: '' });
      fetchCampaigns();
    } catch (err) {
      const code = err?.code ?? '';
      const msg =
        code === 'functions/unauthenticated' ? 'Please sign in again to continue.' :
        code === 'functions/invalid-argument' ? err.message :
        code === 'functions/permission-denied' ? 'You do not have permission to create campaigns.' :
        code === 'functions/resource-exhausted' ? 'Insufficient wallet balance to create this campaign.' :
        (code === 'functions/internal' || code === 'functions/unavailable')
          ? 'Could not reach the server. Check your connection and try again.' :
        err?.message || 'Failed to create campaign.';
      setFormError(msg);
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteDoc(doc(db, 'campaigns', deleteTarget.id));
      setDeleteTarget(null);
      fetchCampaigns();
    } catch (err) {
      alert('Failed to delete: ' + err.message);
    }
  };

  const handleToggleStatus = async (camp) => {
    if (camp.status !== 'active' && camp.status !== 'paused') return;
    const newStatus = camp.status === 'active' ? 'paused' : 'active';
    try {
      const batch = writeBatch(db);
      
      // 1. Update Campaign
      batch.update(doc(db, 'campaigns', camp.id), {
        status: newStatus,
        updatedAt: serverTimestamp()
      });

      // 2. Sync with worker Tasks
      const tasksQuery = query(collection(db, 'tasks'), where('campaignId', '==', camp.id));
      const tasksSnap = await getDocs(tasksQuery);
      tasksSnap.forEach(tDoc => {
        batch.update(tDoc.ref, { 
          status: newStatus,
          updatedAt: serverTimestamp()
        });
      });

      await batch.commit();
      fetchCampaigns();
    } catch (err) {
      alert('Failed to toggle status: ' + err.message);
    }
  };

  const handleDuplicate = async (camp) => {
    try {
      await addDoc(collection(db, 'campaigns'), {
        title: `${camp.title || camp.name} (Copy)`,
        name: `${camp.title || camp.name} (Copy)`,
        description: camp.description || '',
        payout: camp.payout || 0,
        budget: camp.budget || 0,
        clientId: auth.currentUser.uid,
        campaignCode: await generateUniqueCampaignCode(),
        status: 'pending',
        spentAmount: 0,
        leadCount: 0,
        createdAt: serverTimestamp()
      });
      fetchCampaigns();
    } catch (err) {
      alert('Duplication failed: ' + err.message);
    }
  };

  // Stats
  const total = campaigns.length;
  const active = campaigns.filter(c => c.status === 'active').length;
  const totalBudget = campaigns.reduce((s, c) => s + Number(c.budget || 0), 0);
  const totalLeads = campaigns.reduce((s, c) => s + Number(c.leadCount || 0), 0);

  const filtered = campaigns.filter(c => {
    const name = (c.title || c.name || '').toLowerCase();
    const matchSearch = !search || name.includes(search.toLowerCase());
    const matchStatus = statusFilter === 'all' || c.status === statusFilter;
    return matchSearch && matchStatus;
  });

  return (
    <div style={{ padding: '0' }}>
      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes fadeInScale {
          from { opacity: 0; transform: scale(0.95) translateY(-4px); }
          to { opacity: 1; transform: scale(1) translateY(0); }
        }
        .campaign-row:hover { background: #fafbfc !important; }
        .campaign-row:hover .row-actions { opacity: 1 !important; }
      `}</style>

      {/* === Modals === */}
      {detailsTarget && <CampaignDetailsModal campaign={detailsTarget} onClose={() => setDetailsTarget(null)} />}
      {editTarget && <EditCampaignModal campaign={editTarget} onClose={() => setEditTarget(null)} onSaved={fetchCampaigns} />}
      {deleteTarget && (
        <ConfirmDialog
          title="Delete Campaign"
          message={`Are you sure you want to delete "${deleteTarget.title || deleteTarget.name}"? This action cannot be undone.`}
          onConfirm={handleDelete}
          onCancel={() => setDeleteTarget(null)}
          danger
        />
      )}

      {/* === Create Modal === */}
      {showCreateModal && createPortal(
        <div
          onClick={(e) => { if (e.target === e.currentTarget) setShowCreateModal(false); }}
          style={{
            position: 'fixed', inset: 0, zIndex: 9999,
            background: 'rgba(15,23,42,0.6)', backdropFilter: 'blur(6px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px'
          }}
        >
          <div style={{ width: '100%', maxWidth: '620px', background: '#fff', borderRadius: '20px', boxShadow: '0 25px 60px rgba(0,0,0,0.25)', maxHeight: '92vh', overflowY: 'auto' }}>
            <div style={{ padding: '24px 28px', borderBottom: '1px solid #e2e8f0', background: 'linear-gradient(135deg, #f8fafc, #eff6ff)', borderRadius: '20px 20px 0 0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div style={{ width: 40, height: 40, borderRadius: '12px', background: 'linear-gradient(135deg, #2563eb, #7c3aed)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Plus size={18} color="#fff" />
                  </div>
                  <div>
                    <h2 style={{ margin: 0, fontSize: '18px', fontWeight: '700' }}>Create New Campaign</h2>
                    <p style={{ margin: 0, fontSize: '12px', color: '#64748b' }}>Set up your outreach campaign</p>
                  </div>
                </div>
                <button onClick={() => setShowCreateModal(false)} style={{ width: 32, height: 32, borderRadius: '8px', border: '1px solid #e2e8f0', background: '#fff', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <X size={16} color="#64748b" />
                </button>
              </div>
            </div>

            <form onSubmit={handleCreateCampaign} style={{ padding: '24px 28px' }}>
              {formError && (
                <div style={{ padding: '10px 14px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '8px', color: '#dc2626', fontSize: '13px', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <AlertCircle size={14} /> {formError}
                </div>
              )}

              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#475569', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.4px' }}>Campaign Title *</label>
                <input required className="input-field" placeholder="e.g. Real Estate Q4 Outreach" value={formData.title} onChange={e => setFormData({ ...formData, title: e.target.value })} />
              </div>

              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#475569', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.4px' }}>Description & Call Script</label>
                <textarea required className="input-field" style={{ minHeight: '90px', resize: 'vertical' }} placeholder="Goal of calls, key talking points, script..." value={formData.description} onChange={e => setFormData({ ...formData, description: e.target.value })} />
              </div>

              <div style={{ display: paymentsVisible ? 'grid' : 'none', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '16px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#475569', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.4px' }}>Payout / Lead (₹) *</label>
                  <input required={paymentsVisible} type="number" min="1" className="input-field" placeholder="50" value={formData.payout} onChange={e => setFormData({ ...formData, payout: e.target.value })} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#475569', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.4px' }}>Total Budget (₹) *</label>
                  <input required={paymentsVisible} type="number" min="1" className="input-field" placeholder="10000" value={formData.budget} onChange={e => setFormData({ ...formData, budget: e.target.value })} />
                </div>
              </div>

              {paymentsVisible && Number(formData.payout) > 0 && (
                <div style={{ marginBottom: '16px', padding: '14px 16px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', fontSize: '13px', color: '#334155' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                    <span>Employee payout / lead</span>
                    <strong>₹{Number(formData.payout).toLocaleString()}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px', color: '#64748b' }}>
                    <span>Platform fee ({commissionRate}%)</span>
                    <span>₹{(Number(formData.payout) * commissionRate / 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: '6px', borderTop: '1px solid #e2e8f0', fontWeight: 700, color: '#0f172a' }}>
                    <span>You pay / lead</span>
                    <span>₹{(Number(formData.payout) * (1 + commissionRate / 100)).toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
                  </div>
                  {Number(formData.budget) > 0 && (
                    <div style={{ marginTop: '8px', fontSize: '12px', color: '#64748b' }}>
                      Your ₹{Number(formData.budget).toLocaleString()} budget covers about{' '}
                      <strong style={{ color: '#0f172a' }}>
                        {Math.floor(Number(formData.budget) / (Number(formData.payout) * (1 + commissionRate / 100)))}
                      </strong>{' '}
                      leads.
                    </div>
                  )}
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 160px), 1fr))', gap: '16px', marginBottom: '28px' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#475569', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.4px' }}>Start Date</label>
                  <input type="date" aria-label="Start Date" className="input-field" max={formData.endDate || '9999-12-31'} value={formData.startDate} onChange={e => setFormData({ ...formData, startDate: e.target.value })} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: '600', color: '#475569', marginBottom: '6px', textTransform: 'uppercase', letterSpacing: '0.4px' }}>End Date</label>
                  <input type="date" aria-label="End Date" className="input-field" min={formData.startDate || undefined} max="9999-12-31" value={formData.endDate} onChange={e => setFormData({ ...formData, endDate: e.target.value })} />
                </div>
              </div>

              <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-outline" onClick={() => setShowCreateModal(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={creating} style={{ minWidth: 160 }}>
                  {creating ? <><Loader size={14} style={{ animation: 'spin 1s linear infinite' }} /> Creating...</> : <><Plus size={15} /> Create Campaign</>}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* === Page Header === */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '28px' }}>
        <div>
          <h1 style={{ fontSize: '28px', fontWeight: '800', color: '#0f172a', margin: '0 0 6px', letterSpacing: '-0.5px' }}>
            Campaign Management
          </h1>
          <p style={{ margin: 0, fontSize: '14px', color: '#64748b' }}>
            Create and monitor your outreach campaigns in real time.
          </p>
        </div>
        <button
          className="btn btn-primary"
          onClick={() => setShowCreateModal(true)}
          style={{
            background: 'linear-gradient(135deg, #1e293b, #0f172a)',
            boxShadow: '0 4px 14px rgba(15,23,42,0.25)',
            borderRadius: '12px', padding: '11px 20px'
          }}
        >
          <Plus size={17} />
          Create Campaign
        </button>
      </div>

      {/* === Stats Cards === */}
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${paymentsVisible ? 4 : 3}, 1fr)`, gap: '16px', marginBottom: '28px' }}>
        {[
          { label: 'Total Campaigns', value: total, icon: Megaphone, gradient: 'linear-gradient(135deg, #667eea, #764ba2)', sub: 'All time' },
          { label: 'Active Now', value: active, icon: TrendingUp, gradient: 'linear-gradient(135deg, #10b981, #059669)', sub: 'Running' },
          ...(paymentsVisible ? [{ label: 'Total Budget', value: formatCurrency(totalBudget), icon: DollarSign, gradient: 'linear-gradient(135deg, #f59e0b, #d97706)', sub: 'Allocated' }] : []),
          { label: 'Total Leads', value: totalLeads.toLocaleString(), icon: Users, gradient: 'linear-gradient(135deg, #3b82f6, #2563eb)', sub: 'Uploaded' },
        ].map(card => (
          <div key={card.label} style={{
            background: '#fff', border: '1px solid #e2e8f0', borderRadius: '16px',
            padding: '20px', display: 'flex', alignItems: 'center', gap: '16px',
            boxShadow: '0 1px 4px rgba(0,0,0,0.04)', transition: 'box-shadow 0.2s, transform 0.2s'
          }}
            onMouseEnter={e => { e.currentTarget.style.boxShadow = '0 8px 20px rgba(0,0,0,0.1)'; e.currentTarget.style.transform = 'translateY(-2px)'; }}
            onMouseLeave={e => { e.currentTarget.style.boxShadow = '0 1px 4px rgba(0,0,0,0.04)'; e.currentTarget.style.transform = 'translateY(0)'; }}
          >
            <div style={{ width: 48, height: 48, borderRadius: '14px', background: card.gradient, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, boxShadow: '0 4px 12px rgba(0,0,0,0.15)' }}>
              <card.icon size={22} color="#fff" />
            </div>
            <div>
              <p style={{ margin: '0 0 2px', fontSize: '11px', fontWeight: '600', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.5px' }}>{card.label}</p>
              <p style={{ margin: '0 0 2px', fontSize: '22px', fontWeight: '800', color: '#0f172a', lineHeight: 1 }}>{loading ? '—' : card.value}</p>
              <p style={{ margin: 0, fontSize: '11px', color: '#94a3b8' }}>{card.sub}</p>
            </div>
          </div>
        ))}
      </div>

      {/* === Table Card === */}
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '18px', overflow: 'hidden', boxShadow: '0 1px 4px rgba(0,0,0,0.04)' }}>
        {/* Toolbar */}
        <div style={{ padding: '16px 20px', borderBottom: '1px solid #f1f5f9', display: 'flex', gap: '12px', alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: 1, maxWidth: '360px' }}>
            <Search size={15} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
            <input
              placeholder="Search campaigns..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              style={{
                width: '100%', padding: '9px 12px 9px 36px',
                border: '1px solid #e2e8f0', borderRadius: '10px',
                fontSize: '13px', outline: 'none', background: '#f8fafc',
                transition: 'border 0.15s, box-shadow 0.15s'
              }}
              onFocus={e => { e.target.style.border = '1px solid #3b82f6'; e.target.style.boxShadow = '0 0 0 3px rgba(59,130,246,0.1)'; }}
              onBlur={e => { e.target.style.border = '1px solid #e2e8f0'; e.target.style.boxShadow = 'none'; }}
            />
          </div>

          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            style={{
              padding: '9px 12px', border: '1px solid #e2e8f0', borderRadius: '10px',
              fontSize: '13px', color: '#334155', background: '#f8fafc', cursor: 'pointer', outline: 'none'
            }}
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="paused">Paused</option>
            <option value="pending">Pending</option>
            <option value="completed">Completed</option>
          </select>

          <button
            onClick={fetchCampaigns}
            title="Refresh"
            style={{ width: 38, height: 38, borderRadius: '10px', border: '1px solid #e2e8f0', background: '#f8fafc', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'background 0.15s' }}
            onMouseEnter={e => e.currentTarget.style.background = '#f1f5f9'}
            onMouseLeave={e => e.currentTarget.style.background = '#f8fafc'}
          >
            <RefreshCw size={15} color="#64748b" />
          </button>

          <span style={{ marginLeft: 'auto', fontSize: '12px', color: '#94a3b8' }}>
            {filtered.length} campaign{filtered.length !== 1 ? 's' : ''}
          </span>
        </div>

        {/* Table */}
        {loading ? (
          <div style={{ padding: '60px', textAlign: 'center' }}>
            <Loader size={28} style={{ animation: 'spin 1s linear infinite' }} color="#3b82f6" />
            <p style={{ marginTop: 12, color: '#94a3b8', fontSize: '14px' }}>Loading campaigns...</p>
          </div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: '80px 40px', textAlign: 'center' }}>
            <div style={{ width: 64, height: 64, borderRadius: '20px', background: '#f8fafc', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
              <Megaphone size={32} color="#cbd5e1" />
            </div>
            <h3 style={{ margin: '0 0 8px', fontSize: '16px', fontWeight: '600', color: '#1e293b' }}>
              {search || statusFilter !== 'all' ? 'No campaigns match your filters' : 'No campaigns yet'}
            </h3>
            <p style={{ margin: '0 0 20px', fontSize: '14px', color: '#94a3b8' }}>
              {search || statusFilter !== 'all' ? 'Try adjusting your search or filter.' : 'Create your first campaign to get started.'}
            </p>
            {!search && statusFilter === 'all' && (
              <button className="btn btn-primary" onClick={() => setShowCreateModal(true)}>
                <Plus size={15} /> Create Campaign
              </button>
            )}
          </div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ background: '#fafbfc', borderBottom: '1px solid #f1f5f9' }}>
                {['Campaign', 'Status', ...(paymentsVisible ? ['Budget', 'Payout / Lead'] : []), 'Leads', 'Progress', 'Created', ''].map(h => (
                  <th key={h} style={{
                    padding: '11px 18px', textAlign: 'left',
                    fontSize: '11px', fontWeight: '700', color: '#94a3b8',
                    textTransform: 'uppercase', letterSpacing: '0.6px',
                    whiteSpace: 'nowrap'
                  }}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((camp, idx) => {
                const budget = Number(camp.budget || 0);
                const spent = Number(camp.spentAmount || 0);
                const pct = budget ? Math.min(100, Math.round((spent / budget) * 100)) : 0;

                return (
                  <tr
                    key={camp.id}
                    className="campaign-row"
                    style={{ borderBottom: '1px solid #f8fafc', transition: 'background 0.1s', cursor: 'default' }}
                  >
                    {/* Campaign Name */}
                    <td style={{ padding: '16px 18px', maxWidth: '220px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <div style={{
                          width: 36, height: 36, borderRadius: '10px', flexShrink: 0,
                          background: `hsl(${(idx * 47 + 200) % 360}, 65%, 92%)`,
                          display: 'flex', alignItems: 'center', justifyContent: 'center'
                        }}>
                          <Megaphone size={16} color={`hsl(${(idx * 47 + 200) % 360}, 60%, 40%)`} />
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <p style={{ margin: 0, fontWeight: '600', fontSize: '13px', color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {camp.title || camp.name}
                          </p>
                          <p style={{ margin: 0, fontSize: '11px', color: '#94a3b8' }}>
                            {camp.campaignCode ? `${camp.campaignCode} · ` : ''}{formatDate(camp.createdAt)}
                          </p>
                        </div>
                      </div>
                    </td>

                    {/* Status */}
                    <td style={{ padding: '16px 18px' }}>
                      <StatusBadge status={camp.status} />
                    </td>

                    {/* Budget */}
                    {paymentsVisible && (
                      <td style={{ padding: '16px 18px' }}>
                        <span style={{ fontSize: '13px', fontWeight: '600', color: '#1e293b' }}>{formatCurrency(camp.budget)}</span>
                      </td>
                    )}

                    {/* Payout */}
                    {paymentsVisible && (
                      <td style={{ padding: '16px 18px' }}>
                        <span style={{ fontSize: '13px', fontWeight: '600', color: '#059669' }}>{formatCurrency(camp.payout)}</span>
                      </td>
                    )}

                    {/* Leads count */}
                    <td style={{ padding: '16px 18px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                        <Users size={13} color="#94a3b8" />
                        <span style={{ fontSize: '13px', fontWeight: '600', color: '#334155' }}>{(camp.leadCount || 0).toLocaleString()}</span>
                      </div>
                    </td>

                    {/* Progress */}
                    <td style={{ padding: '16px 18px', width: '130px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <div style={{ flex: 1, height: 6, background: '#f1f5f9', borderRadius: '99px', overflow: 'hidden' }}>
                          <div style={{ height: '100%', width: `${pct}%`, background: 'linear-gradient(90deg, #3b82f6, #7c3aed)', borderRadius: '99px' }} />
                        </div>
                        <span style={{ fontSize: '11px', fontWeight: '600', color: '#64748b', whiteSpace: 'nowrap' }}>{pct}%</span>
                      </div>
                    </td>

                    {/* Created */}
                    <td style={{ padding: '16px 18px' }}>
                      <span style={{ fontSize: '12px', color: '#94a3b8' }}>{formatDate(camp.createdAt)}</span>
                    </td>

                    {/* Actions */}
                    <td style={{ padding: '16px 18px', textAlign: 'right' }}>
                      <div className="row-actions" style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '6px', opacity: 1 }}>
                        <ActionMenu
                          campaign={camp}
                          onView={() => setDetailsTarget(camp)}
                          onEdit={() => setEditTarget(camp)}
                          onDelete={() => setDeleteTarget(camp)}
                          onDuplicate={() => handleDuplicate(camp)}
                          onToggleStatus={() => handleToggleStatus(camp)}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};

export default Campaigns;
