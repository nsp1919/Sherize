import React, { useState, useEffect, useCallback } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '../services/firebase';
import {
  BarChart, Bar,
  AreaChart, Area,
  XAxis, YAxis,
  CartesianGrid, Tooltip,
  ResponsiveContainer,
  PieChart, Pie, Cell,
  Legend
} from 'recharts';
import {
  Users,
  IndianRupee,
  Activity,
  BarChart3,
  Calendar,
  RefreshCw,
  Loader,
  AlertCircle,
  CheckCircle2,
  Clock,
  XCircle,
  TrendingUp
} from 'lucide-react';

const COLORS = ['#10b981', '#f59e0b', '#ef4444', '#3b82f6', '#8b5cf6'];

const EmptyChart = ({ message = 'No data yet' }) => (
  <div style={{
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '12px',
    opacity: 0.4
  }}>
    <BarChart3 size={36} />
    <span style={{ fontSize: '13px' }}>{message}</span>
  </div>
);

const Analytics = () => {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [kpis, setKpis] = useState({
    totalWorkers: 0,
    totalSubmissions: 0,
    approvedSubmissions: 0,
    totalPayout: 0,
    activeCampaigns: 0,
    pendingKyc: 0,
  });
  const [data, setData] = useState({
    workerGrowth: [],
    earningsByDay: [],
    submissionStatus: [],
    topCampaigns: []
  });

  const fetchData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      // ── Fetch ALL users (no composite index) ──────────────────────────
      const usersSnap = await getDocs(collection(db, 'users'));
      let totalWorkers = 0;
      let pendingKyc = 0;
      const workersByDate = {};

      usersSnap.docs.forEach(doc => {
        const d = doc.data();
        if (d.role === 'worker') {
          totalWorkers++;
          if (d.kycStatus === 'pending' || !d.kycStatus) pendingKyc++;
          if (d.createdAt) {
            const date = d.createdAt.toDate().toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
            workersByDate[date] = (workersByDate[date] || 0) + 1;
          }
        }
      });

      // Build cumulative growth array (sorted in-memory)
      const sortedDateKeys = Object.keys(workersByDate).sort((a, b) => {
        const parseDate = (s) => new Date(`${s} ${new Date().getFullYear()}`);
        return parseDate(a) - parseDate(b);
      });
      let cumulative = 0;
      const workerGrowth = sortedDateKeys.map(name => {
        cumulative += workersByDate[name];
        return { name, count: workersByDate[name], total: cumulative };
      });

      // ── Fetch ALL task_submissions (no composite index) ───────────────
      const submissionsSnap = await getDocs(collection(db, 'task_submissions'));
      const earningsByDate = {};
      const statusCounts = { approved: 0, pending: 0, rejected: 0 };
      const campaignPerformance = {};
      let totalPayout = 0;

      submissionsSnap.docs.forEach(doc => {
        const d = doc.data();
        const status = d.status || 'pending';
        const date = d.submittedAt
          ? d.submittedAt.toDate().toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
          : null;

        if (status === 'approved') {
          statusCounts.approved++;
          const pay = Number(d.payout) || 0;
          totalPayout += pay;
          if (date) earningsByDate[date] = (earningsByDate[date] || 0) + pay;
        } else if (status === 'rejected') {
          statusCounts.rejected++;
        } else {
          statusCounts.pending++;
        }

        const cTitle = d.campaignTitle || d.taskTitle || 'Unknown';
        if (!campaignPerformance[cTitle]) campaignPerformance[cTitle] = { name: cTitle, value: 0 };
        campaignPerformance[cTitle].value++;
      });

      // Sort earnings dates chronologically
      const sortedEarningKeys = Object.keys(earningsByDate).sort((a, b) => {
        return new Date(`${a} ${new Date().getFullYear()}`) - new Date(`${b} ${new Date().getFullYear()}`);
      });
      const earningsTrend = sortedEarningKeys.map(name => ({
        name,
        amount: Math.round(earningsByDate[name])
      })).slice(-14);

      const submissionStatus = [
        { name: 'Approved', value: statusCounts.approved },
        { name: 'Pending', value: statusCounts.pending },
        { name: 'Rejected', value: statusCounts.rejected },
      ].filter(s => s.value > 0);

      const topCampaigns = Object.values(campaignPerformance)
        .sort((a, b) => b.value - a.value)
        .slice(0, 5);

      // ── Fetch campaigns ───────────────────────────────────────────────
      let activeCampaigns = 0;
      try {
        const campaignsSnap = await getDocs(collection(db, 'campaigns'));
        activeCampaigns = campaignsSnap.docs.filter(d => d.data().status === 'active').length;
        // If no campaigns collection, fall back to task_submissions campaign count
        if (campaignsSnap.empty) activeCampaigns = Object.keys(campaignPerformance).length;
      } catch {
        activeCampaigns = Object.keys(campaignPerformance).length;
      }

      setKpis({
        totalWorkers,
        totalSubmissions: submissionsSnap.size,
        approvedSubmissions: statusCounts.approved,
        totalPayout,
        activeCampaigns,
        pendingKyc,
      });

      setData({
        workerGrowth,
        earningsByDay: earningsTrend,
        submissionStatus,
        topCampaigns
      });
    } catch (err) {
      console.error('Analytics Fetch Error:', err);
      setError(err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  if (loading) {
    return (
      <div style={{ height: '400px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '16px' }}>
        <Loader size={32} className="animate-spin" color="var(--accent-primary)" />
        <p style={{ color: 'var(--text-secondary)' }}>Aggregating real-time data…</p>
      </div>
    );
  }

  return (
    <div className="animate-fade-in">
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '28px' }}>
        <div>
          <h1 style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}>
            <BarChart3 size={28} color="var(--accent-primary)" />
            Platform Analytics
          </h1>
          <p style={{ color: 'var(--text-secondary)', margin: 0 }}>Real-time performance trends and insights.</p>
        </div>
        <button
          className="btn btn-secondary"
          onClick={() => fetchData(true)}
          disabled={refreshing}
          style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
        >
          {refreshing ? <Loader size={16} className="animate-spin" /> : <RefreshCw size={16} />}
          {refreshing ? 'Syncing…' : 'Refresh'}
        </button>
      </div>

      {/* Error Banner */}
      {error && (
        <div style={{
          marginBottom: '24px', padding: '16px',
          background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.25)',
          borderRadius: '12px', color: '#ff6b6b', fontSize: '14px',
          display: 'flex', gap: '12px', alignItems: 'flex-start'
        }}>
          <AlertCircle size={20} style={{ flexShrink: 0 }} />
          <div>
            <div style={{ fontWeight: '600', marginBottom: '4px' }}>Data Sync Error</div>
            <div style={{ opacity: 0.85 }}>{error}</div>
          </div>
        </div>
      )}

      {/* KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px', marginBottom: '28px' }}>
        {[
          { label: 'Total Employees', value: kpis.totalWorkers, icon: <Users size={20} />, color: '#3b82f6' },
          { label: 'Total Submissions', value: kpis.totalSubmissions, icon: <Activity size={20} />, color: '#8b5cf6' },
          { label: 'Approved Tasks', value: kpis.approvedSubmissions, icon: <CheckCircle2 size={20} />, color: '#10b981' },
          { label: 'Total Disbursed', value: `₹${kpis.totalPayout.toLocaleString('en-IN')}`, icon: <IndianRupee size={20} />, color: '#f59e0b' },
          { label: 'Active Campaigns', value: kpis.activeCampaigns, icon: <Calendar size={20} />, color: '#ec4899' },
          { label: 'Pending KYC', value: kpis.pendingKyc, icon: <Clock size={20} />, color: '#ef4444' },
        ].map(kpi => (
          <div key={kpi.label} className="glass-panel" style={{ padding: '20px', display: 'flex', gap: '16px', alignItems: 'center' }}>
            <div style={{
              width: '48px', height: '48px', borderRadius: '12px',
              background: `${kpi.color}20`, display: 'flex', alignItems: 'center',
              justifyContent: 'center', color: kpi.color, flexShrink: 0
            }}>
              {kpi.icon}
            </div>
            <div>
              <div style={{ fontSize: '22px', fontWeight: '700', color: 'var(--text-primary)', lineHeight: 1.2 }}>
                {kpi.value}
              </div>
              <div style={{ fontSize: '12px', color: 'var(--text-tertiary)', marginTop: '2px' }}>{kpi.label}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Charts Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '24px' }}>

        {/* Worker Growth Area Chart */}
        <div className="glass-panel" style={{ padding: '24px', gridColumn: 'span 2' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
            <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: 0 }}>
              <Users size={18} color="var(--accent-primary)" />
              Employee Registration Growth
            </h3>
            <span style={{
              fontSize: '12px', color: 'var(--text-tertiary)',
              background: 'var(--fill-subtle)', padding: '4px 12px', borderRadius: '20px'
            }}>
              {kpis.totalWorkers} total employees
            </span>
          </div>
          <div style={{ height: '300px' }}>
            {data.workerGrowth.length === 0 ? (
              <EmptyChart message="No employee registrations yet" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.workerGrowth}>
                  <defs>
                    <linearGradient id="colorTotal" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#F26A21" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#F26A21" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(16,24,40,0.07)" vertical={false} />
                  <XAxis dataKey="name" stroke="var(--text-tertiary)" tick={{ fill: 'var(--text-secondary)', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis stroke="var(--text-tertiary)" tick={{ fill: 'var(--text-secondary)', fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip contentStyle={{ backgroundColor: '#FFFFFF', border: '1px solid #E7EAEE', borderRadius: '8px', boxShadow: '0 4px 16px rgba(16,24,40,0.10)' }} itemStyle={{ color: '#1E2D3D' }} labelStyle={{ color: '#667085' }} />
                  <Area type="monotone" dataKey="total" name="Total Employees" stroke="#F26A21" strokeWidth={3} fillOpacity={1} fill="url(#colorTotal)" />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Earnings Bar Chart */}
        <div className="glass-panel" style={{ padding: '24px' }}>
          <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: '0 0 24px' }}>
            <IndianRupee size={18} color="#10b981" />
            Daily Payout Trend
          </h3>
          <div style={{ height: '260px' }}>
            {data.earningsByDay.length === 0 ? (
              <EmptyChart message="No approved payouts yet" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.earningsByDay}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(16,24,40,0.07)" vertical={false} />
                  <XAxis dataKey="name" stroke="var(--text-tertiary)" tick={{ fill: 'var(--text-secondary)', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis stroke="var(--text-tertiary)" tick={{ fill: 'var(--text-secondary)', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <Tooltip cursor={{ fill: 'rgba(16,24,40,0.04)' }} contentStyle={{ backgroundColor: '#FFFFFF', border: '1px solid #E7EAEE', borderRadius: '8px', boxShadow: '0 4px 16px rgba(16,24,40,0.10)' }} itemStyle={{ color: '#1E2D3D' }} labelStyle={{ color: '#667085' }} />
                  <Bar dataKey="amount" name="Amount (₹)" fill="#10B981" radius={[4, 4, 0, 0]} barSize={28} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Submission Quality Pie Chart */}
        <div className="glass-panel" style={{ padding: '24px' }}>
          <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: '0 0 24px' }}>
            <Activity size={18} color="#f59e0b" />
            Submission Breakdown
          </h3>
          <div style={{ height: '260px' }}>
            {data.submissionStatus.length === 0 ? (
              <EmptyChart message="No submissions yet" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data.submissionStatus}
                    cx="50%" cy="45%"
                    innerRadius={65} outerRadius={100}
                    paddingAngle={4}
                    dataKey="value"
                  >
                    {data.submissionStatus.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={{ backgroundColor: '#FFFFFF', border: '1px solid #E7EAEE', borderRadius: '8px', boxShadow: '0 4px 16px rgba(16,24,40,0.10)' }} itemStyle={{ color: '#1E2D3D' }} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: '12px', color: 'var(--text-secondary)' }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Top Campaigns */}
        <div className="glass-panel" style={{ padding: '24px', gridColumn: 'span 2' }}>
          <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: '0 0 20px' }}>
            <Calendar size={18} color="var(--accent-primary)" />
            Campaign Participation (Top 5)
          </h3>
          {data.topCampaigns.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px', opacity: 0.4 }}>
              <Calendar size={32} style={{ marginBottom: '8px' }} />
              <p>No campaign data yet</p>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '16px' }}>
              {data.topCampaigns.map((c, i) => (
                <div key={c.name} style={{
                  background: 'var(--fill-subtle)',
                  padding: '20px',
                  borderRadius: '16px',
                  border: '1px solid var(--border-color)',
                  display: 'flex', flexDirection: 'column', gap: '8px'
                }}>
                  <div style={{ color: COLORS[i % COLORS.length], fontSize: '10px', fontWeight: '800', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                    Rank #{i + 1}
                  </div>
                  <div style={{ color: 'var(--text-primary)', fontWeight: '600', fontSize: '14px', lineHeight: 1.3 }}>{c.name}</div>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px', marginTop: '4px' }}>
                    <span style={{ fontSize: '28px', fontWeight: '700', color: COLORS[i % COLORS.length] }}>{c.value}</span>
                    <span style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>submissions</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

      </div>
    </div>
  );
};

export default Analytics;
