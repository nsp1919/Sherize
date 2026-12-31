import React, { useCallback, useEffect, useState } from 'react';
import {
  collection,
  query,
  where,
  getCountFromServer,
  doc,
  getDoc,
} from 'firebase/firestore';
import { RefreshCw, TrendingUp, Award, Wallet, IndianRupee } from 'lucide-react';
import { db } from '../services/firebase';

// Mirrors the metrics used by the Flutter admin dashboards so the numbers match.
const SECTIONS = [
  {
    title: 'Employees',
    metrics: [
      { key: 'workers', label: 'Total Employees', path: 'users', where: ['role', '==', 'worker'] },
      { key: 'kycPending', label: 'Pending KYC', path: 'users', where: ['kycStatus', '==', 'pending'] },
      { key: 'kycApproved', label: 'KYC Approved', path: 'users', where: ['kycStatus', 'in', ['approved', 'verified']] },
      { key: 'kycRejected', label: 'KYC Rejected', path: 'users', where: ['kycStatus', '==', 'rejected'] },
    ],
  },
  {
    title: 'Tasks & Reviews',
    metrics: [
      { key: 'tasksTotal', label: 'Total Tasks', path: 'tasks' },
      { key: 'tasksActive', label: 'Active Tasks', path: 'tasks', where: ['status', '==', 'active'] },
      { key: 'subsPending', label: 'Pending Reviews', path: 'task_submissions', where: ['status', '==', 'pending_admin_review'] },
      { key: 'subsApproved', label: 'Approved Submissions', path: 'task_submissions', where: ['status', '==', 'approved'] },
      { key: 'subsTotal', label: 'Total Submissions', path: 'task_submissions' },
      { key: 'assignments', label: 'Assignments', path: 'task_assignments' },
    ],
  },
  {
    title: 'Payments',
    metrics: [
      { key: 'wdPending', label: 'Pending Withdrawals', path: 'withdraw_requests', where: ['status', '==', 'pending'] },
      { key: 'wdTotal', label: 'Total Withdrawals', path: 'withdraw_requests' },
      { key: 'txTotal', label: 'Transactions', path: 'transactions' },
      { key: 'earnRecords', label: 'Earnings Records', path: 'platform_earnings' },
    ],
  },
  {
    title: 'Clients',
    metrics: [
      { key: 'clientsTotal', label: 'Total Clients', path: 'clients' },
      { key: 'campaignsTotal', label: 'Total Campaigns', path: 'campaigns' },
      { key: 'campaignsActive', label: 'Active Campaigns', path: 'campaigns', where: ['status', '==', 'active'] },
    ],
  },
  {
    title: 'Team (Admins)',
    metrics: [
      { key: 'roleAdmin', label: 'Admin', path: 'users', where: ['role', '==', 'admin'] },
      { key: 'roleSuper', label: 'Super Admin', path: 'users', where: ['role', '==', 'super_admin'] },
      { key: 'roleTaskRev', label: 'Task Review', path: 'users', where: ['role', '==', 'task_review_admin'] },
      { key: 'roleKyc', label: 'KYC Admin', path: 'users', where: ['role', '==', 'kyc_admin'] },
      { key: 'roleSupport', label: 'Support', path: 'users', where: ['role', '==', 'support_admin'] },
      { key: 'rolePayment', label: 'Payment', path: 'users', where: ['role', '==', 'payment_admin'] },
    ],
  },
  {
    title: 'Totals',
    metrics: [
      { key: 'usersTotal', label: 'Total Users (staff+employees)', path: 'users' },
      { key: 'supportOpen', label: 'Support Requests', path: 'support_requests' },
      { key: 'errorLogs', label: 'Error Logs', path: 'error_logs' },
    ],
  },
];

const inr = (v) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Number(v) || 0);

export default function Analytics() {
  const [counts, setCounts] = useState({});
  const [revenue, setRevenue] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const all = SECTIONS.flatMap((s) => s.metrics);
      const results = await Promise.all(
        all.map(async (m) => {
          try {
            const base = collection(db, m.path);
            const qry = m.where ? query(base, where(...m.where)) : base;
            const snap = await getCountFromServer(qry);
            return [m.key, snap.data().count];
          } catch {
            return [m.key, null];
          }
        }),
      );
      setCounts(Object.fromEntries(results));

      try {
        const rev = await getDoc(doc(db, 'platform_earnings', 'global'));
        setRevenue(rev.exists() ? rev.data() : {});
      } catch {
        setRevenue({});
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const anyDenied = Object.values(counts).some((v) => v === null);

  return (
    <div className="analytics">
      <div className="analytics-head">
        <div>
          <h2 className="section-title">Platform Analytics</h2>
          <p className="muted small">Live aggregate counts across all dashboards.</p>
        </div>
        <button className="btn ghost" onClick={load} disabled={loading}>
          <RefreshCw size={16} className={loading ? 'spin' : ''} />
          {loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>

      {error && <div className="banner err">{error}</div>}
      {anyDenied && !loading && (
        <div className="banner warn">
          Some metrics returned no access. If most show “—”, your developer custom
          claim may not be active yet — sign out and back in, then refresh.
        </div>
      )}

      {/* Revenue (money) */}
      <div className="revenue-grid">
        <MoneyTile
          icon={<TrendingUp size={18} />}
          label="Gross Revenue"
          value={revenue ? inr(revenue.totalRevenue) : '…'}
          accent="#22c55e"
        />
        <MoneyTile
          icon={<Award size={18} />}
          label="Net Profit"
          value={revenue ? inr(revenue.netProfit) : '…'}
          accent="#818cf8"
        />
        {revenue && revenue.totalPayouts != null && (
          <MoneyTile
            icon={<Wallet size={18} />}
            label="Total Payouts"
            value={inr(revenue.totalPayouts)}
            accent="#f59e0b"
          />
        )}
        {revenue && revenue.totalDeductions != null && (
          <MoneyTile
            icon={<IndianRupee size={18} />}
            label="Total Deductions"
            value={inr(revenue.totalDeductions)}
            accent="#f472b6"
          />
        )}
      </div>

      {/* Count sections */}
      {SECTIONS.map((s) => (
        <section key={s.title} className="analytics-section">
          <h3 className="section-sub">{s.title}</h3>
          <div className="tile-grid">
            {s.metrics.map((m) => (
              <div className="tile" key={m.key}>
                <div className="tile-value">
                  {loading ? '…' : counts[m.key] ?? '—'}
                </div>
                <div className="muted small">{m.label}</div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function MoneyTile({ icon, label, value, accent }) {
  return (
    <div className="money-tile" style={{ borderColor: accent }}>
      <div className="money-icon" style={{ color: accent }}>
        {icon}
      </div>
      <div>
        <div className="money-value">{value}</div>
        <div className="muted small">{label}</div>
      </div>
    </div>
  );
}
