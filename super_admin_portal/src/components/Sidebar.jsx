import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { 
  LayoutDashboard, 
  Users, 
  FileText, 
  Settings, 
  BarChart3, 
  LogOut,
  Briefcase,
  Building2,
  UserPlus
} from 'lucide-react';
import { auth } from '../services/firebase';

const Sidebar = () => {
  const navigate = useNavigate();

  const handleLogout = async () => {
    try {
      await auth.signOut();
      navigate('/login');
    } catch (error) {
      console.error("Error signing out:", error);
    }
  };

  const navItems = [
    { name: 'Dashboard', path: '/dashboard', icon: <LayoutDashboard size={20} /> },
    { name: 'Analytics', path: '/analytics', icon: <BarChart3 size={20} /> },
    { name: 'Admins', path: '/admins', icon: <Users size={20} /> },
    { name: 'Tasks & Campaigns', path: '/tasks', icon: <FileText size={20} /> },
    { name: 'Employees', path: '/workers', icon: <Briefcase size={20} /> },
    { name: 'Clients', path: '/clients', icon: <Building2 size={20} /> },
    { name: 'Jobs & Hiring', path: '/jobs', icon: <UserPlus size={20} /> },
    { name: 'Platform Settings', path: '/settings', icon: <Settings size={20} /> },
  ];

  return (
    <aside className="sidebar">
      <div style={{ padding: '28px 24px 22px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px', borderBottom: '1px solid var(--border-color)' }}>
        <div className="brand-logo" style={{ width: '132px' }}>
          <img src="/logo-transparent.png" alt="Sherize" />
        </div>
        <span className="brand-label">Super Admin</span>
      </div>

      <nav style={{ padding: '0 16px', display: 'flex', flexDirection: 'column', gap: '8px', flex: 1, marginTop: '20px' }}>
        {navItems.map((item) => (
          <NavLink
            key={item.path}
            to={item.path}
            style={({ isActive }) => ({
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              padding: '12px 16px',
              borderRadius: '10px',
              textDecoration: 'none',
              color: isActive ? 'var(--accent-primary)' : 'var(--text-secondary)',
              background: isActive ? 'var(--accent-soft)' : 'transparent',
              fontWeight: isActive ? '600' : '500',
              transition: 'all 0.2s ease'
            })}
          >
            {item.icon}
            {item.name}
          </NavLink>
        ))}
      </nav>

      <div style={{ padding: '24px' }}>
        <button 
          onClick={handleLogout}
          style={{
            display: 'flex', alignItems: 'center', gap: '12px', width: '100%', padding: '12px',
            background: 'var(--danger-bg)', color: 'var(--danger)', border: '1px solid rgba(229, 72, 77, 0.22)',
            borderRadius: '10px', cursor: 'pointer', fontWeight: '500', transition: 'all 0.2s'
          }}
        >
          <LogOut size={20} />
          Sign Out
        </button>
      </div>
    </aside>
  );
};

export default Sidebar;
