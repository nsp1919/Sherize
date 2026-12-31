import React, { useState, useEffect, useRef } from 'react';
import {
  collection, query, onSnapshot, limit, doc, updateDoc,
  deleteDoc, getDocs, where, writeBatch
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '../services/firebase';
import { createPortal } from 'react-dom';
import {
  Search, MoreHorizontal, Eye, Edit2, X, Loader, CheckCircle,
  AlertCircle, Building2, Mail, User, Calendar, Wallet, TrendingUp,
  CreditCard, Megaphone, Lock, KeyRound, RefreshCw, EyeOff, Trash2
} from 'lucide-react';

// Server-side password reset (Admin SDK): the super admin can set a client's
// password directly. Same callable used for admins/workers — works for any uid.
const resetUserPasswordFn = httpsCallable(functions, 'resetUserPassword');

// ─── Helpers ─────────────────────────────────────────────────────────────────

const STATUS_CONFIG = {
  active:     { badge: 'badge-success', label: 'Active' },
  onboarding: { badge: 'badge-warning', label: 'Onboarding' },
  suspended:  { badge: 'badge-danger',  label: 'Suspended' },
};

function statusCfg(status) {
  return STATUS_CONFIG[status] ?? { badge: 'badge-warning', label: (status || 'Onboarding') };
}

function fmtDate(ts) {
  if (!ts) return 'N/A';
  const d = ts.toDate ? ts.toDate() : new Date(ts.seconds * 1000);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function displayName(c) {
  const full = `${c.firstName || ''} ${c.lastName || ''}`.trim();
  return c.companyName || full || c.email || 'Unnamed Client';
}

function money(n) {
  return `₹${Number(n || 0).toLocaleString('en-IN')}`;
}

// ─── Action Menu (portal dropdown) ────────────────────────────────────────────

const ClientActionMenu = ({ onView, onEdit, onResetPassword, onDelete }) => {
  const [open, setOpen] = useState(false);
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
      const menuH = 140;
      const top = window.innerHeight - r.bottom < menuH ? r.top - menuH - 4 : r.bottom + 4;
      setMenuPos({ top, left: r.right - 200 });
    }
    setOpen(v => !v);
  };

  const items = [
    { icon: Eye,      label: 'View Details',   action: onView,          color: '#3b82f6' },
    { icon: Edit2,    label: 'Edit Client',    action: onEdit,          color: '#7c3aed' },
    { icon: KeyRound, label: 'Reset Password', action: onResetPassword, color: '#d97706' },
    { icon: Trash2,   label: 'Delete Client',  action: onDelete,        color: '#ef4444' },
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
          {items.map(item => (
            <button
              key={item.label}
              onClick={() => { setOpen(false); item.action(); }}
              style={{
                display: 'flex', alignItems: 'center', gap: '10px',
                width: '100%', padding: '9px 12px', border: 'none',
                background: 'transparent', cursor: 'pointer', borderRadius: '8px',
                fontSize: '13px', fontWeight: '500', color: 'var(--text-primary)', textAlign: 'left'
              }}
              onMouseEnter={e => e.currentTarget.style.background = 'var(--fill-subtle)'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
            >
              <item.icon size={15} color={item.color} />
              {item.label}
            </button>
          ))}
        </div>,
        document.body
      )}
    </>
  );
};

// ─── Client Details Modal ─────────────────────────────────────────────────────

