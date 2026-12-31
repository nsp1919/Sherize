import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, AreaChart, Area, Cell
} from 'recharts';
import {
  TrendingUp, Users, Target, CheckCircle2, Megaphone, Phone,
  PhoneCall, Mic, PlayCircle, StickyNote, Save, Activity, Clock
} from 'lucide-react';
import { db, auth } from '../services/firebase';
import {
  collection, doc, query, where, getDocs, getDoc, setDoc, serverTimestamp
} from 'firebase/firestore';
import { useNavigate } from 'react-router-dom';
import { useClientPaymentsVisible } from '../hooks/usePlatformSettings';
import AuthenticatedAudio from '../components/AuthenticatedAudio';

// ── Lead status → friendly label + colour (mirrors Campaigns.jsx) ──
const STATUS_META = {
  pending:         { label: 'Pending',      color: '#94a3b8' },
  assigned:        { label: 'In Progress',  color: '#f59e0b' },
  in_progress:     { label: 'In Progress',  color: '#f59e0b' },
  completed:       { label: 'In Review',    color: '#3b82f6' },
  approved:        { label: 'Completed',    color: '#22c55e' },
  requeue_pending: { label: 'Retry Queued', color: '#f59e0b' },
  unreachable:     { label: 'Unreachable',  color: '#ef4444' },
  wrong_number:    { label: 'Wrong Number', color: '#64748b' },
  rejected:        { label: 'Rejected',     color: '#ef4444' },
};

const toDate = (ts) => {
  if (!ts) return null;
  if (ts.toDate) return ts.toDate();
  if (ts.seconds) return new Date(ts.seconds * 1000);
  return new Date(ts);
};

const StatCard = ({ title, value, icon: Icon, color, sub, loading }) => (
  <div className="card">
    <div className="flex justify-between items-start">
      <div style={{
        width: '44px', height: '44px', background: `${color}15`, color,
        borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center'
      }}>
        <Icon size={22} />
      </div>
    </div>
    <div className="mt-8">
      <p className="text-muted text-sm">{title}</p>
      {loading
        ? <div style={{ height: '30px', width: '55%', background: 'var(--slate-100)', borderRadius: '4px', marginTop: '6px' }} />
        : <h3 style={{ fontSize: '26px', marginTop: '4px' }}>{value}</h3>}
      {sub && <p className="text-xs text-muted" style={{ marginTop: '2px' }}>{sub}</p>}
    </div>
  </div>
);

