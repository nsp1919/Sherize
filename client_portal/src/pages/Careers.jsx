import React, { useEffect, useState } from 'react';
import { collection, query, where, getDocs } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '../services/firebase';

const submitPublicApplicationFn = httpsCallable(functions, 'submitPublicApplication');

// Public, no-login careers page. Anyone can view open positions and apply.
// Applications go through the submitPublicApplication Cloud Function (no direct
// Firestore write), and the super admin hires from the Jobs & Hiring dashboard.
export default function Careers() {
  const [jobs, setJobs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [applyJob, setApplyJob] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const snap = await getDocs(query(collection(db, 'job_postings'), where('status', '==', 'open')));
        const items = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        items.sort((a, b) => (b.createdAt?.seconds ?? 0) - (a.createdAt?.seconds ?? 0));
        setJobs(items);
      } catch (e) {
        console.error('Careers load error:', e);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  return (
    <div style={{ minHeight: '100vh', background: 'var(--slate-50, #f8fafc)' }}>
      {/* Header */}
      <div style={{ background: 'linear-gradient(135deg, #2563eb, #7c3aed)', color: '#fff', padding: '56px 24px 64px', textAlign: 'center' }}>
        <img src="/logo.png" alt="Sherize" style={{ height: 56, marginBottom: 16 }} onError={(e) => { e.currentTarget.style.display = 'none'; }} />
        <h1 style={{ fontSize: 34, fontWeight: 800, margin: '0 0 8px' }}>Careers at Sherize</h1>
        <p style={{ fontSize: 16, opacity: 0.92, margin: 0 }}>Join our tele-calling workforce. View openings and apply below — no account needed.</p>
      </div>

      <div style={{ maxWidth: 820, margin: '-36px auto 0', padding: '0 20px 60px' }}>
        {loading ? (
          <div style={{ textAlign: 'center', padding: 60, color: '#64748b' }}>Loading openings…</div>
        ) : jobs.length === 0 ? (
          <div style={{ background: '#fff', borderRadius: 16, padding: 48, textAlign: 'center', boxShadow: '0 8px 30px rgba(15,23,42,0.08)' }}>
            <h3 style={{ margin: '0 0 8px', color: '#0f172a' }}>No open positions right now</h3>
            <p style={{ color: '#64748b', margin: 0 }}>Please check back soon — new openings are posted regularly.</p>
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 16 }}>
            {jobs.map(j => (
              <div key={j.id} style={{ background: '#fff', borderRadius: 16, padding: 24, boxShadow: '0 4px 20px rgba(15,23,42,0.06)', border: '1px solid #eef2f7' }}>
                <h3 style={{ margin: '0 0 8px', fontSize: 19, color: '#0f172a' }}>{j.title}</h3>
                <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 12, fontSize: 13, color: '#64748b' }}>
                  {j.location && <span>📍 {j.location}</span>}
                  {j.payNote && <span>💰 {j.payNote}</span>}
                </div>
                {j.description && (
                  <p style={{ color: '#475569', fontSize: 14, lineHeight: 1.6, margin: '0 0 16px', whiteSpace: 'pre-wrap' }}>{j.description}</p>
                )}
                <button
                  onClick={() => setApplyJob(j)}
                  style={{ background: '#2563eb', color: '#fff', border: 'none', borderRadius: 10, padding: '11px 22px', fontSize: 14, fontWeight: 700, cursor: 'pointer' }}
                >Apply Now</button>
              </div>
            ))}
          </div>
        )}

        <p style={{ textAlign: 'center', marginTop: 40, fontSize: 13, color: '#94a3b8' }}>
          Questions? Email <a href="mailto:info@sherize.in" style={{ color: '#2563eb' }}>info@sherize.in</a> · Call +91 76720 73746
        </p>
      </div>

      {applyJob && <ApplyModal job={applyJob} onClose={() => setApplyJob(null)} />}
    </div>
  );
}

function ApplyModal({ job, onClose }) {
  const [form, setForm] = useState({ name: '', phone: '', email: '' });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (form.name.trim().length < 2) return setError('Please enter your full name.');
    if (!/^[6-9]\d{9}$/.test(form.phone.replace(/\D/g, '').replace(/^91/, '').slice(-10))) {
      return setError('Enter a valid 10-digit mobile number.');
    }
    setSubmitting(true);
    try {
      await submitPublicApplicationFn({
        jobId: job.id,
        jobTitle: job.title,
        name: form.name.trim(),
        phone: form.phone.replace(/\D/g, '').slice(-10),
        email: form.email.trim(),
      });
      setDone(true);
    } catch (err) {
      setError(err?.message || 'Could not submit your application. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(15,23,42,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}
    >
      <div style={{ width: '100%', maxWidth: 440, background: '#fff', borderRadius: 18, padding: 28, boxShadow: '0 25px 60px rgba(0,0,0,0.25)' }}>
        {done ? (
          <div style={{ textAlign: 'center', padding: '16px 0' }}>
            <div style={{ fontSize: 44 }}>✅</div>
            <h3 style={{ margin: '10px 0 6px', color: '#0f172a' }}>Application submitted!</h3>
            <p style={{ color: '#64748b', fontSize: 14, margin: '0 0 20px' }}>
              Thanks for applying to <strong>{job.title}</strong>. Our team will review your application and contact you for an interview.
            </p>
            <button onClick={onClose} style={{ background: '#2563eb', color: '#fff', border: 'none', borderRadius: 10, padding: '11px 22px', fontWeight: 700, cursor: 'pointer' }}>Done</button>
          </div>
        ) : (
          <form onSubmit={submit}>
            <h3 style={{ margin: '0 0 4px', color: '#0f172a' }}>Apply for {job.title}</h3>
            <p style={{ color: '#64748b', fontSize: 13, margin: '0 0 18px' }}>Fill in your details — it only takes a minute.</p>
            {error && (
              <div style={{ background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', borderRadius: 8, padding: '10px 12px', fontSize: 13, marginBottom: 14 }}>{error}</div>
            )}
            {[
              { k: 'name', label: 'Full Name', ph: 'Your name', type: 'text' },
              { k: 'phone', label: 'Mobile Number', ph: '10-digit mobile', type: 'tel' },
              { k: 'email', label: 'Email (optional)', ph: 'you@example.com', type: 'email' },
            ].map(f => (
              <div key={f.k} style={{ marginBottom: 14 }}>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: '#475569', marginBottom: 6 }}>{f.label}</label>
                <input
                  type={f.type}
                  value={form[f.k]}
                  onChange={(e) => setForm({ ...form, [f.k]: e.target.value })}
                  placeholder={f.ph}
                  style={{ width: '100%', padding: '11px 12px', border: '1px solid #e2e8f0', borderRadius: 10, fontSize: 14, outline: 'none', boxSizing: 'border-box' }}
                />
              </div>
            ))}
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 8 }}>
              <button type="button" onClick={onClose} disabled={submitting} style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10, padding: '11px 18px', fontWeight: 600, cursor: 'pointer', color: '#334155' }}>Cancel</button>
              <button type="submit" disabled={submitting} style={{ background: '#2563eb', color: '#fff', border: 'none', borderRadius: 10, padding: '11px 22px', fontWeight: 700, cursor: submitting ? 'wait' : 'pointer', opacity: submitting ? 0.7 : 1 }}>
                {submitting ? 'Submitting…' : 'Submit Application'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