const ClientDetailsModal = ({ client, wallet, campaignCount, onClose }) => {
  const st = statusCfg(client.status);
  const available = Number(wallet?.balance || 0) - Number(wallet?.reservedBalance || 0);

  const fields = [
    { icon: Building2,  label: 'Company',        value: client.companyName || '—' },
    { icon: User,       label: 'Contact Name',   value: `${client.firstName || ''} ${client.lastName || ''}`.trim() || '—' },
    { icon: Mail,       label: 'Email',          value: client.email || '—' },
    { icon: CreditCard, label: 'Client ID',      value: client.clientId || client.id },
    { icon: Calendar,   label: 'Joined',         value: fmtDate(client.createdAt) },
    { icon: Megaphone,  label: 'Campaigns',      value: campaignCount ?? 0 },
    { icon: Wallet,     label: 'Available',      value: money(available) },
    { icon: Lock,       label: 'Reserved',       value: money(wallet?.reservedBalance) },
    { icon: TrendingUp, label: 'Total Deposited',value: money(wallet?.totalDeposited) },
    { icon: TrendingUp, label: 'Total Spent',    value: money(wallet?.totalSpent) },
  ];

  return createPortal(
    <div
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{
        position: 'fixed', inset: 0, zIndex: 10000,
        background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(6px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px'
      }}
    >
      <div style={{
        width: '100%', maxWidth: '580px', background: 'var(--bg-elevated)',
        borderRadius: '20px', border: '1px solid var(--border-color)',
        boxShadow: '0 24px 60px rgba(16,24,40,0.22)', overflow: 'hidden'
      }}>
        <div style={{
          padding: '24px 28px', background: 'var(--fill-subtle)',
          borderBottom: '1px solid var(--border-color)',
          display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <div style={{
              width: 52, height: 52, borderRadius: '16px',
              background: 'var(--accent-primary)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: '20px', fontWeight: '700', color: '#fff'
            }}>
              {displayName(client)[0].toUpperCase()}
            </div>
            <div>
              <h2 style={{ margin: '0 0 4px', fontSize: '20px', fontWeight: '700', color: 'var(--text-primary)' }}>
                {displayName(client)}
              </h2>
              <span className={`badge ${st.badge}`} style={{ fontSize: '11px' }}>{String(st.label).toUpperCase()}</span>
            </div>
          </div>
          <button onClick={onClose} style={{
            width: 32, height: 32, border: '1px solid rgba(255,255,255,0.1)',
            background: 'transparent', borderRadius: '8px', cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center'
          }}>
            <X size={16} color="var(--text-secondary)" />
          </button>
        </div>

        <div style={{ padding: '24px 28px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            {fields.map(f => (
              <div key={f.label} style={{
                background: 'var(--fill-subtle)', borderRadius: '10px',
                padding: '12px 14px', border: '1px solid var(--border-color)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                  <f.icon size={12} color="var(--text-tertiary)" />
                  <span style={{ fontSize: '10px', fontWeight: '600', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>{f.label}</span>
                </div>
                <div style={{ fontSize: '14px', fontWeight: '600', color: 'var(--text-primary)' }}>{String(f.value)}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

// ─── Edit Client Modal ────────────────────────────────────────────────────────

const EditClientModal = ({ client, onClose, onSaved }) => {
  const [form, setForm] = useState({
    companyName: client.companyName || '',
    firstName: client.firstName || '',
    lastName: client.lastName || '',
    status: client.status || 'onboarding',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await updateDoc(doc(db, 'clients', client.id), {
        companyName: form.companyName.trim(),
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        status: form.status,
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
            <h2 style={{ margin: 0, fontSize: '17px', fontWeight: '700', color: 'var(--text-primary)' }}>Edit Client</h2>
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
            { label: 'Company Name', key: 'companyName', placeholder: 'Company name' },
            { label: 'First Name',   key: 'firstName',   placeholder: 'First name' },
            { label: 'Last Name',    key: 'lastName',    placeholder: 'Last name' },
          ].map(f => (
            <div key={f.key} style={{ marginBottom: '14px' }}>
              <label style={{ display: 'block', fontSize: '11px', fontWeight: '600', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.4px', marginBottom: '6px' }}>{f.label}</label>
              <input
                type="text"
                className="input-field"
                style={{ margin: 0 }}
                placeholder={f.placeholder}
                value={form[f.key]}
                onChange={e => setForm({ ...form, [f.key]: e.target.value })}
              />
            </div>
          ))}

          <div style={{ marginBottom: '22px' }}>
            <label style={{ display: 'block', fontSize: '11px', fontWeight: '600', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.4px', marginBottom: '6px' }}>Status</label>
            <select
              className="input-field"
              style={{ margin: 0, cursor: 'pointer' }}
              value={form.status}
              onChange={e => setForm({ ...form, status: e.target.value })}
            >
              <option value="onboarding">Onboarding</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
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

// ─── Reset Password Modal ─────────────────────────────────────────────────────

const ResetPasswordModal = ({ client, onClose, onDone }) => {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const generate = () => {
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
      await resetUserPasswordFn({ uid: client.id, newPassword: password });
      onDone?.();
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
        position: 'fixed', inset: 0, zIndex: 10001,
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
          Set a new password for <strong style={{ color: 'var(--text-primary)' }}>{displayName(client)}</strong>. Share it securely — they can change it after signing in.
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
            {show ? <EyeOff size={16} /> : <Eye size={16} />}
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

const ClientManagement = () => {
  const [clients, setClients] = useState([]);
  const [walletsById, setWalletsById] = useState({});
  const [campaignsByClient, setCampaignsByClient] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  const [viewClient, setViewClient] = useState(null);
  const [editClient, setEditClient] = useState(null);
  const [resetClient, setResetClient] = useState(null);
  const [deleteClient, setDeleteClient] = useState(null);
  const [deletingClient, setDeletingClient] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    const q = query(collection(db, 'clients'), limit(200));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        items.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
        setClients(items);
        setLoading(false);
        setLoadError('');
      },
      (err) => {
        setLoadError(`Failed to load clients: ${err.message}`);
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  // Wallets, keyed by client id (doc id === clientId).
  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, 'client_wallets'), limit(500)),
      (snap) => {
        const map = {};
        snap.docs.forEach(d => { map[d.id] = d.data(); });
        setWalletsById(map);
      },
      () => { /* wallets are best-effort; ignore errors */ }
    );
    return () => unsub();
  }, []);

  // Campaign counts per client.
  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, 'campaigns'), limit(1000)),
      (snap) => {
        const counts = {};
        snap.docs.forEach(d => {
          const cid = d.data().clientId;
          if (cid) counts[cid] = (counts[cid] || 0) + 1;
        });
        setCampaignsByClient(counts);
      },
      () => { /* best-effort */ }
    );
    return () => unsub();
  }, []);

  const filtered = clients.filter(c => {
    const t = searchTerm.toLowerCase();
    return (
      (c.companyName || '').toLowerCase().includes(t) ||
      (c.email || '').toLowerCase().includes(t) ||
      `${c.firstName || ''} ${c.lastName || ''}`.toLowerCase().includes(t) ||
      (c.clientId || c.id || '').toLowerCase().includes(t)
    );
  });

  const statusCounts = {
    active:     clients.filter(c => c.status === 'active').length,
    onboarding: clients.filter(c => !c.status || c.status === 'onboarding').length,
    suspended:  clients.filter(c => c.status === 'suspended').length,
  };

  return (
    <div className="animate-fade-in">
      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes fadeInScale {
          from { opacity: 0; transform: scale(0.95) translateY(-4px); }
          to   { opacity: 1; transform: scale(1) translateY(0); }
        }
        .client-row:hover { background: var(--fill-subtle); }
      `}</style>

      {viewClient && (
        <ClientDetailsModal
          client={viewClient}
          wallet={walletsById[viewClient.id]}
          campaignCount={campaignsByClient[viewClient.id] || 0}
          onClose={() => setViewClient(null)}
        />
      )}
      {editClient && <EditClientModal client={editClient} onClose={() => setEditClient(null)} />}
      {resetClient && (
        <ResetPasswordModal
          client={resetClient}
          onClose={() => setResetClient(null)}
          onDone={() => {
            setSuccessMsg('Password reset successfully.');
            setTimeout(() => setSuccessMsg(''), 3500);
          }}
        />
      )}

      {successMsg && (
        <div style={{
          position: 'fixed', top: 20, right: 20, zIndex: 100000,
          padding: '12px 18px', background: 'var(--success-bg, #052e1a)',
          border: '1px solid rgba(16,185,129,0.35)', borderRadius: '10px',
          color: 'var(--success, #10b981)', fontSize: '13px', fontWeight: 600,
          display: 'flex', alignItems: 'center', gap: '8px',
          boxShadow: '0 12px 32px rgba(16,24,40,0.2)'
        }}>
          <CheckCircle size={16} /> {successMsg}
        </div>
      )}

      {/* Header */}
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="mb-2">Client Directory</h1>
          <p>View and manage business clients registered on the platform.</p>
        </div>
        {!loading && !loadError && (
          <div className="flex gap-3">
            <span className="badge badge-success" style={{ padding: '6px 14px', fontSize: '13px' }}>
              {statusCounts.active} Active
            </span>
            <span className="badge badge-warning" style={{ padding: '6px 14px', fontSize: '13px' }}>
              {statusCounts.onboarding} Onboarding
            </span>
            <span className="badge badge-danger" style={{ padding: '6px 14px', fontSize: '13px' }}>
              {statusCounts.suspended} Suspended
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
            placeholder="Search by company, contact name, email, or client ID…"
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
              <strong>Error loading clients</strong>
              <div style={{ marginTop: '4px', fontSize: '13px', opacity: 0.8 }}>{loadError}</div>
            </div>
          </div>
        ) : (
          <div className="table-container">
            <table>
              <thead>
                <tr>
                  <th>Client</th>
                  <th>Contact</th>
                  <th>Status</th>
                  <th>Wallet / Spent</th>
                  <th>Campaigns</th>
                  <th>Joined</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan="7" className="text-center p-8">
                      {searchTerm
                        ? `No clients match "${searchTerm}".`
                        : 'No clients found. Clients appear here once they sign up through the client portal.'}
                    </td>
                  </tr>
                ) : (
                  filtered.map(client => {
                    const st = statusCfg(client.status);
                    const wallet = walletsById[client.id] || {};
                    return (
                      <tr key={client.id} className="client-row">
                        {/* Client */}
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <div style={{
                              width: 36, height: 36, borderRadius: '10px', flexShrink: 0,
                              background: 'var(--accent-primary)',
                              display: 'flex', alignItems: 'center', justifyContent: 'center',
                              fontSize: '14px', fontWeight: '700', color: '#fff'
                            }}>
                              {displayName(client)[0].toUpperCase()}
                            </div>
                            <div>
                              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                                {displayName(client)}
                              </div>
                              <div style={{ fontSize: '11px', color: 'var(--accent-primary)', fontWeight: 500 }}>
                                ID: {(client.clientId || client.id || '').slice(0, 12)}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Contact */}
                        <td>
                          <div style={{ fontSize: '13px', color: 'var(--text-primary)' }}>{client.email || '—'}</div>
                          <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                            {`${client.firstName || ''} ${client.lastName || ''}`.trim() || 'No contact name'}
                          </div>
                        </td>

                        {/* Status */}
                        <td>
                          <span className={`badge ${st.badge}`}>{String(st.label).toUpperCase()}</span>
                        </td>

                        {/* Wallet */}
                        <td>
                          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{money(wallet.balance)}</div>
                          <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>Spent: {money(wallet.totalSpent)}</div>
                        </td>

                        {/* Campaigns */}
                        <td>
                          <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{campaignsByClient[client.id] || 0}</div>
                        </td>

                        {/* Joined */}
                        <td style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>
                          {fmtDate(client.createdAt)}
                        </td>

                        {/* Actions */}
                        <td style={{ textAlign: 'right' }}>
                          <ClientActionMenu
                            onView={() => setViewClient(client)}
                            onEdit={() => setEditClient(client)}
                            onResetPassword={() => setResetClient(client)}
                            onDelete={() => setDeleteClient(client)}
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

      {/* Delete Client Confirmation Modal */}
      {deleteClient && createPortal(
        <div
          onClick={e => { if (e.target === e.currentTarget && !deletingClient) setDeleteClient(null); }}
          style={{
            position: 'fixed', inset: 0, zIndex: 10001,
            background: 'rgba(10,15,30,0.88)', backdropFilter: 'blur(6px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px'
          }}
        >
          <div className="glass-panel" style={{ width: '100%', maxWidth: '440px', padding: '36px',
            background: 'var(--bg-elevated)', borderRadius: '20px', border: '1px solid var(--border-color)',
            boxShadow: '0 24px 60px rgba(16,24,40,0.22)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Trash2 size={20} color="#ef4444" />
                <h2 style={{ margin: 0, fontSize: '20px', fontWeight: '700', color: 'var(--text-primary)' }}>Delete Client</h2>
              </div>
              <button onClick={() => setDeleteClient(null)} className="btn-icon" disabled={deletingClient}><X size={18} /></button>
            </div>
            <p style={{ color: 'var(--text-secondary)', marginBottom: '8px', fontSize: '14px' }}>
              Are you sure you want to permanently delete <strong style={{ color: 'var(--text-primary)' }}>{displayName(deleteClient)}</strong>?
            </p>
            <div style={{
              marginBottom: '22px', padding: '12px 16px', borderRadius: '8px',
              background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)',
              color: '#EF4444', fontSize: '13px'
            }}>
              <strong>⚠ This will also delete:</strong>
              <ul style={{ margin: '6px 0 0 18px', padding: 0, lineHeight: 1.7 }}>
                <li>Client wallet data</li>
                <li>All campaigns owned by this client</li>
                <li>All leads, tasks, and assignments under those campaigns</li>
              </ul>
            </div>
            <div style={{ display: 'flex', gap: '12px' }}>
              <button onClick={() => setDeleteClient(null)} className="btn btn-secondary" disabled={deletingClient} style={{ flex: 1, justifyContent: 'center' }}>
                Cancel
              </button>
              <button
                onClick={async () => {
                  setDeletingClient(true);
                  try {
                    // Cascade: delete campaigns owned by client, their leads, tasks, assignments
                    const campsSnap = await getDocs(query(collection(db, 'campaigns'), where('clientId', '==', deleteClient.id)));
                    for (const campDoc of campsSnap.docs) {
                      const cid = campDoc.id;
                      const leadsSnap = await getDocs(query(collection(db, 'campaign_leads'), where('campaignId', '==', cid)));
                      if (!leadsSnap.empty) { const b = writeBatch(db); leadsSnap.docs.forEach(d => b.delete(d.ref)); await b.commit(); }
                      const tasksSnap = await getDocs(query(collection(db, 'tasks'), where('campaignId', '==', cid)));
                      if (!tasksSnap.empty) { const b = writeBatch(db); tasksSnap.docs.forEach(d => b.delete(d.ref)); await b.commit(); }
                      const assignSnap = await getDocs(query(collection(db, 'task_assignments'), where('campaignId', '==', cid)));
                      if (!assignSnap.empty) { const b = writeBatch(db); assignSnap.docs.forEach(d => b.delete(d.ref)); await b.commit(); }
                      await deleteDoc(campDoc.ref);
                    }
                    // Delete client wallet
                    try { await deleteDoc(doc(db, 'client_wallets', deleteClient.id)); } catch(e) { /* wallet may not exist */ }
                    // Delete the client document
                    await deleteDoc(doc(db, 'clients', deleteClient.id));
                    setDeleteClient(null);
                    setSuccessMsg('Client deleted successfully.');
                    setTimeout(() => setSuccessMsg(''), 3500);
                  } catch (err) {
                    alert(`Failed to delete client: ${err.message}`);
                  } finally {
                    setDeletingClient(false);
                  }
                }}
                disabled={deletingClient}
                style={{
                  flex: 1, padding: '10px', borderRadius: '10px', border: 'none',
                  background: '#ef4444', color: '#fff', fontWeight: '600',
                  cursor: deletingClient ? 'wait' : 'pointer', display: 'flex',
                  alignItems: 'center', justifyContent: 'center', gap: '8px',
                  opacity: deletingClient ? 0.7 : 1
                }}
              >
                {deletingClient ? <><Loader size={15} style={{ animation: 'spin 1s linear infinite' }} />Deleting…</> : 'Delete Client'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default ClientManagement;
