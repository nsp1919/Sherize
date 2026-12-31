import React, { useState, useEffect, useCallback } from 'react';
import { collection, query, getDocs, getCountFromServer, where, limit, doc, getDoc } from 'firebase/firestore';
import { db } from '../services/firebase';
import StatCard from '../components/StatCard';
import { 
  Users, 
  FileText, 
  Clock, 
  IndianRupee, 
  CheckCircle, 
  RefreshCw, 
  AlertCircle,
  ChevronRight,
  ShieldAlert,
  ClipboardCheck
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';

async function safeCount(q) {
  try {
    const snap = await getCountFromServer(q);
    return snap.data().count ?? 0;
  } catch {
    try {
      const snap = await getDocs(q);
      return snap.size;
    } catch {
      return 0;
    }
  }
}

const Dashboard = () => {
  const navigate = useNavigate();
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  
  const [pendingKYC, setPendingKYC] = useState([]);
  const [pendingReviews, setPendingReviews] = useState([]);
  const [workerCodes, setWorkerCodes] = useState({}); // uid -> friendly workerId (SHR######)

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [totalWorkers, activeTasks, kycCount, reviewCount] = await Promise.all([
        safeCount(query(collection(db, 'users'), where('role', '==', 'worker'))),
        safeCount(query(collection(db, 'campaigns'), where('status', '==', 'active'))),
        safeCount(query(collection(db, 'users'), where('kycStatus', '==', 'pending'))),
        safeCount(query(collection(db, 'task_submissions'), where('status', '==', 'pending_review'))),
      ]);

      // Fetch Latest Pending KYC
      const kycSnap = await getDocs(
        query(collection(db, 'users'), where('role', '==', 'worker'), where('kycStatus', '==', 'pending'), limit(5))
      );
      setPendingKYC(kycSnap.docs.map(d => ({ id: d.id, ...d.data() })));

      // Fetch Latest Pending Reviews
      const reviewSnap = await getDocs(
        query(collection(db, 'task_submissions'), where('status', '==', 'pending_review'), limit(5))
      );
      setPendingReviews(reviewSnap.docs.map(d => ({ id: d.id, ...d.data() })));

      // Earnings
      let totalEarnings = 0;
      try {
        const wSnap = await getDocs(query(collection(db, 'users'), where('role', '==', 'worker')));
        totalEarnings = wSnap.docs.reduce((acc, d) => acc + (d.data().totalEarnings ?? d.data().earnings ?? 0), 0);
        // Map worker UIDs to their friendly workerId so raw UIDs are never shown.
        const codes = {};
        wSnap.docs.forEach(d => { codes[d.id] = d.data().workerId || d.data().systemWorkerId || ''; });
        setWorkerCodes(codes);
      } catch { /* ignore */ }

      // Super admin commission wallet (credited on each approved task, Model A)
      let commissionBalance = 0;
      try {
        const walletSnap = await getDoc(doc(db, 'super_admin_wallet', 'main'));
        if (walletSnap.exists()) commissionBalance = Number(walletSnap.data().balance || 0);
      } catch { /* ignore */ }

      setStats({ totalWorkers, activeTasks, pendingKYC: kycCount, pendingReview: reviewCount, totalEarnings, commissionBalance });
    } catch (err) {
      console.error('Dashboard error:', err);
      setError(`Notice: Some live metrics failed to load. Platform is operational.`);
      setStats({ totalWorkers: 0, activeTasks: 0, pendingKYC: 0, pendingReview: 0, totalEarnings: 0, commissionBalance: 0 });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  if (loading) {
    return (
      <div className="flex items-center justify-center" style={{ height: '300px' }}>
        <div className="spinner-large loading-spinner"></div>
      </div>
    );
  }

  return (
    <div className="animate-fade-in">
      <div className="mb-8 flex justify-between items-center">
        <div>
          <h1 className="mb-2">Operator Workspace</h1>
          <p>Prioritized tasks and system health monitoring.</p>
        </div>
        <button
          className="btn btn-secondary"
          onClick={fetchData}
          style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
        >
          <RefreshCw size={16} />
          Refresh Actions
        </button>
      </div>

      {error && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '12px 16px', marginBottom: '24px', background: 'var(--warning-bg)', border: '1px solid rgba(217, 138, 0, 0.3)', borderRadius: '12px', color: 'var(--warning)', fontSize: '14px' }}>
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {/* KPI Row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '24px', marginBottom: '32px' }}>
        <StatCard
          title="Total Employees"
          value={stats.totalWorkers.toLocaleString()}
          icon={<Users size={24} />}
        />
        <StatCard
          title="Active Campaigns"
          value={stats.activeTasks.toLocaleString()}
          icon={<FileText size={24} />}
        />
        <StatCard
          title="Pending KYC"
          value={stats.pendingKYC.toLocaleString()}
          icon={<Clock size={24} color="#f59e0b" />}
        />
        <StatCard
          title="Total Disbursed"
          value={`₹${stats.totalEarnings.toLocaleString()}`}
          icon={<IndianRupee size={24} />}
          gradient={true}
        />
        <StatCard
          title="Commission Wallet"
          value={`₹${(stats.commissionBalance ?? 0).toLocaleString()}`}
          icon={<IndianRupee size={24} color="#10b981" />}
        />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: '24px' }}>
        
        {/* Required Actions */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          
          {/* Pending KYC Section */}
          <div className="glass-panel" style={{ padding: '0' }}>
            <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 className="flex items-center gap-2" style={{ margin: 0 }}>
                <ShieldAlert size={18} color="var(--warning)" />
                Latest Pending KYC
              </h3>
              <button 
                onClick={() => navigate('/workers')}
                style={{ background: 'none', border: 'none', color: 'var(--accent-primary)', fontSize: '12px', fontWeight: '600', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
              >
                View Directory <ChevronRight size={14} />
              </button>
            </div>
            <div style={{ padding: '8px 0' }}>
              {pendingKYC.length === 0 ? (
                <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-tertiary)' }}>
                  <CheckCircle size={24} style={{ marginBottom: '8px', opacity: 0.5 }} />
                  <p>All KYC verifications clear!</p>
                </div>
              ) : (
                pendingKYC.map(w => (
                  <div key={w.id} style={{ padding: '12px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)' }}>
                    <div className="flex items-center gap-3">
                      <div style={{ width: 32, height: 32, borderRadius: '8px', background: 'var(--accent-primary)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '12px', fontWeight: '700' }}>
                        {(w.name || 'U')[0]}
                      </div>
                      <div>
                        <div style={{ fontSize: '14px', fontWeight: '600' }}>{w.name || 'Anonymous'}</div>
                        <div style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>{w.phone || w.email}</div>
                      </div>
                    </div>
                    <span className="badge badge-warning" style={{ fontSize: '10px' }}>PENDING</span>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Pending Reviews Section */}
          <div className="glass-panel" style={{ padding: '0' }}>
            <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 className="flex items-center gap-2" style={{ margin: 0 }}>
                <ClipboardCheck size={18} color="var(--text-secondary)" />
                Drafts for Review
              </h3>
              <button 
                onClick={() => navigate('/tasks')}
                style={{ background: 'none', border: 'none', color: 'var(--accent-primary)', fontSize: '12px', fontWeight: '600', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
              >
                Go to Tasks <ChevronRight size={14} />
              </button>
            </div>
            <div style={{ padding: '8px 0' }}>
              {pendingReviews.length === 0 ? (
                <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-tertiary)' }}>
                  <CheckCircle size={24} style={{ marginBottom: '8px', opacity: 0.5 }} />
                  <p>No new submissions needing review.</p>
                </div>
              ) : (
                pendingReviews.map(r => (
                  <div key={r.id} style={{ padding: '12px 24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border-color)' }}>
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: '600' }}>{r.campaignTitle || 'Unnamed Mission'}</div>
                      <div style={{ fontSize: '11px', color: 'var(--text-tertiary)' }}>
                        From: {r.workerName || 'Employee'}{(workerCodes[r.userId] || r.workerId) ? ` · ${workerCodes[r.userId] || r.workerId}` : ''}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: '13px', fontWeight: '700', color: 'var(--success)' }}>₹{r.payout}</div>
                      <div style={{ fontSize: '10px', color: 'var(--text-tertiary)' }}>SUBMITTED</div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

        </div>

        {/* System Health */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          <div className="glass-panel" style={{ padding: '24px' }}>
            <h3 className="mb-6 flex items-center gap-2">
              <CheckCircle size={20} color="var(--success)" />
              System Status
            </h3>
            <div className="flex flex-col gap-3">
              {[
                { label: 'Firestore DB', sub: 'Real-time sync', badge: 'badge-success', text: 'Operational' },
                { label: 'Cloud Functions', sub: 'Node.js 20 runtime', badge: 'badge-success', text: 'Operational' },
                { label: 'Authentication', sub: 'Firebase Auth', badge: 'badge-success', text: 'Operational' },
                { label: 'Asset Storage', sub: 'Google Cloud Storage', badge: 'badge-success', text: 'Operational' },
              ].map(item => (
                <div
                  key={item.label}
                  className="flex justify-between items-center"
                  style={{ padding: '12px 14px', background: 'var(--fill-subtle)', borderRadius: '10px', border: '1px solid var(--border-color)' }}
                >
                  <div>
                    <h4 style={{ fontSize: '13px', color: 'var(--text-primary)', marginBottom: '1px' }}>
                      {item.label}
                    </h4>
                    <p style={{ fontSize: '11px', margin: 0, opacity: 0.6 }}>{item.sub}</p>
                  </div>
                  <span className={`badge ${item.badge}`} style={{ fontSize: '10px' }}>{item.text}</span>
                </div>
              ))}
            </div>
          </div>
          
          <div className="glass-panel" style={{ padding: '24px' }}>
            <h4 style={{ margin: '0 0 12px', fontSize: '14px', color: 'var(--text-primary)' }}>Documentation</h4>
            <p style={{ fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '16px' }}>Need help managing missions or employees? Check the internal SOP.</p>
            <button className="btn btn-secondary" style={{ width: '100%', fontSize: '12px' }}>View Guide</button>
          </div>
        </div>

      </div>
    </div>
  );
};

export default Dashboard;

