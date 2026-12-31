import React, { useState, useEffect, useRef } from 'react';
import {
  collection, query, where, onSnapshot, limit,
  doc, updateDoc
} from 'firebase/firestore';
import { db, functions } from '../services/firebase';
import { httpsCallable } from 'firebase/functions';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import EmployeeIdCard from '../components/EmployeeIdCard';
import {
  Search, UserCheck, UserX, Clock, AlertCircle, MoreHorizontal,
  Eye, Edit2, Trash2, History, Shield, ShieldOff, DollarSign,
  X, Loader, User, Phone, Mail, Calendar, CreditCard, CheckCircle,
  TrendingUp, ClipboardList, RefreshCw
} from 'lucide-react';

// Admin SDK–backed deletion: removes the Auth account + Firestore doc
// (a client deleteDoc would orphan the Auth user).
const deleteUserAccountFn = httpsCallable(functions, 'deleteUserAccount');

// ─── Helpers ─────────────────────────────────────────────────────────────────

const KYC_CONFIG = {
  approved: { icon: UserCheck, badge: 'badge-success', color: 'var(--success)', label: 'Approved' },
  rejected: { icon: UserX,    badge: 'badge-danger',  color: 'var(--danger)',  label: 'Rejected' },
  pending:  { icon: Clock,    badge: 'badge-warning', color: 'var(--warning)', label: 'Pending'  },
};

