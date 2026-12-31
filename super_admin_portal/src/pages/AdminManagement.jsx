import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  collection, query, where, onSnapshot,
  doc, updateDoc, getDocs,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '../services/firebase';
import {
  UserPlus, Shield, AlertCircle, Loader,
  MoreHorizontal, Eye, Edit2, History, Trash2,
  X, Mail, Calendar, User, Clock, CheckCircle2,
  ShieldCheck, Activity, RefreshCw, KeyRound, Eye as EyeIcon, EyeOff
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';

// ─── Cloud Function reference ─────────────────────────────────────────────────
// Admin creation is done server-side via Cloud Function (Admin SDK).
// This means: no client-side permission issues, and custom claims are
// set IMMEDIATELY on the new account (no 1-hour token refresh wait).
const createAdminUserFn = httpsCallable(functions, 'createAdminUser');

// Deletion runs server-side via Admin SDK too: it removes the Auth account
// AND the Firestore doc, so no orphaned login is left behind.
const deleteUserAccountFn = httpsCallable(functions, 'deleteUserAccount');

// Password reset runs server-side via Admin SDK: the super admin can set a new
// password for an admin who reports a login issue or forgot their password.
const resetUserPasswordFn = httpsCallable(functions, 'resetUserPassword');

const ROLE_LABELS = {
  super_admin: 'Super Admin',
  task_review_admin: 'Task Review Admin',
  kyc_admin: 'KYC & Withdrawals Admin',
  payment_admin: 'Payment Admin',
  support_admin: 'Support Admin',
  team_leader: 'Team Leader',
};

// Roles an admin can be assigned. An admin may hold several at once; the first
// (most-privileged) is stored as the primary `role` for backward-compatible
// Firestore rules + custom claims, while the full set lives in `roles`.
const ROLE_OPTIONS = [
  { value: 'task_review_admin', label: 'Task Review Admin' },
  { value: 'kyc_admin', label: 'KYC & Withdrawals Admin' },
  { value: 'support_admin', label: 'Support Admin' },
  { value: 'team_leader', label: 'Team Leader' },
  { value: 'super_admin', label: 'Super Admin' },
];

// The primary role drives custom claims + security rules. Super admin covers
// everything, so it wins; otherwise fall back to the first selected role.
const pickPrimaryRole = (roles) =>
  roles.includes('super_admin') ? 'super_admin' : (roles[0] || 'task_review_admin');

// Normalise an admin doc into its list of roles (handles legacy single-role docs).
const rolesOf = (admin) =>
  Array.isArray(admin.roles) && admin.roles.length ? admin.roles : [admin.role].filter(Boolean);

// Reusable checkbox group for assigning one or more roles.
const RoleMultiSelect = ({ selected, onChange }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
    {ROLE_OPTIONS.map(opt => {
      const checked = selected.includes(opt.value);
      return (
        <label
          key={opt.value}
          style={{
            display: 'flex', alignItems: 'center', gap: '10px',
            padding: '10px 12px', borderRadius: '10px', cursor: 'pointer',
            border: `1px solid ${checked ? 'var(--accent-primary)' : 'var(--border-color)'}`,
            background: checked ? 'var(--accent-soft)' : 'var(--fill-subtle)',
            fontSize: '13px', fontWeight: 500, color: 'var(--text-primary)',
          }}
        >
          <input
            type="checkbox"
            checked={checked}
            onChange={() => {
              const next = checked
                ? selected.filter(r => r !== opt.value)
                : [...selected, opt.value];
              onChange(next);
            }}
            style={{ accentColor: 'var(--accent-primary)', width: 16, height: 16 }}
          />
          {opt.label}
        </label>
      );
    })}
  </div>
);

// Renders one or more role pills (used in the table + details modal).
const RolePills = ({ roles }) => (
  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
    {roles.map(r => (
      <span key={r} style={{
        display: 'inline-flex', alignItems: 'center', gap: '5px',
        padding: '3px 9px', borderRadius: '20px', fontSize: '12px', fontWeight: 500,
        background: 'var(--accent-soft)', color: 'var(--accent-primary)',
      }}>
        <Shield size={12} />
        {ROLE_LABELS[r] || r}
      </span>
    ))}
  </div>
);

function fmtDate(ts) {
  if (!ts) return 'N/A';
  const d = ts.toDate ? ts.toDate() : new Date(ts.seconds * 1000);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

// ─── Three-dot Action Menu (portal) ──────────────────────────────────────────
const AdminActionMenu = ({ isSelf, onView, onEdit, onHistory, onResetPassword, onDelete }) => {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0 });
  const btnRef = useRef();
  const menuRef = useRef();

  useEffect(() => {
    const close = (e) => {
      if (
        menuRef.current && !menuRef.current.contains(e.target) &&
        btnRef.current && !btnRef.current.contains(e.target)
      ) setOpen(false);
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
      const menuH = 180;
      const top = window.innerHeight - r.bottom < menuH ? r.top - menuH - 4 : r.bottom + 4;
      setMenuPos({ top, left: r.right - 200 });
    }
    setOpen(v => !v);
  };

  const items = [
    { icon: Eye,     label: 'Admin Details',       action: onView,    color: 'var(--text-secondary)' },
    { icon: Edit2,   label: 'Edit Admin Details',   action: onEdit,    color: 'var(--text-secondary)' },
    { icon: History, label: 'Admin Work History',   action: onHistory, color: '#0891b2' },
    { icon: KeyRound,label: 'Reset Password',       action: onResetPassword, color: '#d97706' },
    { divider: true },
    ...(!isSelf ? [{ icon: Trash2, label: 'Delete Admin', action: onDelete, color: '#ef4444', danger: true }] : []),
  ];

  return (
    <>
      <button
        ref={btnRef}
        onClick={toggle}
        className="btn-icon"
        style={{
          width: 32, height: 32,
          border: '1px solid var(--border-primary)',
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
          boxShadow: '0 12px 32px rgba(16,24,40,0.16)',
          border: '1px solid var(--border-color)',
          minWidth: '210px', padding: '6px',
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
                  width: '100%', padding: '9px 12px',
                  border: 'none', background: 'transparent',
                  cursor: 'pointer', borderRadius: '8px',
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

// ─── Admin Details Modal ──────────────────────────────────────────────────────
const AdminDetailsModal = ({ admin, onClose }) => {
  const roles = rolesOf(admin);
  const fields = [
    { icon: User,       label: 'Full Name',   value: admin.fullName || admin.name || 'Unnamed Admin' },
    { icon: Shield,     label: 'Admin ID',    value: admin.adminId || (roles.includes('super_admin') ? 'Super Admin (N/A)' : 'Pending') },
    { icon: Mail,       label: 'Email',       value: admin.email || '—' },
    { icon: ShieldCheck,label: 'Roles',       value: roles.map(r => ROLE_LABELS[r] || r).join(', ') },
    { icon: CheckCircle2,label: 'Status',     value: admin.isActive !== false ? 'Active' : 'Inactive' },
    { icon: Calendar,   label: 'Created',     value: fmtDate(admin.createdAt) },
  ];

  return createPortal(
    <div
      onClick={e => e.target === e.currentTarget && onClose()}
      style={{
        position: 'fixed', inset: 0, zIndex: 9999,
        background: 'rgba(10,15,30,0.85)', backdropFilter: 'blur(6px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px'
      }}
    >
      <div className="glass-panel" style={{ width: '100%', maxWidth: '480px', padding: '36px' }}>
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '28px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <div style={{
              width: '52px', height: '52px', borderRadius: '14px',
              background: 'var(--accent-primary)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: '22px', fontWeight: '700', color: '#fff', flexShrink: 0
            }}>
              {(admin.fullName || admin.name || 'A')[0].toUpperCase()}
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '20px' }}>{admin.fullName || admin.name || 'Unnamed Admin'}</h2>
              <div style={{ marginTop: '6px' }}>
                <RolePills roles={roles} />
              </div>
            </div>
          </div>
          <button onClick={onClose} className="btn-icon" style={{ flexShrink: 0 }}>
            <X size={18} />
          </button>
        </div>

        {/* Fields */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {fields.map(f => (
            <div key={f.label} style={{
              display: 'flex', alignItems: 'center', gap: '14px',
              padding: '14px 16px', borderRadius: '10px',
              background: 'var(--fill-subtle)', border: '1px solid var(--border-color)'
            }}>
              <f.icon size={16} color="var(--accent-primary)" style={{ flexShrink: 0 }} />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '11px', color: 'var(--text-tertiary)', marginBottom: '2px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{f.label}</div>
                <div style={{ fontSize: '14px', color: 'var(--text-primary)', fontWeight: '500' }}>{f.value}</div>
              </div>
            </div>
          ))}
        </div>

        <button onClick={onClose} className="btn btn-secondary" style={{ width: '100%', marginTop: '24px', justifyContent: 'center' }}>
          Close
        </button>
      </div>
    </div>,
    document.body
  );
};

// ─── Edit Admin Modal ─────────────────────────────────────────────────────────
const EditAdminModal = ({ admin, onClose, onSave }) => {
  const [form, setForm] = useState({
    fullName: admin.fullName || admin.name || '',
    roles: rolesOf(admin).length ? rolesOf(admin) : ['task_review_admin'],
    isActive: admin.isActive !== false,
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSave = async (e) => {
    e.preventDefault();
    if (form.roles.length === 0) { setError('Select at least one role.'); return; }
    setSaving(true);
    setError('');
    try {
      await updateDoc(doc(db, 'users', admin.id), {
        fullName: form.fullName,
        name: form.fullName,
        roles: form.roles,
        role: pickPrimaryRole(form.roles),
        isActive: form.isActive,
      });
      onSave();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div
      onClick={e => e.target === e.currentTarget && onClose()}
      style={{
        position: 'fixed', inset: 0, zIndex: 9999,
        background: 'rgba(10,15,30,0.85)', backdropFilter: 'blur(6px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px'
      }}
    >
      <div className="glass-panel" style={{ width: '100%', maxWidth: '480px', padding: '36px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '28px' }}>
          <h2 style={{ margin: 0 }}>Edit Admin Details</h2>
          <button onClick={onClose} className="btn-icon"><X size={18} /></button>
        </div>

        {error && (
          <div style={{
            marginBottom: '16px', padding: '12px 16px',
            background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)',
            borderRadius: '8px', color: '#EF4444', fontSize: '13px',
            display: 'flex', gap: '8px', alignItems: 'center'
          }}>
            <AlertCircle size={15} />
            {error}
          </div>
        )}

        <form onSubmit={handleSave}>
          <div className="input-group">
            <label className="input-label">Full Name</label>
            <input
              type="text" required className="input-field"
              value={form.fullName}
              onChange={e => setForm({ ...form, fullName: e.target.value })}
            />
          </div>
          <div className="input-group">
            <label className="input-label">Admin Roles</label>
            <RoleMultiSelect
              selected={form.roles}
              onChange={roles => setForm({ ...form, roles })}
            />
          </div>
          <div className="input-group" style={{ marginBottom: '28px' }}>
            <label className="input-label">Status</label>
            <select
              className="input-field"
              value={form.isActive ? 'active' : 'inactive'}
              onChange={e => setForm({ ...form, isActive: e.target.value === 'active' })}
              style={{ cursor: 'pointer' }}
            >
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>
          <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
            <button type="button" onClick={onClose} className="btn btn-secondary" disabled={saving}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              {saving ? <><Loader size={15} style={{ animation: 'spin 1s linear infinite' }} />Saving…</> : 'Save Changes'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};

// ─── Work History Modal ───────────────────────────────────────────────────────
const WorkHistoryModal = ({ admin, onClose }) => {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        // Fetch task_submissions that this admin reviewed/approved
        const snap = await getDocs(
          query(
            collection(db, 'task_submissions'),
            where('reviewedBy', '==', admin.id)
          )
        );
        const items = snap.docs.map(d => ({ id: d.id, ...d.data() }))
          .sort((a, b) => (b.reviewedAt?.toMillis?.() || 0) - (a.reviewedAt?.toMillis?.() || 0))
          .slice(0, 50);
        setHistory(items);
      } catch {
        setHistory([]);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [admin.id]);

  const STATUS_COLOR = { approved: '#10b981', rejected: '#ef4444', pending: '#f59e0b' };

  return createPortal(
    <div
      onClick={e => e.target === e.currentTarget && onClose()}
      style={{
        position: 'fixed', inset: 0, zIndex: 9999,
        background: 'rgba(10,15,30,0.85)', backdropFilter: 'blur(6px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px'
      }}
    >
      <div className="glass-panel" style={{ width: '100%', maxWidth: '600px', padding: '36px', maxHeight: '80vh', display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', flexShrink: 0 }}>
          <div>
            <h2 style={{ margin: 0 }}>Work History</h2>
            <p style={{ margin: '4px 0 0', color: 'var(--text-secondary)', fontSize: '13px' }}>
              {admin.fullName || admin.name} · Tasks reviewed
            </p>
          </div>
          <button onClick={onClose} className="btn-icon"><X size={18} /></button>
        </div>

        <div style={{ overflowY: 'auto', flex: 1 }}>
          {loading ? (
            <div style={{ display: 'flex', justifyContent: 'center', padding: '48px' }}>
              <Loader size={28} style={{ animation: 'spin 1s linear infinite' }} color="var(--accent-primary)" />
            </div>
          ) : history.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '48px', opacity: 0.5 }}>
              <Activity size={36} style={{ marginBottom: '12px' }} />
              <p>No review history found for this admin.</p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {history.map(item => (
                <div key={item.id} style={{
                  padding: '14px 16px', borderRadius: '10px',
                  background: 'var(--fill-subtle)',
                  border: '1px solid var(--border-color)',
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center'
                }}>
                  <div>
                    <div style={{ fontWeight: '600', fontSize: '14px', color: 'var(--text-primary)', marginBottom: '4px' }}>
                      {item.campaignTitle || item.taskTitle || 'Task Review'}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>
                      Employee: {item.workerName || item.workerId || '—'} · {fmtDate(item.reviewedAt || item.submittedAt)}
                    </div>
                  </div>
                  <span style={{
                    padding: '3px 10px', borderRadius: '20px',
                    fontSize: '11px', fontWeight: '700', textTransform: 'uppercase',
                    color: STATUS_COLOR[item.status] || '#94a3b8',
                    background: `${STATUS_COLOR[item.status] || '#94a3b8'}20`
                  }}>
                    {item.status || 'pending'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <button onClick={onClose} className="btn btn-secondary" style={{ width: '100%', marginTop: '20px', justifyContent: 'center', flexShrink: 0 }}>
          Close
        </button>
      </div>
    </div>,
    document.body
  );
};

// ─── Delete Confirmation ──────────────────────────────────────────────────────
const DeleteConfirmModal = ({ admin, onClose, onConfirm }) => {
  const [deleting, setDeleting] = useState(false);

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deleteUserAccountFn({ uid: admin.id });
      onConfirm();
      onClose();
    } catch (err) {
      alert(`Delete failed: ${err.message}`);
    } finally {
      setDeleting(false);
    }
  };

  return createPortal(
    <div
      onClick={e => e.target === e.currentTarget && onClose()}
      style={{
        position: 'fixed', inset: 0, zIndex: 9999,
        background: 'rgba(10,15,30,0.85)', backdropFilter: 'blur(6px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px'
      }}
    >
      <div className="glass-panel" style={{ width: '100%', maxWidth: '420px', padding: '36px', textAlign: 'center' }}>
        <div style={{
          width: '60px', height: '60px', borderRadius: '50%',
          background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.25)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          margin: '0 auto 20px'
        }}>
          <Trash2 size={24} color="#ef4444" />
        </div>
        <h2 style={{ margin: '0 0 8px', fontSize: '20px' }}>Delete Admin?</h2>
        <p style={{ color: 'var(--text-secondary)', marginBottom: '28px', fontSize: '14px' }}>
          This will permanently remove <strong style={{ color: 'var(--text-primary)' }}>{admin.fullName || admin.name}</strong> from the platform. This action cannot be undone.
        </p>
        <div style={{ display: 'flex', gap: '12px' }}>
          <button onClick={onClose} className="btn btn-secondary" disabled={deleting} style={{ flex: 1, justifyContent: 'center' }}>
            Cancel
          </button>
          <button
            onClick={handleDelete}
            disabled={deleting}
            style={{
              flex: 1, padding: '10px', borderRadius: '10px', border: 'none',
              background: '#ef4444', color: '#fff', fontWeight: '600',
              cursor: deleting ? 'wait' : 'pointer', display: 'flex',
              alignItems: 'center', justifyContent: 'center', gap: '8px',
              opacity: deleting ? 0.7 : 1
            }}
          >
            {deleting ? <><Loader size={15} style={{ animation: 'spin 1s linear infinite' }} />Deleting…</> : 'Yes, Delete'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

// ─── Reset Password Modal ─────────────────────────────────────────────────────
const ResetPasswordModal = ({ admin, onClose, onDone }) => {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const generate = () => {
    // Simple readable temp password: Adjxxxx#9 style.
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    let p = '';
    for (let i = 0; i < 10; i++) p += chars[Math.floor(Math.random() * chars.length)];
    p += '#' + Math.floor(Math.random() * 10);
    setPassword(p);
    setConfirm(p);
    setShow(true);
  };

  const handleReset = async () => {
    if (password.length < 6) { setError('Password must be at least 6 characters.'); return; }
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    setError('');
    setSaving(true);
    try {
      await resetUserPasswordFn({ uid: admin.id, newPassword: password });
      onDone();
      onClose();
    } catch (err) {
      setError(err?.message || 'Failed to reset password.');
    } finally {
      setSaving(false);
    }
  };

  const inputWrap = { position: 'relative', marginBottom: '14px' };
  const inputStyle = { width: '100%', paddingRight: '44px' };

  return createPortal(
    <div
      onClick={e => e.target === e.currentTarget && !saving && onClose()}
      style={{
        position: 'fixed', inset: 0, zIndex: 9999,
        background: 'rgba(10,15,30,0.85)', backdropFilter: 'blur(6px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px'
      }}
    >
      <div className="glass-panel" style={{ width: '100%', maxWidth: '440px', padding: '36px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <KeyRound size={20} color="#d97706" />
            <h2 style={{ margin: 0, fontSize: '20px' }}>Reset Password</h2>
          </div>
          <button onClick={onClose} className="btn-icon" disabled={saving}><X size={18} /></button>
        </div>
        <p style={{ color: 'var(--text-secondary)', marginBottom: '22px', fontSize: '14px' }}>
          Set a new password for <strong style={{ color: 'var(--text-primary)' }}>{admin.fullName || admin.name || admin.email}</strong>. Share it securely — they can change it after signing in.
        </p>

        {error && (
          <div style={{
            marginBottom: '16px', padding: '12px 16px',
            background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)',
            borderRadius: '8px', color: '#EF4444', fontSize: '13px',
            display: 'flex', gap: '8px', alignItems: 'flex-start'
          }}>
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>{error}</span>
          </div>
        )}

        <label className="input-label">New Password</label>
        <div style={inputWrap}>
          <input
            type={show ? 'text' : 'password'}
            className="input-field"
            style={inputStyle}
            value={password}
            onChange={e => setPassword(e.target.value)}
            placeholder="At least 6 characters"
            autoComplete="new-password"
          />
          <button
            type="button"
            onClick={() => setShow(s => !s)}
            className="btn-icon"
            style={{ position: 'absolute', right: '6px', top: '50%', transform: 'translateY(-50%)' }}
            title={show ? 'Hide' : 'Show'}
          >
            {show ? <EyeOff size={16} /> : <EyeIcon size={16} />}
          </button>
        </div>

        <label className="input-label">Confirm Password</label>
        <div style={inputWrap}>
          <input
            type={show ? 'text' : 'password'}
            className="input-field"
            style={inputStyle}
            value={confirm}
            onChange={e => setConfirm(e.target.value)}
            placeholder="Re-enter the password"
            autoComplete="new-password"
          />
        </div>

        <button
          type="button"
          onClick={generate}
          className="btn btn-secondary"
          style={{ marginBottom: '22px', fontSize: '13px' }}
        >
          <RefreshCw size={14} /> Generate strong password
        </button>

        <div style={{ display: 'flex', gap: '12px' }}>
          <button onClick={onClose} className="btn btn-secondary" disabled={saving} style={{ flex: 1, justifyContent: 'center' }}>
            Cancel
          </button>
          <button
            onClick={handleReset}
            disabled={saving}
            style={{
              flex: 1, padding: '10px', borderRadius: '10px', border: 'none',
              background: '#d97706', color: '#fff', fontWeight: '600',
              cursor: saving ? 'wait' : 'pointer', display: 'flex',
              alignItems: 'center', justifyContent: 'center', gap: '8px',
              opacity: saving ? 0.7 : 1
            }}
          >
            {saving ? <><Loader size={15} style={{ animation: 'spin 1s linear infinite' }} />Resetting…</> : 'Reset Password'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

// ─── Main Component ───────────────────────────────────────────────────────────
const AdminManagement = () => {
  const [admins, setAdmins] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [selected, setSelected] = useState(null);
  const [activeModal, setActiveModal] = useState(null); // 'details' | 'edit' | 'history' | 'delete'
  const [formData, setFormData] = useState({ email: '', password: '', fullName: '', roles: ['task_review_admin'] });
  const [showNewPw, setShowNewPw] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const { currentUser } = useAuth();

  useEffect(() => {
    const adminsQuery = query(
      collection(db, 'users'),
      where('role', 'in', ['super_admin', 'task_review_admin', 'kyc_admin', 'payment_admin', 'support_admin', 'team_leader'])
    );
    const unsub = onSnapshot(
      adminsQuery,
      (snapshot) => {
        setAdmins(snapshot.docs.map(d => ({ id: d.id, ...d.data() })));
        setLoading(false);
        setLoadError('');
      },
      (err) => {
        setLoadError(`Failed to load admins: ${err.message}`);
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  const openModal = (admin, modal) => {
    setSelected(admin);
    setActiveModal(modal);
  };
  const closeModal = () => {
    setActiveModal(null);
    setSelected(null);
  };

  const handleCreateAdmin = async (e) => {
    e.preventDefault();
    if (formData.password.length < 6) { setError('Password must be at least 6 characters.'); return; }
    if (formData.roles.length === 0) { setError('Select at least one role.'); return; }
    setError('');
    setSubmitting(true);
    try {
      // Call the Cloud Function — runs with Admin SDK server-side.
      // This bypasses Firestore rules and sets custom claims immediately.
      await createAdminUserFn({
        email: formData.email,
        password: formData.password,
        fullName: formData.fullName,
        roles: formData.roles,
      });
      setSuccessMsg(`Admin "${formData.fullName}" created successfully! They can sign in immediately.`);
      setShowAddModal(false);
      setFormData({ email: '', password: '', fullName: '', roles: ['task_review_admin'] });
      setTimeout(() => setSuccessMsg(''), 5000);
    } catch (err) {
      // Cloud Function HttpsError surfaces as err.message
      const msg = err.message || '';
      if (msg.includes('already-exists') || msg.includes('already exists')) {
        setError('This email is already registered.');
      } else if (msg.includes('permission-denied')) {
        setError('Access denied. Only Super Admins can create administrator accounts.');
      } else {
        setError(msg || 'An unexpected error occurred. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="animate-fade-in">
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '24px' }}>
        <div>
          <h1 style={{ marginBottom: '6px' }}>Admin Management</h1>
          <p>Control access, roles, and privileges for platform administrators.</p>
        </div>
        <button onClick={() => { setError(''); setFormData({ email: '', password: '', fullName: '', roles: ['task_review_admin'] }); setShowAddModal(true); }} className="btn btn-primary">
          <UserPlus size={18} />
          Add Administrator
        </button>
      </div>

      {successMsg && (
        <div style={{
          marginBottom: '16px', padding: '12px 16px',
          background: 'rgba(16,185,129,0.1)', border: '1px solid rgba(16,185,129,0.3)',
          borderRadius: '8px', color: '#10B981', fontSize: '14px'
        }}>
          {successMsg}
        </div>
      )}

      <div className="glass-panel">
        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '48px' }}>
            <Loader size={28} style={{ animation: 'spin 1s linear infinite' }} color="var(--accent-primary)" />
          </div>
        ) : loadError ? (
          <div style={{ padding: '24px', display: 'flex', alignItems: 'center', gap: '12px', color: 'var(--danger)', fontSize: '14px' }}>
            <AlertCircle size={20} />
            <div>
              <strong>Error loading admins</strong>
              <div style={{ marginTop: '4px', fontSize: '13px', opacity: 0.8 }}>{loadError}</div>
            </div>
          </div>
        ) : (
          <div className="table-container">
            <table>
              <thead>
                <tr>
                  <th>Admin Name / Email</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {admins.length === 0 ? (
                  <tr>
                    <td colSpan="4" style={{ textAlign: 'center', padding: '48px', color: 'var(--text-tertiary)' }}>
                      No administrators found. Click "Add Administrator" to create one.
                    </td>
                  </tr>
                ) : (
                  admins.map(admin => (
                    <tr key={admin.id}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <div style={{
                            width: '36px', height: '36px', borderRadius: '10px', flexShrink: 0,
                            background: 'var(--accent-primary)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            fontSize: '14px', fontWeight: '700', color: '#fff'
                          }}>
                            {(admin.fullName || admin.name || 'A')[0].toUpperCase()}
                          </div>
                          <div>
                            <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                              {admin.fullName || admin.name || 'Unnamed Admin'}
                              {admin.id === currentUser?.uid && (
                                <span style={{ marginLeft: '8px', fontSize: '10px', background: 'var(--accent-soft)', color: 'var(--accent-primary)', padding: '1px 7px', borderRadius: '20px', fontWeight: '600' }}>You</span>
                              )}
                            </div>
                            <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{admin.email}</div>
                            {admin.adminId && (
                              <div style={{ fontSize: '11px', color: 'var(--accent-primary)', fontFamily: 'monospace', marginTop: '2px' }}>{admin.adminId}</div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td>
                        <RolePills roles={rolesOf(admin)} />
                      </td>
                      <td>
                        <span className={`badge ${admin.isActive !== false ? 'badge-success' : 'badge-danger'}`}>
                          {admin.isActive !== false ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td>
                        <AdminActionMenu
                          admin={admin}
                          isSelf={admin.id === currentUser?.uid}
                          onView={() => openModal(admin, 'details')}
                          onEdit={() => openModal(admin, 'edit')}
                          onHistory={() => openModal(admin, 'history')}
                          onResetPassword={() => openModal(admin, 'reset')}
                          onDelete={() => openModal(admin, 'delete')}
                        />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modals */}
      {activeModal === 'details' && selected && <AdminDetailsModal admin={selected} onClose={closeModal} />}
      {activeModal === 'edit' && selected && <EditAdminModal admin={selected} onClose={closeModal} onSave={() => setSuccessMsg('Admin updated successfully!')} />}
      {activeModal === 'history' && selected && <WorkHistoryModal admin={selected} onClose={closeModal} />}
      {activeModal === 'reset' && selected && <ResetPasswordModal admin={selected} onClose={closeModal} onDone={() => setSuccessMsg('Password reset successfully.')} />}
      {activeModal === 'delete' && selected && <DeleteConfirmModal admin={selected} onClose={closeModal} onConfirm={() => setSuccessMsg(`Admin deleted.`)} />}

      {/* Add Admin Modal */}
      {showAddModal && createPortal(
        <div
          onClick={e => { if (e.target === e.currentTarget) setShowAddModal(false); }}
          style={{
            position: 'fixed', inset: 0, zIndex: 9999,
            background: 'rgba(10,15,30,0.85)', backdropFilter: 'blur(6px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px'
          }}
        >
          <div className="glass-panel" style={{ width: '100%', maxWidth: '520px', padding: '40px', maxHeight: 'calc(100vh - 48px)', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <h2 style={{ margin: 0 }}>Add New Administrator</h2>
              <button onClick={() => setShowAddModal(false)} className="btn-icon"><X size={18} /></button>
            </div>
            <p style={{ marginBottom: '28px', color: 'var(--text-secondary)' }}>
              Create a new admin account. They can sign in immediately with these credentials.
            </p>

            {error && (
              <div style={{
                marginBottom: '16px', padding: '12px 16px',
                background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)',
                borderRadius: '8px', color: '#EF4444', fontSize: '13px',
                display: 'flex', gap: '8px', alignItems: 'flex-start'
              }}>
                <AlertCircle size={16} style={{ flexShrink: 0, marginTop: '1px' }} />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleCreateAdmin}>
              <div className="input-group">
                <label className="input-label">Full Name</label>
                <input type="text" required className="input-field" placeholder="e.g. John Doe"
                  value={formData.fullName} onChange={e => setFormData({ ...formData, fullName: e.target.value })} />
              </div>
              <div className="input-group">
                <label className="input-label">Email Address</label>
                <input type="email" required className="input-field" placeholder="admin@example.com"
                  value={formData.email} onChange={e => setFormData({ ...formData, email: e.target.value })} />
              </div>
              <div className="input-group">
                <label className="input-label">Initial Password</label>
                <div style={{ position: 'relative' }}>
                  <input type={showNewPw ? 'text' : 'password'} required className="input-field" style={{ width: '100%', paddingRight: '44px' }} placeholder="Min. 6 characters"
                    value={formData.password} onChange={e => setFormData({ ...formData, password: e.target.value })} />
                  <button type="button" onClick={() => setShowNewPw(s => !s)} className="btn-icon" title={showNewPw ? 'Hide' : 'Show'} style={{ position: 'absolute', right: '6px', top: '50%', transform: 'translateY(-50%)' }}>
                    {showNewPw ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
              <div className="input-group" style={{ marginBottom: '28px' }}>
                <label className="input-label">Admin Roles</label>
                <RoleMultiSelect
                  selected={formData.roles}
                  onChange={roles => setFormData({ ...formData, roles })}
                />
              </div>
              <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end' }}>
                <button type="button" onClick={() => setShowAddModal(false)} className="btn btn-secondary" disabled={submitting}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={submitting} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {submitting ? <><Loader size={16} style={{ animation: 'spin 1s linear infinite' }} />Creating…</> : 'Create Admin'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default AdminManagement;