const Dashboard = () => {
  const [campaigns, setCampaigns] = useState([]);
  const [leads, setLeads] = useState([]);
  const [wallet, setWallet] = useState({ balance: 0, totalSpent: 0 });
  const [loading, setLoading] = useState(true);
  const [range, setRange] = useState('daily'); // daily | weekly | monthly
  const [notes, setNotes] = useState('');
  const [notesSaving, setNotesSaving] = useState(false);
  const [notesSaved, setNotesSaved] = useState(false);
  const navigate = useNavigate();
  const paymentsVisible = useClientPaymentsVisible();

  const fetchAll = useCallback(async () => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    setLoading(true);
    try {
      const [campSnap, leadSnap, walletSnap, clientSnap] = await Promise.all([
        getDocs(query(collection(db, 'campaigns'), where('clientId', '==', uid))),
        // ponytail: loads all of the client's leads for client-side aggregation.
        // Fine at beta scale; move to server-side aggregation if a client ever
        // exceeds ~10k leads.
        getDocs(query(collection(db, 'campaign_leads'), where('clientId', '==', uid))),
        getDoc(doc(db, 'client_wallets', uid)),
        getDoc(doc(db, 'clients', uid)),
      ]);
      setCampaigns(campSnap.docs.map(d => ({ id: d.id, ...d.data() })));
      setLeads(leadSnap.docs.map(d => ({ id: d.id, ...d.data() })));
      if (walletSnap.exists()) {
        const w = walletSnap.data();
        setWallet({ balance: w.balance || 0, totalSpent: w.totalSpent || 0 });
      }
      if (clientSnap.exists()) setNotes(clientSnap.data().dashboardNotes || '');
    } catch (err) {
      console.error('Dashboard load error:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  // ── Campaign stats ──
  const campStats = useMemo(() => {
    const total = campaigns.length;
    const active = campaigns.filter(c => c.status === 'active').length;
    const completed = campaigns.filter(c => c.status === 'completed' || c.status === 'closed').length;
    const paused = campaigns.filter(c => c.status === 'paused').length;
    return { total, active, completed, paused };
  }, [campaigns]);

  // ── Lead + call stats ──
  const leadStats = useMemo(() => {
    const byStatus = {};
    let recordings = 0;
    for (const l of leads) {
      const s = l.status || 'pending';
      byStatus[s] = (byStatus[s] || 0) + 1;
      if (l.callId || l.recordingUrl) recordings++;
    }
    const g = (k) => byStatus[k] || 0;
    const completed = g('approved');                 // QA-approved = successful
    const inReview = g('completed');
    const attempted = completed + inReview + g('unreachable') + g('wrong_number') + g('rejected') + g('requeue_pending');
    const successRate = attempted ? Math.round((completed / attempted) * 100) : 0;
    return {
      total: leads.length,
      completed,
      inReview,
      inProgress: g('assigned') + g('in_progress'),
      pending: g('pending'),
      attempted,
      connected: completed + inReview,
      successRate,
      recordings,
      byStatus,
    };
  }, [leads]);

  // ── Status funnel (bar chart) ──
  const funnelData = useMemo(() => {
    const order = ['pending', 'in_progress', 'completed', 'approved', 'requeue_pending', 'unreachable', 'wrong_number', 'rejected'];
    const merged = {};
    for (const [k, v] of Object.entries(leadStats.byStatus)) {
      const key = (k === 'assigned') ? 'in_progress' : k;
      merged[key] = (merged[key] || 0) + v;
    }
    return order
      .filter(k => merged[k])
      .map(k => ({ name: STATUS_META[k]?.label || k, value: merged[k], color: STATUS_META[k]?.color || '#94a3b8' }));
  }, [leadStats]);

  // ── Time series (leads added over time) ──
  const timeSeries = useMemo(() => {
    const now = new Date();
    const buckets = [];
    const keyOf = (d) => {
      if (range === 'daily') return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      if (range === 'weekly') {
        const onejan = new Date(d.getFullYear(), 0, 1);
        const week = Math.ceil((((d - onejan) / 86400000) + onejan.getDay() + 1) / 7);
        return `${d.getFullYear()}-W${week}`;
      }
      return `${d.getFullYear()}-${d.getMonth()}`;
    };
    const label = (d) => {
      if (range === 'monthly') return d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
      return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
    };
    const count = range === 'daily' ? 7 : range === 'weekly' ? 8 : 6;
    for (let i = count - 1; i >= 0; i--) {
      const d = new Date(now);
      if (range === 'daily') d.setDate(now.getDate() - i);
      else if (range === 'weekly') d.setDate(now.getDate() - i * 7);
      else d.setMonth(now.getMonth() - i);
      buckets.push({ key: keyOf(d), name: label(d), leads: 0, completed: 0 });
    }
    const idx = Object.fromEntries(buckets.map((b, i) => [b.key, i]));
    for (const l of leads) {
      const d = toDate(l.createdAt);
      if (!d) continue;
      const k = keyOf(d);
      if (k in idx) {
        buckets[idx[k]].leads++;
        if (l.status === 'approved') buckets[idx[k]].completed++;
      }
    }
    return buckets;
  }, [leads, range]);

  // ── Recent recordings ──
  const recentRecordings = useMemo(() =>
    leads
      .filter(l => l.callId || l.recordingUrl)
      .sort((a, b) => (toDate(b.createdAt)?.getTime() || 0) - (toDate(a.createdAt)?.getTime() || 0))
      .slice(0, 8),
  [leads]);

  const saveNotes = async () => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    setNotesSaving(true);
    setNotesSaved(false);
    try {
      await setDoc(doc(db, 'clients', uid), { dashboardNotes: notes, updatedAt: serverTimestamp() }, { merge: true });
      setNotesSaved(true);
      setTimeout(() => setNotesSaved(false), 2500);
    } catch (e) {
      console.error('Save notes failed:', e);
    } finally {
      setNotesSaving(false);
    }
  };

  const firstName = auth.currentUser?.displayName?.split(' ')?.[0] || 'Partner';

  return (
    <div>
      {/* Header */}
      <div className="flex justify-between items-center mb-8">
        <div>
          <h1 style={{ fontSize: '30px', fontWeight: '700' }}>Welcome back, {firstName}</h1>
          <p className="text-muted">Live performance across all your campaigns.</p>
        </div>
        <button className="btn btn-primary" onClick={() => navigate('/campaigns')}>
          <TrendingUp size={18} /> Launch New Campaign
        </button>
      </div>

      {/* ── Campaign stat cards ── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '20px', marginBottom: '24px' }}>
        <StatCard title="Total Campaigns" value={campStats.total} icon={Megaphone} color="#3b82f6" sub={`${campStats.paused} paused`} loading={loading} />
        <StatCard title="Active Campaigns" value={campStats.active} icon={Activity} color="#10b981" sub="Running now" loading={loading} />
        <StatCard title="Completed Campaigns" value={campStats.completed} icon={CheckCircle2} color="#8b5cf6" sub="Closed" loading={loading} />
        <StatCard title="Total Leads" value={leadStats.total.toLocaleString()} icon={Users} color="#f59e0b" sub="All campaigns" loading={loading} />
      </div>

      {/* ── Call / lead stat cards ── */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '20px', marginBottom: '24px' }}>
        <StatCard title="Calls Attempted" value={leadStats.attempted.toLocaleString()} icon={PhoneCall} color="#0ea5e9" sub="Worked leads" loading={loading} />
        <StatCard title="Completed (QA-approved)" value={leadStats.completed.toLocaleString()} icon={CheckCircle2} color="#22c55e" sub={`${leadStats.successRate}% success rate`} loading={loading} />
        <StatCard title="In Review / In Progress" value={(leadStats.inReview + leadStats.inProgress).toLocaleString()} icon={Clock} color="#f59e0b" sub={`${leadStats.pending.toLocaleString()} pending`} loading={loading} />
        <StatCard title="Call Recordings" value={leadStats.recordings.toLocaleString()} icon={Mic} color="#ec4899" sub="Available to play" loading={loading} />
      </div>

      {/* ── Money cards (only when payments visible) ── */}
      {paymentsVisible && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '20px', marginBottom: '32px' }}>
          <StatCard title="Wallet Balance" value={`₹${wallet.balance.toLocaleString()}`} icon={CheckCircle2} color="#10b981" loading={loading} />
          <StatCard title="Total Budget Spent" value={`₹${wallet.totalSpent.toLocaleString()}`} icon={TrendingUp} color="#f59e0b" loading={loading} />
        </div>
      )}

      {/* ── Charts row ── */}
      <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '24px', marginBottom: '24px' }}>
        {/* Performance over time */}
        <div className="card">
          <div className="flex justify-between items-center mb-8">
            <h3 style={{ fontSize: '18px' }}>Lead Performance</h3>
            <div style={{ display: 'flex', gap: '6px' }}>
              {['daily', 'weekly', 'monthly'].map(r => (
                <button
                  key={r}
                  onClick={() => setRange(r)}
                  style={{
                    fontSize: '12px', padding: '5px 12px', borderRadius: '20px', cursor: 'pointer',
                    border: '1px solid var(--color-border)', textTransform: 'capitalize',
                    background: range === r ? 'var(--color-primary)' : 'transparent',
                    color: range === r ? '#fff' : 'var(--slate-600)', fontWeight: 600,
                  }}
                >{r}</button>
              ))}
            </div>
          </div>
          <div style={{ width: '100%', height: '300px' }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={timeSeries}>
                <defs>
                  <linearGradient id="gLeads" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="gDone" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#22c55e" stopOpacity={0.25} />
                    <stop offset="95%" stopColor="#22c55e" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#94a3b8', fontSize: 12 }} />
                <YAxis axisLine={false} tickLine={false} tick={{ fill: '#94a3b8', fontSize: 12 }} allowDecimals={false} />
                <Tooltip />
                <Area type="monotone" dataKey="leads" name="Leads added" stroke="#3b82f6" strokeWidth={2} fill="url(#gLeads)" />
                <Area type="monotone" dataKey="completed" name="Completed" stroke="#22c55e" strokeWidth={2} fill="url(#gDone)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Status funnel */}
        <div className="card">
          <h3 className="mb-8" style={{ fontSize: '18px' }}>Lead Status Breakdown</h3>
          {funnelData.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px 0' }}>
              <Target size={32} style={{ opacity: 0.15, margin: '0 auto 10px' }} />
              <p className="text-sm text-muted">No leads yet.</p>
            </div>
          ) : (
            <div style={{ width: '100%', height: '300px' }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={funnelData} layout="vertical" margin={{ left: 10 }}>
                  <XAxis type="number" hide allowDecimals={false} />
                  <YAxis type="category" dataKey="name" axisLine={false} tickLine={false} width={92} tick={{ fill: '#64748b', fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="value" radius={[0, 6, 6, 0]}>
                    {funnelData.map((d, i) => <Cell key={i} fill={d.color} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* ── Recordings + Notes ── */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px' }}>
        {/* Recent recordings */}
        <div className="card">
          <div className="flex items-center gap-2 mb-8">
            <PlayCircle size={18} color="var(--color-primary)" />
            <h3 style={{ fontSize: '18px' }}>Recent Call Recordings</h3>
          </div>
          {recentRecordings.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '30px 0' }}>
              <Phone size={30} style={{ opacity: 0.15, margin: '0 auto 10px' }} />
              <p className="text-sm text-muted">Recordings appear here as calls are completed.</p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxHeight: '340px', overflowY: 'auto' }}>
              {recentRecordings.map(l => (
                <div key={l.id} style={{ padding: '10px 12px', border: '1px solid var(--color-border)', borderRadius: '10px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--slate-700)' }}>{l.name || 'Lead'}</span>
                    <span style={{ fontSize: '12px', color: 'var(--slate-400)', fontFamily: 'monospace' }}>{l.phone}</span>
                  </div>
                  <AuthenticatedAudio
                    callId={l.callId}
                    recordingUrl={l.recordingUrl}
                    style={{ width: '100%', height: '34px' }}
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Notes */}
        <div className="card">
          <div className="flex items-center gap-2 mb-8">
            <StickyNote size={18} color="#f59e0b" />
            <h3 style={{ fontSize: '18px' }}>My Notes</h3>
          </div>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Jot down reminders, priorities, or context about your campaigns…"
            style={{
              width: '100%', minHeight: '250px', resize: 'vertical', padding: '14px',
              border: '1px solid var(--color-border)', borderRadius: '12px', fontSize: '14px',
              fontFamily: 'inherit', color: 'var(--slate-700)', outline: 'none',
            }}
          />
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '12px' }}>
            <button className="btn btn-primary" onClick={saveNotes} disabled={notesSaving}>
              <Save size={16} /> {notesSaving ? 'Saving…' : 'Save Notes'}
            </button>
            {notesSaved && (
              <span style={{ fontSize: '13px', color: 'var(--color-success)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <CheckCircle2 size={14} /> Saved
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
