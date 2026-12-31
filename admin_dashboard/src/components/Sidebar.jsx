import { CheckSquare, DollarSign, Users, BarChart2, Settings, HelpCircle, LogOut, Database } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import './Sidebar.css';

const Sidebar = () => {
    return (
        <aside className="sidebar">
            <div className="sidebar-header" style={{ padding: '30px 20px 10px', flexDirection: 'column', height: 'auto', gap: '8px' }}>
                <img src="/logo.png" alt="Sherize Logo" style={{ width: '88px', height: '88px', objectFit: 'contain', transform: 'translateX(8px)' }} />
            </div>

            <nav className="sidebar-nav">
                <div className="nav-group">
                    <h3>MAIN MENU</h3>
                    <NavLink to="/" className={({ isActive }) => isActive ? 'nav-item active' : 'nav-item'} end>
                        <Users size={20} />
                        <span>User Management</span>
                    </NavLink>
                    <NavLink to="/tasks" className={({ isActive }) => isActive ? 'nav-item active' : 'nav-item'}>
                        <CheckSquare size={20} />
                        <span>Task Management</span>
                    </NavLink>
                    <NavLink to="/payments" className={({ isActive }) => isActive ? 'nav-item active' : 'nav-item'}>
                        <DollarSign size={20} />
                        <span>Payment Reports</span>
                    </NavLink>
                    <NavLink to="/analytics" className={({ isActive }) => isActive ? 'nav-item active' : 'nav-item'}>
                        <BarChart2 size={20} />
                        <span>Analytics</span>
                    </NavLink>
                    <NavLink to="/data" className={({ isActive }) => isActive ? 'nav-item active' : 'nav-item'}>
                        <Database size={20} />
                        <span>Firebase Data</span>
                    </NavLink>
                </div>

                <div className="nav-group mt-auto">
                    <h3>SYSTEM</h3>
                    <NavLink to="/settings" className={({ isActive }) => isActive ? 'nav-item active' : 'nav-item'}>
                        <Settings size={20} />
                        <span>Settings</span>
                    </NavLink>
                    <a href="#" className="nav-item">
                        <HelpCircle size={20} />
                        <span>Help Center</span>
                    </a>
                </div>
            </nav>

            <div className="sidebar-footer">
                <div className="admin-profile">
                    <div className="avatar">RD</div>
                    <div className="info">
                        <h4>Rahul Desai</h4>
                        <span>Super Admin</span>
                    </div>
                </div>
                <button className="logout-btn">
                    <LogOut size={20} />
                </button>
            </div>
        </aside>
    );
};

export default Sidebar;
