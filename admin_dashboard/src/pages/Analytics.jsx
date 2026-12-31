import { useState, useEffect } from 'react';
import { db } from '../services/firebase';
import { doc, getDoc, collection, getDocs } from 'firebase/firestore';
import { 
    BarChart2, TrendingUp, Info, Activity, DollarSign,
    Users, Calendar, CheckCircle2
} from 'lucide-react';
import {
    AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip,
    ResponsiveContainer, BarChart, Bar, Cell, PieChart, Pie
} from 'recharts';

const COLORS = ['#6366F1', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6'];

const Analytics = () => {
    const [earnings, setEarnings] = useState({ totalRevenue: 0, totalPayout: 0, netProfit: 0 });
    const [stats, setStats] = useState({ totalUsers: 0, totalTasks: 0, completedTasks: 0 });
    const [chartData, setChartData] = useState({ revenue: [], workloads: [] });
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        const fetchData = async () => {
            try {
                // Fetch Earnings
                const earningsRef = doc(db, 'platform_earnings', 'global');
                const earningsSnap = await getDoc(earningsRef);
                if (earningsSnap.exists()) {
                    setEarnings(earningsSnap.data());
                }

                // Fetch Stats
                const usersSnap = await getDocs(collection(db, 'users'));
                const campaignsSnap = await getDocs(collection(db, 'campaigns'));
                
                setStats({
                    totalUsers: usersSnap.size,
                    totalTasks: campaignsSnap.size,
                    completedTasks: campaignsSnap.docs.filter(d => d.data().status === 'completed').length
                });

                // Generate Mock Chart Data (In real app, fetch from time-series collection)
                const mockRevenue = [
                    { name: 'Mon', revenue: 4000, payout: 2400 },
                    { name: 'Tue', revenue: 3000, payout: 1398 },
                    { name: 'Wed', revenue: 2000, payout: 9800 },
                    { name: 'Thu', revenue: 2780, payout: 3908 },
                    { name: 'Fri', revenue: 1890, payout: 4800 },
                    { name: 'Sat', revenue: 2390, payout: 3800 },
                    { name: 'Sun', revenue: 3490, payout: 4300 },
                ];

                const mockWorkloads = [
                    { name: 'KYC', count: 45 },
                    { name: 'Calls', count: 120 },
                    { name: 'Surveys', count: 85 },
                    { name: 'Data', count: 60 },
                    { name: 'Quality', count: 30 },
                ];

                setChartData({ revenue: mockRevenue, workloads: mockWorkloads });
            } catch (error) {
                console.error("Error fetching analytics:", error);
            } finally {
                setLoading(false);
            }
        };

        fetchData();
    }, []);

    if (loading) {
        return <div className="loading-state">Loading Analytics...</div>;
    }

    return (
        <div className="page-container" style={{ padding: '32px' }}>
            <div style={{ marginBottom: '32px' }}>
                <h1 style={{ fontSize: '24px', fontWeight: '700', color: '#1e293b', marginBottom: '8px' }}>Analytics Dashboard</h1>
                <p style={{ color: '#64748b', fontSize: '15px' }}>Real-time performance metrics and platform growth insights.</p>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '24px', marginBottom: '32px' }}>
                <AnalyticCard 
                    title="Revenue" 
                    value={`₹${earnings.totalRevenue.toLocaleString()}`} 
                    delta="+12.5%" 
                    icon={<DollarSign size={20} />} 
                    color="#6366F1"
                />
                <AnalyticCard 
                    title="Payouts" 
                    value={`₹${earnings.totalPayout.toLocaleString()}`} 
                    delta="+8.2%" 
                    icon={<Activity size={20} />} 
                    color="#10B981"
                />
                <AnalyticCard 
                    title="Net Profit" 
                    value={`₹${earnings.netProfit.toLocaleString()}`} 
                    delta="+15.3%" 
                    icon={<TrendingUp size={20} />} 
                    color="#F59E0B"
                />
                <AnalyticCard 
                    title="Total Employees"
                    value={stats.totalUsers} 
                    delta="+4.1%" 
                    icon={<Users size={20} />} 
                    color="#8B5CF6"
                />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '24px' }}>
                <div className="analytics-card" style={{ background: 'white', padding: '24px', borderRadius: '16px', border: '1px solid #e2e8f0' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '24px' }}>
                        <h3 style={{ fontSize: '16px', fontWeight: '600', color: '#1e293b' }}>Revenue vs Payouts</h3>
                        <Activity size={18} color="#94a3b8" />
                    </div>
                    <div style={{ height: '300px', width: '100%' }}>
                        <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={chartData.revenue}>
                                <defs>
                                    <linearGradient id="colorRev" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="#6366F1" stopOpacity={0.1}/>
                                        <stop offset="95%" stopColor="#6366F1" stopOpacity={0}/>
                                    </linearGradient>
                                </defs>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill: '#94a3b8', fontSize: 12}} dy={10} />
                                <YAxis axisLine={false} tickLine={false} tick={{fill: '#94a3b8', fontSize: 12}} />
                                <Tooltip 
                                    contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.1)' }}
                                />
                                <Area type="monotone" dataKey="revenue" stroke="#6366F1" strokeWidth={2} fillOpacity={1} fill="url(#colorRev)" />
                                <Area type="monotone" dataKey="payout" stroke="#10B981" strokeWidth={2} fill="transparent" />
                            </AreaChart>
                        </ResponsiveContainer>
                    </div>
                </div>

                <div className="analytics-card" style={{ background: 'white', padding: '24px', borderRadius: '16px', border: '1px solid #e2e8f0' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '24px' }}>
                        <h3 style={{ fontSize: '16px', fontWeight: '600', color: '#1e293b' }}>Workload Distribution</h3>
                        <BarChart2 size={18} color="#94a3b8" />
                    </div>
                    <div style={{ height: '300px', width: '100%' }}>
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={chartData.workloads}>
                                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill: '#94a3b8', fontSize: 12}} dy={10} />
                                <Tooltip cursor={{fill: 'transparent'}} />
                                <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                                    {chartData.workloads.map((entry, index) => (
                                        <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                                    ))}
                                </Bar>
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                </div>
            </div>
        </div>
    );
};

const AnalyticCard = ({ title, value, delta, icon, color }) => (
    <div style={{ padding: '24px', backgroundColor: 'white', borderRadius: '16px', border: '1px solid #e2e8f0', boxShadow: '0 1px 2px 0 rgba(0,0,0,0.05)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '16px' }}>
            <div style={{ 
                width: '40px', 
                height: '40px', 
                borderRadius: '10px', 
                backgroundColor: `${color}15`, 
                display: 'flex', 
                alignItems: 'center', 
                justifyContent: 'center',
                color: color
            }}>
                {icon}
            </div>
            <span style={{ 
                fontSize: '13px', 
                fontWeight: '600', 
                color: delta.startsWith('+') ? '#10B981' : '#EF4444',
                padding: '4px 8px',
                backgroundColor: delta.startsWith('+') ? '#10B98110' : '#EF444410',
                borderRadius: '6px'
            }}>
                {delta}
            </span>
        </div>
        <p style={{ margin: 0, fontSize: '14px', fontWeight: '500', color: '#64748b' }}>{title}</p>
        <h4 style={{ margin: '4px 0 0 0', fontSize: '24px', fontWeight: '700', color: '#1e293b' }}>{value}</h4>
    </div>
);

export default Analytics;
