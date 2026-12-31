import React, { useState, useEffect, useRef } from 'react';
import {
  collection, query, onSnapshot, limit, doc, addDoc, updateDoc,
  deleteDoc, serverTimestamp
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { auth, db, functions } from '../services/firebase';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  Search, MoreHorizontal, X, Loader, CheckCircle, AlertCircle,
  Briefcase, Plus, Trash2, Users, KeyRound, RefreshCw, EyeOff, Eye,
  UserCheck, UserX, MessageSquare, MapPin
} from 'lucide-react';

const hireWorkerFn = httpsCallable(functions, 'hireWorker');
const resetUserPasswordFn = httpsCallable(functions, 'resetUserPassword');

// ─── Helpers ─────────────────────────────────────────────────────────────────

function fmtDate(ts) {
  if (!ts) return 'N/A';
  const d = ts.toDate ? ts.toDate() : new Date(ts.seconds * 1000);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

const APP_STATUS = {
  applied:      { badge: 'badge-warning', label: 'Applied' },
  interviewing: { badge: 'badge-neutral', label: 'Interviewing' },
  hired:        { badge: 'badge-success', label: 'Hired' },
  rejected:     { badge: 'badge-danger',  label: 'Rejected' },
};
const appCfg = (s) => APP_STATUS[s] ?? APP_STATUS.applied;

// ─── Post Opening Modal ───────────────────────────────────────────────────────

const PostJobModal = ({ onClose }) => {
  const [form, setForm] = useState({ title: '', description: '', location: '', payNote: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) { setError('Job title is required.'); return; }
    setSaving(true);
    setError('');
    try {
      await addDoc(collection(db, 'job_postings'), {
        title: form.title.trim(),
        description: form.description.trim(),
        location: form.location.trim(),
        payNote: form.payNote.trim(),
        status: 'open',
        createdBy: auth.currentUser?.uid || null,
        createdAt: serverTimestamp(),
      });
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div onClick={(e) => e.target === e.currentTarget && onClose()} style={overlay(10001)}>
      <div style={{ width: '100%', maxWidth: '520px', background: 'var(--bg-elevated)', borderRadius: '20px', border: '1px solid var(--border-color)', boxShadow: '0 24px 60px rgba(16,24,40,0.22)' }}>
        <div style={modalHeader}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={iconBox}><Briefcase size={16} color="var(--accent-primary)" /></div>
            <h2 style={{ margin: 0, fontSize: '17px', fontWeight: '700', color: 'var(--text-primary)' }}>Post Job Opening</h2>
          </div>
          <button onClick={onClose} style={closeBtn}><X size={14} color="var(--text-secondary)" /></button>
        </div>
        <form onSubmit={save} style={{ padding: '22px 26px' }}>
          {error && <div style={errBox}>{error}</div>}
          {[
            { k: 'title', label: 'Job Title *', ph: 'e.g. Tele-calling Executive' },
            { k: 'location', label: 'Location', ph: 'e.g. Hyderabad / Remote' },
            { k: 'payNote', label: 'Pay (display note)', ph: 'e.g. ₹15,000/month + incentives' },
          ].map(f => (
            <div key={f.k} style={{ marginBottom: '14px' }}>
              <label style={fieldLabel}>{f.label}</label>
              <input className="input-field" style={{ margin: 0 }} placeholder={f.ph}
                value={form[f.k]} onChange={e => setForm({ ...form, [f.k]: e.target.value })} />
            </div>
          ))}
          <div style={{ marginBottom: '22px' }}>
            <label style={fieldLabel}>Description</label>
            <textarea className="input-field" style={{ margin: 0, minHeight: '90px', resize: 'vertical' }}
              placeholder="Role, responsibilities, requirements…"
              value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
          </div>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={saving} style={{ minWidth: '120px' }}>
              {saving ? <Loader size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <Plus size={14} />}
              {saving ? 'Posting…' : 'Post Opening'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};

// ─── Hire Modal (issue credentials) ────────────────────────────────────────────

const HireModal = ({ application, onClose, onDone }) => {
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const generate = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    let p = '';
    for (let i = 0; i < 10; i++) p += chars[Math.floor(Math.random() * chars.length)];
    p += '#' + Math.floor(Math.random() * 10);
    setPassword(p);
    setShow(true);
  };

  const hire = async () => {
    if (password.length < 6) { setError('Password must be at least 6 characters.'); return; }
    setError('');
    setSaving(true);
    try {
      const result = await hireWorkerFn({
        password,
        applicationId: application.id,
      });
      onDone?.(`Hired ${application.applicantName || 'employee'}. Employee ID: ${result.data.employeeId}`);
      onClose();
    } catch (err) {
      setError(err?.message || 'Failed to hire.');
    } finally {
      setSaving(false);
    }
  };

  const wrap = { position: 'relative', marginBottom: '14px' };
  return createPortal(
    <div onClick={(e) => e.target === e.currentTarget && !saving && onClose()} style={overlay(10002)}>
      <div className="glass-panel" style={{ width: '100%', maxWidth: '460px', padding: '32px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <UserCheck size={20} color="#10b981" />
            <h2 style={{ margin: 0, fontSize: '19px' }}>Hire &amp; Issue Credentials</h2>
          </div>
          <button onClick={onClose} className="btn-icon" disabled={saving}><X size={18} /></button>
        </div>
        <p style={{ color: 'var(--text-secondary)', marginBottom: '20px', fontSize: '14px' }}>
          Issue login credentials for <strong style={{ color: 'var(--text-primary)' }}>{application.applicantName || application.applicantPhone || 'this applicant'}</strong>.
          A unique SHR-#### Employee ID will be generated automatically for login.
        </p>
        {error && (
          <div style={{ marginBottom: '16px', padding: '12px 16px', background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: '8px', color: '#EF4444', fontSize: '13px', display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} /><span>{error}</span>
          </div>
        )}
        <label className="input-label">Password</label>
        <div style={wrap}>
          <input type={show ? 'text' : 'password'} className="input-field" style={{ width: '100%', paddingRight: '44px' }}
            value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 6 characters" autoComplete="new-password" />
          <button type="button" onClick={() => setShow(s => !s)} className="btn-icon" style={{ position: 'absolute', right: '6px', top: '50%', transform: 'translateY(-50%)' }}>
            {show ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
        <button type="button" onClick={generate} className="btn btn-secondary" style={{ marginBottom: '20px', fontSize: '13px' }}>
          <RefreshCw size={14} /> Generate strong password
        </button>
        <div style={{ display: 'flex', gap: '12px' }}>
          <button onClick={onClose} className="btn btn-secondary" disabled={saving} style={{ flex: 1, justifyContent: 'center' }}>Cancel</button>
          <button onClick={hire} disabled={saving} style={{ flex: 1, padding: '10px', borderRadius: '10px', border: 'none', background: '#10b981', color: '#fff', fontWeight: '600', cursor: saving ? 'wait' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', opacity: saving ? 0.7 : 1 }}>
            {saving ? <><Loader size={15} style={{ animation: 'spin 1s linear infinite' }} />Hiring…</> : <><KeyRound size={15} /> Hire &amp; Activate</>}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

// ─── Reset Password Modal ─────────────────────────────────────────────────────

const ResetPasswordModal = ({ application, onClose, onDone }) => {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const generate = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    let value = '';
    for (let i = 0; i < 10; i++) value += chars[Math.floor(Math.random() * chars.length)];
    value += '#' + Math.floor(Math.random() * 10);
    setPassword(value);
    setConfirm(value);
    setShow(true);
  };

  const reset = async () => {
    if (password.length < 6) { setError('Password must be at least 6 characters.'); return; }
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    setError('');
    setSaving(true);
    try {
      await resetUserPasswordFn({ uid: application.applicantUid, newPassword: password });
      onDone?.(`Password reset for ${application.applicantName || 'employee'}.`);
      onClose();
    } catch (err) {
      setError(err?.message || 'Failed to reset password.');
    } finally {
      setSaving(false);
    }
  };

  const inputWrap = { position: 'relative', marginBottom: '14px' };
  return createPortal(
    <div onClick={e => e.target === e.currentTarget && !saving && onClose()} style={overlay(10002)}>
      <div className="glass-panel" style={{ width: '100%', maxWidth: '440px', padding: '36px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <KeyRound size={20} color="#d97706" />
            <h2 style={{ margin: 0, fontSize: '20px' }}>Reset Password</h2>
          </div>
          <button onClick={onClose} className="btn-icon" disabled={saving}><X size={18} /></button>
        </div>
        <p style={{ color: 'var(--text-secondary)', marginBottom: '22px', fontSize: '14px' }}>
          Set a new password for <strong style={{ color: 'var(--text-primary)' }}>{application.applicantName || application.applicantPhone || 'this employee'}</strong>. Share it securely.
        </p>
        {error && <div style={errBox}><AlertCircle size={16} /><span>{error}</span></div>}

        <label className="input-label">New Password</label>
        <div style={inputWrap}>
          <input type={show ? 'text' : 'password'} className="input-field" style={{ width: '100%', paddingRight: '44px' }} value={password} onChange={e => setPassword(e.target.value)} placeholder="At least 6 characters" autoComplete="new-password" />
          <button type="button" onClick={() => setShow(value => !value)} className="btn-icon" title={show ? 'Hide' : 'Show'} style={{ position: 'absolute', right: '6px', top: '50%', transform: 'translateY(-50%)' }}>
            {show ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>

        <label className="input-label">Confirm Password</label>
        <div style={inputWrap}>
          <input type={show ? 'text' : 'password'} className="input-field" style={{ width: '100%' }} value={confirm} onChange={e => setConfirm(e.target.value)} placeholder="Re-enter the password" autoComplete="new-password" />
        </div>

        <button type="button" onClick={generate} className="btn btn-secondary" style={{ marginBottom: '22px', fontSize: '13px' }}>
          <RefreshCw size={14} /> Generate strong password
        </button>
        <div style={{ display: 'flex', gap: '12px' }}>
          <button onClick={onClose} className="btn btn-secondary" disabled={saving} style={{ flex: 1, justifyContent: 'center' }}>Cancel</button>
          <button onClick={reset} disabled={saving} style={{ flex: 1, padding: '10px', borderRadius: '10px', border: 'none', background: '#d97706', color: '#fff', fontWeight: '600', cursor: saving ? 'wait' : 'pointer', opacity: saving ? 0.7 : 1 }}>
            {saving ? 'Resetting…' : 'Reset Password'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};

// ─── Application row actions ────────────────────────────────────────────────────

const AppActionMenu = ({ application, onViewWorker, onResetPassword, onInterview, onHire, onReject }) => {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const btnRef = useRef();
  const menuRef = useRef();

  useEffect(() => {
    const close = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target) && btnRef.current && !btnRef.current.contains(e.target)) setOpen(false);
    };
    const onScroll = () => setOpen(false);
    document.addEventListener('mousedown', close);
    window.addEventListener('scroll', onScroll, true);
    return () => { document.removeEventListener('mousedown', close); window.removeEventListener('scroll', onScroll, true); };
  }, []);

  const toggle = () => {
    if (!open && btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      const h = 140;
      setPos({ top: window.innerHeight - r.bottom < h ? r.top - h - 4 : r.bottom + 4, left: r.right - 200 });
    }
    setOpen(v => !v);
  };

  const hired = application.status === 'hired';
  const items = [
    { icon: Eye, label: 'View Employee', action: onViewWorker, color: '#3b82f6', hide: !hired },
    { icon: KeyRound, label: 'Reset Password', action: onResetPassword, color: '#d97706', hide: !hired || !application.applicantUid },
    { icon: MessageSquare, label: 'Mark Interviewing', action: onInterview, color: '#0891b2', hide: hired },
    { icon: UserCheck, label: 'Hire & Issue Login', action: onHire, color: '#10b981', hide: hired },
    { icon: UserX, label: 'Reject', action: onReject, color: '#ef4444', hide: hired, danger: true },
  ].filter(i => !i.hide);

  if (!items.length) return <span style={{ fontSize: 12, color: 'var(--text-tertiary)' }}>—</span>;

  return (
    <>
      <button ref={btnRef} onClick={toggle} className="btn-icon" style={{ width: 32, height: 32, border: '1px solid var(--border-primary)', background: open ? 'var(--bg-elevated)' : 'transparent', borderRadius: '8px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <MoreHorizontal size={16} color="var(--text-secondary)" />
      </button>
      {open && createPortal(
        <div ref={menuRef} style={{ position: 'fixed', top: pos.top, left: pos.left, zIndex: 99999, background: 'var(--bg-elevated)', borderRadius: '12px', boxShadow: '0 12px 32px rgba(16,24,40,0.16)', border: '1px solid var(--border-color)', minWidth: '200px', padding: '6px' }}>
          {items.map(item => (
            <button key={item.label} onClick={() => { setOpen(false); item.action(); }}
              style={{ display: 'flex', alignItems: 'center', gap: '10px', width: '100%', padding: '9px 12px', border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: '8px', fontSize: '13px', fontWeight: '500', color: item.danger ? 'var(--danger)' : 'var(--text-primary)', textAlign: 'left' }}
              onMouseEnter={e => e.currentTarget.style.background = item.danger ? 'var(--danger-bg)' : 'var(--fill-subtle)'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
              <item.icon size={15} color={item.color} />{item.label}
            </button>
          ))}
        </div>,
        document.body
      )}
    </>
  );
};

// ─── Main Component ─────────────────────────────────────────────────────────────

const JobsHiring = () => {
  const navigate = useNavigate();
  const [tab, setTab] = useState('applications');
  const [jobs, setJobs] = useState([]);
  const [apps, setApps] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [showPost, setShowPost] = useState(false);
  const [hireTarget, setHireTarget] = useState(null);
  const [resetTarget, setResetTarget] = useState(null);
  const [toast, setToast] = useState('');

  useEffect(() => {
    const unsub = onSnapshot(query(collection(db, 'job_postings'), limit(200)), (snap) => {
      const items = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      items.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
      setJobs(items);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    const unsub = onSnapshot(query(collection(db, 'job_applications'), limit(500)), (snap) => {
      const items = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      items.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
      setApps(items);
      setLoading(false);
    }, () => setLoading(false));
    return () => unsub();
  }, []);

  const notify = (m) => { setToast(m); setTimeout(() => setToast(''), 3500); };

  const setAppStatus = async (app, status) => {
    try { await updateDoc(doc(db, 'job_applications', app.id), { status, updatedAt: serverTimestamp() }); }
    catch (e) { notify('Failed: ' + e.message); }
  };

  const toggleJob = async (job) => {
    try { await updateDoc(doc(db, 'job_postings', job.id), { status: job.status === 'open' ? 'closed' : 'open' }); }
    catch (e) { notify('Failed: ' + e.message); }
  };
  const deleteJob = async (job) => {
    if (!window.confirm(`Delete opening "${job.title}"?`)) return;
    try { await deleteDoc(doc(db, 'job_postings', job.id)); }
    catch (e) { notify('Failed: ' + e.message); }
  };

  const filteredApps = apps.filter(a => {
    const t = search.toLowerCase();
    return (a.applicantName || '').toLowerCase().includes(t)
      || (a.applicantPhone || '').includes(search)
      || (a.jobTitle || '').toLowerCase().includes(t);
  });

  const pending = apps.filter(a => a.status === 'applied' || a.status === 'interviewing').length;
  const openJobs = jobs.filter(j => j.status === 'open').length;

  return (
    <div className="animate-fade-in">
      <style>{`@keyframes spin{to{transform:rotate(360deg)}} .jh-row:hover{background:var(--fill-subtle)}`}</style>

      {showPost && <PostJobModal onClose={() => setShowPost(false)} />}
      {hireTarget && <HireModal application={hireTarget} onClose={() => setHireTarget(null)} onDone={notify} />}
      {resetTarget && <ResetPasswordModal application={resetTarget} onClose={() => setResetTarget(null)} onDone={notify} />}
      {toast && (
        <div style={{ position: 'fixed', top: 20, right: 20, zIndex: 100000, padding: '12px 18px', background: 'var(--success-bg,#052e1a)', border: '1px solid rgba(16,185,129,0.35)', borderRadius: '10px', color: 'var(--success,#10b981)', fontSize: '13px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '8px', boxShadow: '0 12px 32px rgba(16,24,40,0.2)' }}>
          <CheckCircle size={16} /> {toast}
        </div>
      )}

      {/* Header */}
      <div className="flex justify-between items-center mb-6">
        <div>
          <h1 className="mb-2">Jobs &amp; Hiring</h1>
          <p>Post openings, review applicants, interview, and hire — hiring issues login credentials.</p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowPost(true)} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Plus size={16} /> Post Opening
        </button>
      </div>

      {/* Tabs */}
      <div className="flex gap-3 mb-6">
        <button className={`btn ${tab === 'applications' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab('applications')}>
          <Users size={15} /> Applications {pending ? `(${pending})` : ''}
        </button>
        <button className={`btn ${tab === 'openings' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab('openings')}>
          <Briefcase size={15} /> Openings ({openJobs})
        </button>
      </div>

      {tab === 'applications' && (
        <>
          <div className="glass-panel mb-6" style={{ padding: '16px' }}>
            <div style={{ position: 'relative' }}>
              <Search size={18} style={{ position: 'absolute', top: '50%', transform: 'translateY(-50%)', left: '16px', color: 'var(--text-tertiary)' }} />
              <input className="input-field" placeholder="Search applicants by name, phone, or job…" value={search} onChange={e => setSearch(e.target.value)} style={{ width: '100%', paddingLeft: '44px', margin: 0 }} />
            </div>
          </div>
          <div className="glass-panel">
            {loading ? (
              <div className="flex justify-center p-8"><div className="spinner-large loading-spinner" /></div>
            ) : (
              <div className="table-container">
                <table>
                  <thead>
                    <tr><th>Applicant</th><th>Contact</th><th>Applied For</th><th>Status</th><th>Applied</th><th style={{ textAlign: 'right' }}>Actions</th></tr>
                  </thead>
                  <tbody>
                    {filteredApps.length === 0 ? (
                      <tr><td colSpan="6" className="text-center p-8">{search ? 'No applications match your search.' : 'No applications yet. They appear here when employees apply to your openings.'}</td></tr>
                    ) : filteredApps.map(a => {
                      const st = appCfg(a.status);
                      return (
                        <tr key={a.id} className="jh-row">
                          <td>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                              <div style={{ width: 36, height: 36, borderRadius: '10px', flexShrink: 0, background: 'var(--accent-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px', fontWeight: '700', color: '#fff' }}>
                                {(a.applicantName || 'A')[0].toUpperCase()}
                              </div>
                              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                                {a.applicantName || 'Applicant'}
                                {a.source === 'public' && (
                                  <span className="badge badge-neutral" style={{ marginLeft: 8, fontSize: 10 }}>PUBLIC</span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td>
                            <div style={{ fontSize: '13px', color: 'var(--text-primary)' }}>{a.applicantPhone || '—'}</div>
                            <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>{a.applicantEmail || ''}</div>
                          </td>
                          <td style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>{a.jobTitle || '—'}</td>
                          <td><span className={`badge ${st.badge}`}>{st.label.toUpperCase()}</span></td>
                          <td style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>{fmtDate(a.createdAt)}</td>
                          <td style={{ textAlign: 'right' }}>
                            <AppActionMenu
                              application={a}
                              onViewWorker={() => navigate(a.applicantUid ? `/workers?worker=${encodeURIComponent(a.applicantUid)}` : '/workers')}
                              onResetPassword={() => setResetTarget(a)}
                              onInterview={() => setAppStatus(a, 'interviewing')}
                              onHire={() => setHireTarget(a)}
                              onReject={() => setAppStatus(a, 'rejected')}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {tab === 'openings' && (
        <div className="glass-panel">
          <div className="table-container">
            <table>
              <thead>
                <tr><th>Opening</th><th>Location</th><th>Pay</th><th>Status</th><th>Posted</th><th style={{ textAlign: 'right' }}>Actions</th></tr>
              </thead>
              <tbody>
                {jobs.length === 0 ? (
                  <tr><td colSpan="6" className="text-center p-8">No openings yet. Click “Post Opening” to create one.</td></tr>
                ) : jobs.map(j => (
                  <tr key={j.id} className="jh-row">
                    <td>
                      <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{j.title}</div>
                      <div style={{ fontSize: '12px', color: 'var(--text-secondary)', maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{j.description || ''}</div>
                    </td>
                    <td style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>
                      {j.location ? <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><MapPin size={12} />{j.location}</span> : '—'}
                    </td>
                    <td style={{ fontSize: '13px', color: 'var(--text-secondary)' }}>{j.payNote || '—'}</td>
                    <td><span className={`badge ${j.status === 'open' ? 'badge-success' : 'badge-neutral'}`}>{(j.status || 'open').toUpperCase()}</span></td>
                    <td style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>{fmtDate(j.createdAt)}</td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: '8px' }}>
                        <button className="btn btn-secondary" style={{ padding: '6px 12px', fontSize: 12 }} onClick={() => toggleJob(j)}>
                          {j.status === 'open' ? 'Close' : 'Reopen'}
                        </button>
                        <button className="btn-icon" title="Delete" onClick={() => deleteJob(j)} style={{ width: 32, height: 32, border: '1px solid var(--border-primary)', background: 'transparent', borderRadius: '8px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          <Trash2 size={15} color="var(--danger)" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

// ─── shared inline styles ──────────────────────────────────────────────────────
const overlay = (z) => ({ position: 'fixed', inset: 0, zIndex: z, background: 'rgba(0,0,0,0.6)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' });
const modalHeader = { padding: '22px 26px', borderBottom: '1px solid rgba(255,255,255,0.08)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' };
const iconBox = { width: 34, height: 34, borderRadius: '10px', background: 'var(--accent-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center' };
const closeBtn = { width: 30, height: 30, border: '1px solid rgba(255,255,255,0.1)', background: 'transparent', borderRadius: '8px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' };
const fieldLabel = { display: 'block', fontSize: '11px', fontWeight: '600', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.4px', marginBottom: '6px' };
const errBox = { padding: '10px 14px', background: 'var(--danger-bg)', border: '1px solid rgba(229,72,77,0.3)', borderRadius: '8px', color: 'var(--danger)', fontSize: '13px', marginBottom: '16px' };

export default JobsHiring;
