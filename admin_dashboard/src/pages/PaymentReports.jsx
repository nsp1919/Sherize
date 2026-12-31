import { useState, useEffect } from 'react';
import { db, functions, auth } from '../services/firebase';
import { collection, query, where, onSnapshot, orderBy } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { DollarSign, Download, Search, HelpCircle, CheckCircle, Clock } from 'lucide-react';

const PaymentReports = () => {
    const [submissions, setSubmissions] = useState([]);
    const [loading, setLoading] = useState(true);
    const [approvingId, setApprovingId] = useState(null);

    useEffect(() => {
        const q = query(
            collection(db, 'task_submissions'),
            where('status', '==', 'pending_admin_review'),
            orderBy('createdAt', 'desc')
        );

        const unsub = onSnapshot(q, (snapshot) => {
            const items = snapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            }));
            setSubmissions(items);
            setLoading(false);
        });

        return () => unsub();
    }, []);

    const handleApprove = async (submissionId) => {
        if (!auth.currentUser) return alert('You must be logged in as an admin.');

        // A rating (1–5) is required to approve — it consolidates into the
        // worker's profile rating (handled server-side by approveTaskSubmission).
        const ratingInput = window.prompt('Rate this employee\'s task from 1 to 5 before approving:', '5');
        if (ratingInput === null) return; // cancelled
        const rating = Number(ratingInput);
        if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
            return alert('Please enter a rating between 1 and 5.');
        }

        const confirmApprove = window.confirm('Are you sure you want to approve this task? This will deduct funds from the client and credit the employee immediately.');
        if (!confirmApprove) return;

        setApprovingId(submissionId);
        try {
            const approveTaskSubmissionFn = httpsCallable(functions, 'approveTaskSubmission');
            const result = await approveTaskSubmissionFn({ 
                submissionId, 
                adminId: auth.currentUser.uid,
                rating,
            });
            alert('Task approved successfully. Employee credited ₹' + result.data.payout);
        } catch (error) {
            console.error('Error approving task:', error);
            alert('Approval failed: ' + error.message);
        } finally {
            setApprovingId(null);
        }
    };

    return (
        <div className="page-container" style={{ padding: '24px', fontFamily: 'sans-serif' }}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
                <div>
                    <h1 style={{ margin: 0, fontSize: '24px', fontWeight: '700', color: '#1E293B' }}>Pending Approvals & Payments</h1>
                    <p style={{ margin: '4px 0 0 0', color: '#64748B', fontSize: '14px' }}>Review employee task submissions and process wallet payouts.</p>
                </div>
                <button style={{
                    display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 16px',
                    backgroundColor: '#1E1B4B', color: 'white', border: 'none', borderRadius: '8px',
                    fontWeight: '600', fontSize: '14px', cursor: 'pointer'
                }}>
                    <Download size={16} />
                    <span>Download CSV</span>
                </button>
            </div>

            {/* Stats */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px', marginBottom: '24px' }}>
                <StatCard title="Pending Approvals" value={submissions.length.toString()} icon={<Clock size={20} color="#F59E0B" />} bgColor="#FFFBEB" />
                <StatCard title="System Active" value="Yes" icon={<CheckCircle size={20} color="#10B981" />} bgColor="#ECFDF5" />
            </div>

            {/* Toolbar */}
            <div style={{
                display: 'flex', justifyContent: 'space-between', gap: '16px', marginBottom: '16px',
                padding: '16px', backgroundColor: 'white', borderRadius: '12px', border: '1px solid #E2E8F0'
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, padding: '8px 12px', backgroundColor: '#F8FAFC', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                    <Search size={16} color="#94A3B8" />
                    <input type="text" placeholder="Search submissions by Task ID..." style={{ flex: 1, border: 'none', background: 'transparent', outline: 'none', fontSize: '14px' }} />
                </div>
            </div>

            {/* Payments List / Table */}
            <div style={{ backgroundColor: 'white', borderRadius: '12px', border: '1px solid #E2E8F0', overflow: 'hidden' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                    <thead>
                        <tr style={{ backgroundColor: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}>
                            <th style={{ padding: '14px 16px', fontSize: '13px', fontWeight: '600', color: '#64748B' }}>SUBMISSION ID</th>
                            <th style={{ padding: '14px 16px', fontSize: '13px', fontWeight: '600', color: '#64748B' }}>EMPLOYEE ID</th>
                            <th style={{ padding: '14px 16px', fontSize: '13px', fontWeight: '600', color: '#64748B' }}>PAYOUT</th>
                            <th style={{ padding: '14px 16px', fontSize: '13px', fontWeight: '600', color: '#64748B' }}>STATUS</th>
                            <th style={{ padding: '14px 16px', fontSize: '13px', fontWeight: '600', color: '#64748B' }}>DATE</th>
                            <th style={{ padding: '14px 16px', fontSize: '13px', fontWeight: '600', color: '#64748B' }}>ACTION</th>
                        </tr>
                    </thead>
                    <tbody>
                        {loading && <tr><td colSpan="6" style={{ padding: '20px', textAlign: 'center', color: '#64748B' }}>Loading...</td></tr>}
                        {!loading && submissions.length === 0 && (
                            <tr><td colSpan="6" style={{ padding: '40px', textAlign: 'center', color: '#64748B' }}>No pending submissions to approve.</td></tr>
                        )}
                        {!loading && submissions.map((item) => (
                            <tr key={item.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                                <td style={{ padding: '14px 16px', fontSize: '12px', fontWeight: '600', color: '#1E293B', fontFamily: 'monospace' }}>{item.id}</td>
                                <td style={{ padding: '14px 16px', fontSize: '12px', color: '#64748B', fontFamily: 'monospace' }}>{item.userId}</td>
                                <td style={{ padding: '14px 16px', fontSize: '14px', color: '#10B981', fontWeight: '700' }}>₹{item.payout || 'N/A'}</td>
                                <td style={{ padding: '14px 16px' }}>
                                    <span style={{
                                        padding: '4px 8px', borderRadius: '6px', fontSize: '12px', fontWeight: '600',
                                        backgroundColor: '#FFFBEB',
                                        color: '#92400E'
                                    }}>
                                        Pending
                                    </span>
                                </td>
                                <td style={{ padding: '14px 16px', fontSize: '12px', color: '#64748B' }}>{item.createdAt?.toDate?.()?.toLocaleString() || ''}</td>
                                <td style={{ padding: '14px 16px' }}>
                                    <button 
                                        onClick={() => handleApprove(item.id)}
                                        disabled={approvingId === item.id}
                                        style={{
                                            padding: '6px 12px', backgroundColor: '#10B981', color: 'white',
                                            border: 'none', borderRadius: '6px', fontWeight: '600', cursor: approvingId === item.id ? 'not-allowed' : 'pointer',
                                            opacity: approvingId === item.id ? 0.7 : 1, fontSize: '12px'
                                        }}
                                    >
                                        {approvingId === item.id ? 'Approving...' : 'Approve'}
                                    </button>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
};

const StatCard = ({ title, value, icon, bgColor }) => (
    <div style={{ padding: '20px', backgroundColor: 'white', borderRadius: '12px', border: '1px solid #E2E8F0', display: 'flex', alignItems: 'center', gap: '16px' }}>
        <div style={{ padding: '12px', borderRadius: '10px', backgroundColor: bgColor }}>{icon}</div>
        <div>
            <h4 style={{ margin: 0, fontSize: '13px', fontWeight: '500', color: '#64748B' }}>{title}</h4>
            <p style={{ margin: '4px 0 0 0', fontSize: '20px', fontWeight: '800', color: '#1E293B' }}>{value}</p>
        </div>
    </div>
);

export default PaymentReports;
