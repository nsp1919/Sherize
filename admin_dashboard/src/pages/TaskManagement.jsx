import React, { useState, useEffect } from 'react';
import { CheckSquare, Plus, Search, Filter, AlertCircle, Clock, Eye, CheckCircle2, PauseCircle } from 'lucide-react';
import { db } from '../services/firebase';
import { collection, query, onSnapshot, doc, orderBy, getDocs, writeBatch, where, limit, serverTimestamp } from 'firebase/firestore';

// Firestore Timestamp (seconds/toDate), string, Date, or missing -> "Not recorded".
function formatDate(ts) {
    if (ts == null || ts === '') return 'Not recorded';
    const d = typeof ts.toDate === 'function' ? ts.toDate()
        : typeof ts.seconds === 'number' ? new Date(ts.seconds * 1000) : new Date(ts);
    if (Number.isNaN(d.getTime())) return 'Not recorded';
    return d.toLocaleString('en-IN', {
        day: '2-digit', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit',
    });
}

const TaskManagement = () => {
    const [tasks, setTasks] = useState([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');

    useEffect(() => {
        const q = query(collection(db, 'campaigns'), orderBy('createdAt', 'desc'));
        const unsub = onSnapshot(q, (snapshot) => {
            const items = snapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            }));
            setTasks(items);
            setLoading(false);
        });

        return () => unsub();
    }, []);

    const filteredTasks = tasks.filter(item => 
        (item.name || item.title || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        (item.clientName || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
        item.id.toLowerCase().includes(searchTerm.toLowerCase())
    );

    const toggleStatus = async (taskId, currentStatus) => {
        const newStatus = currentStatus === 'active' ? 'paused' : 'active';
        try {
            const batch = writeBatch(db);
            
            // 1. Update Campaign
            batch.update(doc(db, 'campaigns', taskId), {
                status: newStatus,
                updatedAt: serverTimestamp()
            });

            // 2. Sync with worker Tasks
            const tasksQuery = query(collection(db, 'tasks'), where('campaignId', '==', taskId));
            const tasksSnap = await getDocs(tasksQuery);
            tasksSnap.forEach(tDoc => {
                batch.update(tDoc.ref, { 
                    status: newStatus,
                    updatedAt: serverTimestamp()
                });
            });

            await batch.commit();
            alert(`Campaign and associated tasks ${newStatus === 'active' ? 'activated' : 'paused'} successfully.`);
        } catch (err) {
            console.error("Error toggling status:", err);
            alert('Error toggling status: ' + err.message);
        }
    };

    const approveCampaign = async (taskId) => {
        const campaign = tasks.find(t => t.id === taskId);
        if (!campaign) return;

        const confirmApprove = window.confirm(`Approve and activate campaign "${campaign.name || campaign.title}"? This will create a public task for employees.`);
        if (!confirmApprove) return;

        try {
            const batch = writeBatch(db);
            
            // 1. Update campaign status
            batch.update(doc(db, 'campaigns', taskId), {
                status: 'active',
                approvedAt: serverTimestamp()
            });

            // 2. Create worker task
            const newTaskRef = doc(collection(db, 'tasks'));
            batch.set(newTaskRef, {
                title: campaign.name || campaign.title,
                description: campaign.description || '',
                payout: Number(campaign.payout || 0),
                totalLeads: Number(campaign.totalLeads || 0),
                completedLeads: 0,
                status: 'active',
                campaignId: taskId,
                clientId: campaign.clientId,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp()
            });

            await batch.commit();
            alert('Campaign approved and task created successfully!');
        } catch (err) {
            console.error("Error approving campaign:", err);
            alert('Error: ' + err.message);
        }
    };

    const [reviewingTask, setReviewingTask] = useState(null);
    const [leads, setLeads] = useState([]);
    const [loadingLeads, setLoadingLeads] = useState(false);

    useEffect(() => {
        if (reviewingTask) {
            // setLoadingLeads(true); // Handled at trigger point to avoid cascading render warning
            const q = query(
                collection(db, 'campaign_leads'), 
                where('campaignId', '==', reviewingTask.id),
                limit(50)
            );
            const unsub = onSnapshot(q, (snapshot) => {
                setLeads(snapshot.docs.map(d => ({ id: d.id, ...d.data() })));
                setLoadingLeads(false);
            });
            return () => unsub();
        }
    }, [reviewingTask]);

    return (
        <div className="page-container" style={{ padding: '24px', fontFamily: 'sans-serif', position: 'relative', minHeight: '100vh' }}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
                <div>
                    <h1 style={{ margin: 0, fontSize: '24px', fontWeight: '700', color: '#1E293B' }}>Campaign Review & Tasks</h1>
                    <p style={{ margin: '4px 0 0 0', color: '#64748B', fontSize: '14px' }}>Review incoming client campaigns and manage active tasks.</p>
                </div>
            </div>

            {/* Toolbar */}
            <div style={{
                display: 'flex', justifyContent: 'space-between', gap: '16px', marginBottom: '16px',
                padding: '16px', backgroundColor: 'white', borderRadius: '12px', border: '1px solid #E2E8F0'
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, padding: '8px 12px', backgroundColor: '#F8FAFC', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                    <Search size={16} color="#94A3B8" />
                    <input 
                        type="text" 
                        placeholder="Search by title or client..." 
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        style={{ flex: 1, border: 'none', background: 'transparent', outline: 'none', fontSize: '14px' }} 
                    />
                </div>
            </div>

            {/* Tasks List / Table */}
            <div style={{ backgroundColor: 'white', borderRadius: '12px', border: '1px solid #E2E8F0', overflow: 'hidden' }}>
                {loading ? (
                    <div style={{ padding: '40px', textAlign: 'center', color: '#64748B' }}>Loading campaigns...</div>
                ) : (
                    <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                        <thead>
                            <tr style={{ backgroundColor: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}>
                                <th style={{ padding: '14px 16px', fontSize: '13px', fontWeight: '600', color: '#64748B' }}>CAMPAIGN / TASK</th>
                                <th style={{ padding: '14px 16px', fontSize: '13px', fontWeight: '600', color: '#64748B' }}>CLIENT</th>
                                <th style={{ padding: '14px 16px', fontSize: '13px', fontWeight: '600', color: '#64748B' }}>LEADS</th>
                                <th style={{ padding: '14px 16px', fontSize: '13px', fontWeight: '600', color: '#64748B' }}>STATUS</th>
                                <th style={{ padding: '14px 16px', fontSize: '13px', fontWeight: '600', color: '#64748B' }}>DATES</th>
                                <th style={{ padding: '14px 16px', fontSize: '13px', fontWeight: '600', color: '#64748B' }}>ACTIONS</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filteredTasks.length === 0 ? (
                                <tr>
                                    <td colSpan="6" style={{ padding: '40px', textAlign: 'center', color: '#64748B' }}>No campaigns found.</td>
                                </tr>
                            ) : (
                                filteredTasks.map((item) => (
                                    <tr key={item.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                                        <td style={{ padding: '14px 16px' }}>
                                            <div style={{ fontSize: '14px', fontWeight: '600', color: '#1E293B' }}>{item.name || item.title}</div>
                                            <div style={{ fontSize: '12px', color: '#64748B' }}>ID: {item.id.substring(0, 8)}...</div>
                                        </td>
                                        <td style={{ padding: '14px 16px', fontSize: '14px', color: '#64748B' }}>{item.clientName || 'Direct'}</td>
                                        <td style={{ padding: '14px 16px', fontSize: '14px', color: '#64748B' }}>{item.totalLeads || 0}</td>
                                        <td style={{ padding: '14px 16px' }}>
                                            <span style={{
                                                padding: '4px 8px', borderRadius: '6px', fontSize: '12px', fontWeight: '600',
                                                backgroundColor: 
                                                    item.status === 'active' ? '#DCFCE7' : 
                                                    item.status === 'draft' ? '#FEF3C7' : '#F1F5F9',
                                                color: 
                                                    item.status === 'active' ? '#166534' : 
                                                    item.status === 'draft' ? '#92400E' : '#64748B'
                                            }}>
                                                {item.status?.toUpperCase() || 'DRAFT'}
                                            </span>
                                        </td>
                                        <td style={{ padding: '14px 16px', fontSize: '12px', color: '#64748B', whiteSpace: 'nowrap' }}>
                                            <div>Created: {formatDate(item.createdAt)}</div>
                                            <div>Approved: {formatDate(item.approvedAt)}</div>
                                        </td>
                                        <td style={{ padding: '14px 16px' }}>
                                            <div style={{ display: 'flex', gap: '8px' }}>
                                                {item.status === 'draft' && (
                                                    <button 
                                                        onClick={() => approveCampaign(item.id)}
                                                        title="Approve & Activate"
                                                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#10B981' }}
                                                    >
                                                        <CheckCircle2 size={18} />
                                                    </button>
                                                )}
                                                <button 
                                                    onClick={() => toggleStatus(item.id, item.status)}
                                                    title={item.status === 'active' ? 'Pause' : 'Activate'}
                                                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#6366F1' }}
                                                >
                                                    {item.status === 'active' ? <PauseCircle size={18} /> : <CheckSquare size={18} />}
                                                </button>
                                                <button 
                                                    onClick={() => { setLoadingLeads(true); setReviewingTask(item); }}
                                                    title="Review Leads"
                                                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}
                                                >
                                                    <Eye size={18} />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                )}
            </div>

            {/* Side Review Panel */}
            {reviewingTask && (
                <div style={{
                    position: 'fixed', top: 0, right: 0, width: '450px', height: '100%',
                    backgroundColor: 'white', boxShadow: '-4px 0 20px rgba(0,0,0,0.1)',
                    zIndex: 1000, display: 'flex', flexDirection: 'column', padding: '24px',
                    borderLeft: '1px solid #E2E8F0', animation: 'slideIn 0.3s ease-out'
                }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
                        <h2 style={{ margin: 0, fontSize: '18px', fontWeight: '700' }}>Review Leads</h2>
                        <button 
                            onClick={() => setReviewingTask(null)}
                            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}
                        >
                            <Plus size={24} style={{ transform: 'rotate(45deg)' }} />
                        </button>
                    </div>

                    <div style={{ marginBottom: '20px', padding: '16px', backgroundColor: '#F8FAFC', borderRadius: '12px' }}>
                        <div style={{ fontSize: '14px', fontWeight: '600', color: '#1E293B' }}>{reviewingTask.name || reviewingTask.title}</div>
                        <div style={{ fontSize: '12px', color: '#64748B' }}>Total Leads: {reviewingTask.totalLeads || 0}</div>
                        <div style={{ fontSize: '12px', color: '#64748B' }}>Created: {formatDate(reviewingTask.createdAt)}</div>
                        <div style={{ fontSize: '12px', color: '#64748B' }}>Approved: {formatDate(reviewingTask.approvedAt)}</div>
                    </div>

                    <div style={{ flex: 1, overflowY: 'auto' }}>
                        <h3 style={{ fontSize: '13px', fontWeight: '600', color: '#64748B', marginBottom: '12px' }}>DATA PREVIEW (FIRST 50)</h3>
                        {loadingLeads ? (
                            <div style={{ padding: '20px', textAlign: 'center', fontSize: '14px', color: '#94A3B8' }}>Fetching leads...</div>
                        ) : (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                {leads.length === 0 ? (
                                    <div style={{ padding: '20px', textAlign: 'center', fontSize: '14px', color: '#94A3B8' }}>No leads found in this campaign.</div>
                                ) : (
                                    leads.map((lead, idx) => (
                                        <div key={lead.id} style={{
                                            padding: '10px 12px', border: '1px solid #F1F5F9', borderRadius: '8px',
                                            display: 'flex', justifyContent: 'space-between', alignItems: 'center'
                                        }}>
                                            <div style={{ fontSize: '13px', fontWeight: '500', color: '#334155' }}>
                                                {idx + 1}. {lead.name || 'No Name'}
                                            </div>
                                            <div style={{ fontSize: '12px', color: '#64748B', fontFamily: 'monospace' }}>
                                                {lead.phone ? (() => {
                                                    const cleaned = lead.phone.trim();
                                                    if (cleaned.length < 5) return cleaned;
                                                    if (cleaned.length > 7) {
                                                        let start = '';
                                                        let end = cleaned.slice(-4);
                                                        let middle = '';
                                                        if (cleaned.startsWith('+')) {
                                                            let keepStart = cleaned.length >= 12 ? 3 : 0;
                                                            if (cleaned.includes(' ')) keepStart = cleaned.indexOf(' ') + 1;
                                                            else if (cleaned.length > 10) keepStart = cleaned.length - 10;
                                                            start = cleaned.slice(0, keepStart);
                                                            middle = '*'.repeat(cleaned.length - start.length - end.length);
                                                            if (!start.endsWith(' ')) start += ' ';
                                                        } else {
                                                            middle = '*'.repeat(cleaned.length - 4);
                                                        }
                                                        return `${start}${middle}${end}`;
                                                    }
                                                    return cleaned;
                                                })() : 'No Phone'}
                                            </div>
                                        </div>
                                    ))
                                )}
                            </div>
                        )}
                    </div>

                    <div style={{ marginTop: '24px', paddingTop: '20px', borderTop: '1px solid #E2E8F0', display: 'flex', gap: '12px' }}>
                        <button 
                            onClick={async () => {
                                await approveCampaign(reviewingTask.id);
                                setReviewingTask(null);
                            }}
                            className="btn-primary"
                            disabled={reviewingTask.status === 'active'}
                            style={{
                                flex: 1, padding: '12px', backgroundColor: '#1E1B4B', color: 'white',
                                border: 'none', borderRadius: '8px', fontWeight: '600', cursor: 'pointer',
                                opacity: reviewingTask.status === 'active' ? 0.5 : 1
                            }}
                        >
                            Approve & Activate
                        </button>
                    </div>
                </div>
            )}
            
            <style>{`
                @keyframes slideIn {
                    from { transform: translateX(100%); }
                    to { transform: translateX(0); }
                }
            `}</style>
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

export default TaskManagement;