function fmtDate(ts) {
  if (!ts) return 'N/A';
  const d = ts.toDate ? ts.toDate() : new Date(ts.seconds * 1000);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

// ─── Portal Dropdown ─────────────────────────────────────────────────────────

const WorkerActionMenu = ({ worker, onView, onEdit, onHistory, onToggleKyc, onDelete }) => {
  const [open, setOpen]     = useState(false);
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0 });
  const btnRef = useRef();
  const menuRef = useRef();

  useEffect(() => {
    const close = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target) &&
          btnRef.current && !btnRef.current.contains(e.target)) setOpen(false);
    };
    const onScroll = () => setOpen(false);
    document.addEventListener('mousedown', close);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', close);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, []);

  const toggle = () => {
    if (!open && btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      const menuH = 220;
      const top = window.innerHeight - r.bottom < menuH ? r.top - menuH - 4 : r.bottom + 4;
      setMenuPos({ top, left: r.right - 200 });
    }
    setOpen(v => !v);
  };

  const isApproved = worker.kycStatus === 'approved';

  const items = [
    { icon: Eye,       label: 'View Details',      action: onView,                 color: '#3b82f6' },
    { icon: Edit2,     label: 'Edit Employee',      action: onEdit,                 color: '#7c3aed' },
    { icon: History,   label: 'Task History',       action: onHistory,              color: '#0891b2' },
    { divider: true },
    { icon: isApproved ? ShieldOff : Shield,
                       label: isApproved ? 'Revoke KYC' : 'Approve KYC',
                       action: onToggleKyc,
                       color: isApproved ? '#f59e0b' : '#10b981' },
    { divider: true },
    { icon: Trash2,    label: 'Delete Employee',    action: onDelete,               color: '#ef4444', danger: true },
  ];

  return (
    <>
      <button
        ref={btnRef}
        onClick={toggle}
        className="btn-icon"
        style={{
          width: 32, height: 32, border: '1px solid var(--border-primary)',
          background: open ? 'var(--bg-elevated)' : 'transparent',
          borderRadius: '8px', cursor: 'pointer',
          display: 'flex', alignItems: 'center', justifyContent: 'center'
        }}
        title="Actions"
      >
        <MoreHorizontal size={16} color="var(--text-secondary)" />
      </button>

      {open && createPortal(
        <div ref={menuRef} style={{
          position: 'fixed', top: menuPos.top, left: menuPos.left,
          zIndex: 99999, background: 'var(--bg-elevated)', borderRadius: '12px',
          boxShadow: '0 12px 32px rgba(16,24,40,0.16)', border: '1px solid var(--border-color)',
          minWidth: '200px', padding: '6px',
          animation: 'fadeInScale 0.12s ease'
        }}>
          {items.map((item, i) =>
            item.divider ? (
              <div key={i} style={{ height: '1px', background: 'var(--border-color)', margin: '4px 0' }} />
            ) : (
              <button
                key={item.label}
                onClick={() => { setOpen(false); item.action(); }}
                style={{
                  display: 'flex', alignItems: 'center', gap: '10px',
                  width: '100%', padding: '9px 12px', border: 'none',
                  background: 'transparent', cursor: 'pointer', borderRadius: '8px',
                  fontSize: '13px', fontWeight: '500',
                  color: item.danger ? 'var(--danger)' : 'var(--text-primary)',
                  textAlign: 'left'
                }}
                onMouseEnter={e => e.currentTarget.style.background = item.danger ? 'var(--danger-bg)' : 'var(--fill-subtle)'}
                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
              >
                <item.icon size={15} color={item.color} />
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

// ─── Worker Details Modal ─────────────────────────────────────────────────────

const WorkerDetailsModal = ({ worker, onClose }) => {
  const dialog = useRef(null);
  useEffect(() => { dialog.current?.showModal(); }, []);

  return createPortal(
    <dialog ref={dialog} className="employee-id-dialog" aria-labelledby="employee-details-title" onClose={onClose}
      onClick={event => { if (event.target === event.currentTarget) dialog.current.close(); }}>
      <EmployeeIdCard employee={worker} administrative onClose={() => dialog.current.close()} />
    </dialog>,
    document.body
  );
};

// ─── Edit Worker Modal ────────────────────────────────────────────────────────

const EditWorkerModal = ({ worker, onClose, onSaved }) => {
  const [form, setForm] = useState({
    name: worker.name || worker.fullName || '',
    email: worker.email || '',
    phone: worker.phone || '',
    kycStatus: worker.kycStatus || 'pending',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await updateDoc(doc(db, 'users', worker.id), {
        name: form.name,
        fullName: form.name,
        email: form.email,
        phone: form.phone,
        kycStatus: form.kycStatus,
      });
      onSaved?.();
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
        position: 'fixed', inset: 0, zIndex: 10001,
        background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(6px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px'
      }}
    >
      <div style={{
        width: '100%', maxWidth: '480px', background: 'var(--bg-elevated)',
        borderRadius: '20px', border: '1px solid var(--border-color)',
        boxShadow: '0 24px 60px rgba(16,24,40,0.22)'
      }}>
        <div style={{ padding: '22px 26px', borderBottom: '1px solid rgba(255,255,255,0.08)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{ width: 34, height: 34, borderRadius: '10px', background: 'var(--accent-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Edit2 size={16} color="var(--accent-primary)" />
            </div>
            <h2 style={{ margin: 0, fontSize: '17px', fontWeight: '700', color: 'var(--text-primary)' }}>Edit Employee</h2>
          </div>
          <button onClick={onClose} style={{ width: 30, height: 30, border: '1px solid rgba(255,255,255,0.1)', background: 'transparent', borderRadius: '8px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <X size={14} color="var(--text-secondary)" />
          </button>
        </div>

        <form onSubmit={handleSave} style={{ padding: '22px 26px' }}>
          {error && (
            <div style={{ padding: '10px 14px', background: 'var(--danger-bg)', border: '1px solid rgba(229,72,77,0.3)', borderRadius: '8px', color: 'var(--danger)', fontSize: '13px', marginBottom: '16px' }}>
              {error}
            </div>
          )}

          {[
            { label: 'Full Name', key: 'name', type: 'text', placeholder: 'Employee name' },
            { label: 'Email',     key: 'email', type: 'email', placeholder: 'employee@email.com' },
            { label: 'Phone',     key: 'phone', type: 'tel',  placeholder: '+91 9876543210' },
          ].map(f => (
            <div key={f.key} style={{ marginBottom: '14px' }}>
              <label style={{ display: 'block', fontSize: '11px', fontWeight: '600', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.4px', marginBottom: '6px' }}>{f.label}</label>
              <input
                type={f.type}
                className="input-field"
                style={{ margin: 0 }}
                placeholder={f.placeholder}
                value={form[f.key]}
                onChange={e => setForm({ ...form, [f.key]: e.target.value })}
              />
            </div>
          ))}

          <div style={{ marginBottom: '22px' }}>
            <label style={{ display: 'block', fontSize: '11px', fontWeight: '600', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.4px', marginBottom: '6px' }}>KYC Status</label>
            <select
              className="input-field"
              style={{ margin: 0, cursor: 'pointer' }}
              value={form.kycStatus}
              onChange={e => setForm({ ...form, kycStatus: e.target.value })}
            >
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>

          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={saving} style={{ minWidth: '120px' }}>
              {saving ? <Loader size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <CheckCircle size={14} />}
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};

// ─── Task History Modal ───────────────────────────────────────────────────────

const TaskHistoryModal = ({ worker, onClose }) => {
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const q = query(
      collection(db, 'task_assignments'),
      where('userId', '==', worker.id),
      limit(50)
    );
    const unsub = onSnapshot(q, (snap) => {
      const items = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      items.sort((a, b) => (b.acceptedAt?.seconds ?? 0) - (a.acceptedAt?.seconds ?? 0));
      setAssignments(items);
      setLoading(false);
    });
    return () => unsub();
  }, [worker.id]);

  const statusColor = (s) => {
    switch (s) {
      case 'approved': case 'completed': return { bg: 'var(--success-bg)', color: 'var(--success)' };
      case 'rejected': return { bg: 'var(--danger-bg)', color: 'var(--danger)' };
      case 'submitted': return { bg: 'var(--accent-soft)', color: 'var(--accent-primary)' };
      default: return { bg: 'var(--warning-bg)', color: 'var(--warning)' };
    }
  };

  return createPortal(
    <div
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{
        position: 'fixed', inset: 0, zIndex: 10001,
        background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(6px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px'
      }}
    >
      <div style={{
        width: '100%', maxWidth: '720px', background: 'var(--bg-elevated)',
        borderRadius: '20px', border: '1px solid var(--border-color)',
        boxShadow: '0 24px 60px rgba(16,24,40,0.22)',
        maxHeight: 'calc(100vh - 48px)', display: 'flex', flexDirection: 'column'
      }}>
        {/* Header */}
        <div style={{ padding: '22px 26px', borderBottom: '1px solid rgba(255,255,255,0.08)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{ width: 34, height: 34, borderRadius: '10px', background: 'var(--accent-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <History size={16} color="var(--accent-primary)" />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '17px', fontWeight: '700', color: 'var(--text-primary)' }}>Task History</h2>
              <p style={{ margin: 0, fontSize: '12px', color: 'var(--text-tertiary)' }}>{worker.name || worker.fullName} — {assignments.length} tasks</p>
            </div>
          </div>
          <button onClick={onClose} style={{ width: 30, height: 30, border: '1px solid rgba(255,255,255,0.1)', background: 'transparent', borderRadius: '8px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <X size={14} color="var(--text-secondary)" />
          </button>
        </div>

        {/* Body */}
        <div style={{ overflowY: 'auto', flex: 1 }}>
          {loading ? (
            <div style={{ padding: '48px', textAlign: 'center' }}>
              <Loader size={26} style={{ animation: 'spin 1s linear infinite' }} color="#3b82f6" />
            </div>
          ) : assignments.length === 0 ? (
            <div style={{ padding: '60px', textAlign: 'center' }}>
              <ClipboardList size={36} color="var(--text-tertiary)" style={{ marginBottom: 12 }} />
              <p style={{ color: 'var(--text-tertiary)', fontSize: '14px', margin: 0 }}>No task history found for this employee.</p>
            </div>
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead style={{ position: 'sticky', top: 0, background: 'var(--bg-elevated)', zIndex: 2 }}>
                <tr style={{ borderBottom: '1px solid var(--border-color)' }}>
                  {['Task ID', 'Campaign', 'Accepted', 'Submitted', 'Status', 'Earnings'].map(h => (
                    <th key={h} style={{ padding: '10px 16px', textAlign: 'left', fontSize: '10px', fontWeight: '700', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.6px' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {assignments.map(a => {
                  const sc = statusColor(a.status);
                  return (
                    <tr key={a.id} style={{ borderBottom: '1px solid var(--border-color)' }}>
                      <td style={{ padding: '12px 16px', fontSize: '12px', fontFamily: 'monospace', color: 'var(--accent-primary)' }}>{a.taskId?.slice(0, 10) || '—'}</td>
                      <td style={{ padding: '12px 16px', fontSize: '13px', color: 'var(--text-secondary)', maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.campaignTitle || a.taskTitle || '—'}</td>
                      <td style={{ padding: '12px 16px', fontSize: '12px', color: 'var(--text-tertiary)' }}>{fmtDate(a.acceptedAt)}</td>
                      <td style={{ padding: '12px 16px', fontSize: '12px', color: 'var(--text-tertiary)' }}>{fmtDate(a.submittedAt)}</td>
                      <td style={{ padding: '12px 16px' }}>
                        <span style={{ padding: '2px 8px', borderRadius: '99px', fontSize: '10px', fontWeight: '700', background: sc.bg, color: sc.color }}>
                          {(a.status || 'active').toUpperCase()}
                        </span>
                      </td>
                      <td style={{ padding: '12px 16px', fontSize: '13px', fontWeight: '600', color: 'var(--success)' }}>
                        {a.payout ? `₹${a.payout}` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};

// ─── Confirm Dialog ───────────────────────────────────────────────────────────

const ConfirmDialog = ({ title, message, confirmLabel = 'Confirm', onConfirm, onCancel, danger }) =>
  createPortal(
    <div
      onClick={(e) => { if (e.target === e.currentTarget) onCancel(); }}
      style={{
        position: 'fixed', inset: 0, zIndex: 10002,
        background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(6px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px'
      }}
    >
      <div style={{ width: '100%', maxWidth: '400px', background: 'var(--bg-elevated)', borderRadius: '16px', padding: '28px', border: '1px solid var(--border-color)', boxShadow: '0 24px 60px rgba(16,24,40,0.22)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '14px' }}>
          <div style={{ width: 38, height: 38, borderRadius: '12px', background: danger ? 'var(--danger-bg)' : 'var(--accent-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <AlertCircle size={18} color={danger ? 'var(--danger)' : 'var(--accent-primary)'} />
          </div>
          <h3 style={{ margin: 0, fontSize: '16px', fontWeight: '700', color: 'var(--text-primary)' }}>{title}</h3>
        </div>
        <p style={{ margin: '0 0 22px', fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.6 }}>{message}</p>
        <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
          <button className="btn btn-secondary" onClick={onCancel}>Cancel</button>
          <button
            className="btn"
            onClick={onConfirm}
            style={{ background: danger ? 'var(--danger)' : 'var(--accent-primary)', color: '#fff' }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );

// ─── Main Component ───────────────────────────────────────────────────────────

const WorkerManagement = () => {
  const [searchParams] = useSearchParams();
  const linkedWorkerId = searchParams.get('worker');
  const openedWorkerId = useRef(null);
  const [workers, setWorkers]         = useState([]);
  const [loading, setLoading]         = useState(true);
  const [loadError, setLoadError]     = useState('');
  const [searchTerm, setSearchTerm]   = useState('');

  // Modal state
  const [viewWorker, setViewWorker]       = useState(null);
  const [editWorker, setEditWorker]       = useState(null);
  const [historyWorker, setHistoryWorker] = useState(null);
  const [deleteTarget, setDeleteTarget]   = useState(null);
  const [kycTarget, setKycTarget]         = useState(null);

  useEffect(() => {
    const q = query(collection(db, 'users'), where('role', '==', 'worker'), limit(100));
    const unsub = onSnapshot(
      q,
      (snapshot) => {
        const items = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
        items.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
        setWorkers(items);
        setLoading(false);
        setLoadError('');
      },
      (err) => {
        setLoadError(`Failed to load employees: ${err.message}`);
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!linkedWorkerId || loading || openedWorkerId.current === linkedWorkerId) return;
    const worker = workers.find(item => item.id === linkedWorkerId);
    if (worker) {
      openedWorkerId.current = linkedWorkerId;
      setViewWorker(worker);
    }
  }, [linkedWorkerId, loading, workers]);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteUserAccountFn({ uid: deleteTarget.id });
    } catch (err) {
      alert('Delete failed: ' + (err.message || 'Unknown error'));
    } finally {
      setDeleteTarget(null);
    }
  };

  const handleToggleKyc = async () => {
    if (!kycTarget) return;
    const newStatus = kycTarget.kycStatus === 'approved' ? 'rejected' : 'approved';
    try {
      await updateDoc(doc(db, 'users', kycTarget.id), { kycStatus: newStatus });
    } catch (err) {
      alert('KYC update failed: ' + err.message);
    } finally {
      setKycTarget(null);
    }
  };

  const filtered = workers.filter(w =>
    (w.name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    (w.fullName || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    (w.email || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    (w.phone || '').includes(searchTerm) ||
    (w.workerId || '').toLowerCase().includes(searchTerm.toLowerCase())
  );

  const kycCounts = {
    approved: workers.filter(w => w.kycStatus === 'approved').length,
    pending:  workers.filter(w => w.kycStatus === 'pending' || !w.kycStatus).length,
    rejected: workers.filter(w => w.kycStatus === 'rejected').length,
  };

  return (
    <div className="animate-fade-in">
      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes fadeInScale {
          from { opacity: 0; transform: scale(0.95) translateY(-4px); }
          to   { opacity: 1; transform: scale(1) translateY(0); }
        }
        .worker-row:hover { background: var(--fill-subtle); }
      `}</style>

      {/* Modals */}
      {viewWorker    && <WorkerDetailsModal worker={viewWorker}    onClose={() => setViewWorker(null)} />}
      {editWorker    && <EditWorkerModal    worker={editWorker}    onClose={() => setEditWorker(null)} />}
      {historyWorker && <TaskHistoryModal   worker={historyWorker} onClose={() => setHistoryWorker(null)} />}

      {deleteTarget && (
        <ConfirmDialog
          title="Delete Employee"
          message={`Permanently delete "${deleteTarget.name || deleteTarget.fullName || 'this employee'}"? This action cannot be undone and will remove all their account data.`}
          confirmLabel="Delete Employee"
          onConfirm={handleDelete}
          onCancel={() => setDeleteTarget(null)}
          danger
        />
      )}

      {kycTarget && (
        <ConfirmDialog
          title={kycTarget.kycStatus === 'approved' ? 'Revoke KYC Approval' : 'Approve KYC'}
          message={
            kycTarget.kycStatus === 'approved'
              ? `Revoke KYC approval for "${kycTarget.name || kycTarget.fullName}"? They will lose access to earning features.`
              : `Approve KYC for "${kycTarget.name || kycTarget.fullName}"? They will be able to accept tasks and earn.`
          }
          confirmLabel={kycTarget.kycStatus === 'approved' ? 'Revoke KYC' : 'Approve KYC'}
          onConfirm={handleToggleKyc}
          onCancel={() => setKycTarget(null)}
          danger={kycTarget.kycStatus === 'approved'}
        />
      )}

      {/* Header */}
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="mb-2">Employee Directory</h1>
          <p>View and manage registered employees on the platform.</p>
        </div>
        {!loading && !loadError && (
          <div className="flex gap-3">
            <span className="badge badge-success" style={{ padding: '6px 14px', fontSize: '13px' }}>
              {kycCounts.approved} KYC Approved
            </span>
            <span className="badge badge-warning" style={{ padding: '6px 14px', fontSize: '13px' }}>
              {kycCounts.pending} Pending
            </span>
            <span className="badge badge-danger" style={{ padding: '6px 14px', fontSize: '13px' }}>
              {kycCounts.rejected} Rejected
            </span>
          </div>
        )}
      </div>

      {/* Search */}
      <div className="glass-panel mb-6" style={{ padding: '16px' }}>
        <div style={{ position: 'relative' }}>
          <Search size={18} style={{ position: 'absolute', top: '50%', transform: 'translateY(-50%)', left: '16px', color: 'var(--text-tertiary)' }} />
          <input
            type="text"
            className="input-field"
            placeholder="Search by name, email, phone, or Employee ID (e.g. SHR-4450)…"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={{ width: '100%', paddingLeft: '44px', margin: 0 }}
          />
        </div>
      </div>

      {/* Table */}
      <div className="glass-panel">
        {loading ? (
          <div className="flex justify-center p-8">
            <div className="spinner-large loading-spinner" />
          </div>
        ) : loadError ? (
          <div style={{ padding: '24px', display: 'flex', alignItems: 'flex-start', gap: '12px', color: 'var(--danger)', fontSize: '14px' }}>
            <AlertCircle size={20} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>Error loading employees</strong>
              <div style={{ marginTop: '4px', fontSize: '13px', opacity: 0.8 }}>{loadError}</div>
            </div>
          </div>
        ) : (
          <div className="table-container">
            <table>
              <thead>
                <tr>
                  <th>Employee Info</th>
                  <th>Contact</th>
                  <th>KYC Status</th>
                  <th>Wallet / Earnings</th>
                  <th>Tasks Done</th>
                  <th>Joined</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan="7" className="text-center p-8">
                      {searchTerm
                        ? `No employees match "${searchTerm}".`
                        : 'No registered employees found. Employees appear here once they sign up through the mobile app.'}
                    </td>
                  </tr>
                ) : (
                  filtered.map(worker => {
                    const kyc = worker.kycStatus || 'pending';
                    const kycCfg = KYC_CONFIG[kyc] ?? KYC_CONFIG.pending;
                    const KycIcon = kycCfg.icon;
                    return (
                      <tr key={worker.id} className="worker-row">
                        {/* Worker Info */}
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <div style={{
                              width: 36, height: 36, borderRadius: '10px', flexShrink: 0,
                              background: 'var(--accent-primary)',
                              display: 'flex', alignItems: 'center', justifyContent: 'center',
                              fontSize: '14px', fontWeight: '700', color: '#fff'
                            }}>
                              {(worker.name || worker.fullName || 'U')[0].toUpperCase()}
                            </div>
                            <div>
                              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                                {worker.name || worker.fullName || 'Unnamed Employee'}
                              </div>
                              <div style={{ fontSize: '11px', color: 'var(--accent-primary)', fontWeight: 500 }}>
                                Employee ID: {worker.workerId || 'Pending'}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Contact */}
                        <td>
                          <div style={{ fontSize: '13px', color: 'var(--text-primary)' }}>{worker.email || '—'}</div>
                          <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{worker.phone || 'No phone'}</div>
                        </td>

                        {/* KYC */}
                        <td>
                          <div className="flex items-center gap-2">
                            <KycIcon size={15} color={kycCfg.color} />
                            <span className={`badge ${kycCfg.badge}`}>{kycCfg.label.toUpperCase()}</span>
                          </div>
                        </td>

                        {/* Wallet */}
                        <td>
                          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>₹{worker.walletBalance ?? 0}</div>
                          <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Total: ₹{worker.totalEarnings ?? 0}</div>
                        </td>

                        {/* Tasks Done */}
                        <td>
                          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{worker.completedTasks ?? 0}</div>
                        </td>

                        {/* Joined */}
                        <td style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>
                          {fmtDate(worker.createdAt)}
                        </td>

                        {/* Actions */}
                        <td style={{ textAlign: 'right' }}>
                          <WorkerActionMenu
                            worker={worker}
                            onView={() => setViewWorker(worker)}
                            onEdit={() => setEditWorker(worker)}
                            onHistory={() => setHistoryWorker(worker)}
                            onToggleKyc={() => setKycTarget(worker)}
                            onDelete={() => setDeleteTarget(worker)}
                          />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default WorkerManagement;
