import React, { useState, useEffect } from 'react';
import { Users, UserPlus, Search, Filter, MoreVertical, Shield, DollarSign, Activity, TrendingUp } from 'lucide-react';
import { db } from '../services/firebase';
import { doc, getDoc } from 'firebase/firestore';

const UserManagement = () => {
    const [users, setUsers] = useState([]);
    // const [loading, setLoading] = useState(true); // Removed to resolve lint error as it was unused in JSX

    useEffect(() => {
        import('firebase/firestore').then(({ collection, query, onSnapshot }) => {
            const q = query(collection(db, 'users'));
            const unsub = onSnapshot(q, (snapshot) => {
                const items = snapshot.docs.map(doc => {
                    const data = doc.data();
                    return {
                        id: doc.id,
                        name: data.name || data.workerId || data.phoneNumber || 'Unknown',
                        workerId: data.workerId,
                        role: data.role || 'worker',
                        status: data.kycStatus === 'approved' ? 'Active' : (data.kycStatus === 'rejected' ? 'Rejected' : 'Pending KYC'),
                        joined: data.createdAt?.toDate?.()?.toLocaleDateString() || 'Recent',
                        tasks: data.tasksCompleted || 0
                    };
                });
                setUsers(items);
                // setLoading(false);
            });
            return () => unsub();
        });
    }, []);

    const [earnings, setEarnings] = useState({ totalRevenue: 0, totalPayout: 0, netProfit: 0 });

    useEffect(() => {
        const fetchEarnings = async () => {
            try {
                const ref = doc(db, 'platform_earnings', 'global');
                const snap = await getDoc(ref);
                if (snap.exists()) {
                    setEarnings(snap.data());
                }
            } catch (error) {
                console.error("Error fetching earnings:", error);
            }
        };
        fetchEarnings();
    }, []);

    return (
        <div className="page-container" style={{ padding: '24px', fontFamily: 'sans-serif' }}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
                <div>
                    <h1 style={{ margin: 0, fontSize: '24px', fontWeight: '700', color: '#1E293B' }}>User Management</h1>
                    <p style={{ margin: '4px 0 0 0', color: '#64748B', fontSize: '14px' }}>Manage all admin, employee, and client accounts.</p>
                </div>
                <button style={{
                    display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 16px',
                    backgroundColor: '#1E1B4B', color: 'white', border: 'none', borderRadius: '8px',
                    fontWeight: '600', fontSize: '14px', cursor: 'pointer'
                }}>
                    <UserPlus size={16} />
                    <span>Add User</span>
                </button>
            </div>

            {/* Stats */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px', marginBottom: '24px' }}>
                <StatCard title="Total Revenue" value={`₹${earnings.totalRevenue.toLocaleString()}`} icon={<DollarSign size={20} color="#6366F1" />} bgColor="#EEF2FF" />
                <StatCard title="Company Profit" value={`₹${earnings.netProfit.toLocaleString()}`} icon={<TrendingUp size={20} color="#F59E0B" />} bgColor="#FFFBEB" />
                <StatCard title="Total Released" value={`₹${earnings.totalPayout.toLocaleString()}`} icon={<Activity size={20} color="#10B981" />} bgColor="#ECFDF5" />
                <StatCard title="Total Users" value="1,248" icon={<Users size={20} color="#64748B" />} bgColor="#F8FAFC" />
                <StatCard title="Active Employees" value="842" icon={<Shield size={20} color="#14B8A6" />} bgColor="#F0FDFA" />
            </div>

            {/* Toolbar */}
            <div style={{
                display: 'flex', justifyContent: 'space-between', gap: '16px', marginBottom: '16px',
                padding: '16px', backgroundColor: 'white', borderRadius: '12px', border: '1px solid #E2E8F0'
            }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, padding: '8px 12px', backgroundColor: '#F8FAFC', borderRadius: '8px', border: '1px solid #E2E8F0' }}>
                    <Search size={16} color="#94A3B8" />
                    <input type="text" placeholder="Search users by name, email..." style={{ flex: 1, border: 'none', background: 'transparent', outline: 'none', fontSize: '14px' }} />
                </div>
                <button style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 14px', backgroundColor: 'white', border: '1px solid #E2E8F0', borderRadius: '8px', fontWeight: '500', fontSize: '14px', color: '#64748B' }}>
                    <Filter size={16} />
                    <span>Filter</span>
                </button>
            </div>

            {/* User List / Table */}
            <div style={{ backgroundColor: 'white', borderRadius: '12px', border: '1px solid #E2E8F0', overflow: 'hidden' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                    <thead>
                        <tr style={{ backgroundColor: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}>
                            <th style={{ padding: '14px 16px', fontSize: '13px', fontWeight: '600', color: '#64748B' }}>USER</th>
                            <th style={{ padding: '14px 16px', fontSize: '13px', fontWeight: '600', color: '#64748B' }}>ROLE</th>
                            <th style={{ padding: '14px 16px', fontSize: '13px', fontWeight: '600', color: '#64748B' }}>JOINED</th>
                            <th style={{ padding: '14px 16px', fontSize: '13px', fontWeight: '600', color: '#64748B' }}>STATUS</th>
                            <th style={{ padding: '14px 16px', fontSize: '13px', fontWeight: '600', color: '#64748B' }}></th>
                        </tr>
                    </thead>
                    <tbody>
                        {users.map((item) => (
                            <tr key={item.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                                <td style={{ padding: '14px 16px', fontSize: '14px', fontWeight: '600', color: '#1E293B' }}>
                                    {item.name}
                                    <div style={{ fontSize: '12px', color: '#64748B', fontWeight: 'normal', marginTop: '2px' }}>
                                        {item.workerId ? `ID: ${item.workerId}` : ''}
                                    </div>
                                </td>
                                <td style={{ padding: '14px 16px', fontSize: '14px', color: '#64748B' }}>{item.role === 'worker' ? 'Employee' : item.role}</td>
                                <td style={{ padding: '14px 16px', fontSize: '14px', color: '#64748B' }}>{item.joined}</td>
                                <td style={{ padding: '14px 16px' }}>
                                    <span style={{
                                        padding: '4px 8px', borderRadius: '6px', fontSize: '12px', fontWeight: '600',
                                        backgroundColor: item.status === 'Active' ? '#DCFCE7' : '#FEE2E2',
                                        color: item.status === 'Active' ? '#166534' : '#991B1B'
                                    }}>
                                        {item.status}
                                    </span>
                                </td>
                                <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                                    <MoreVertical size={16} color="#94A3B8" style={{ cursor: 'pointer' }} />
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

export default UserManagement;
