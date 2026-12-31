import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  Megaphone,
  Users,
  Wallet,
  Headset,
  User,
  LogOut
} from 'lucide-react';
import { auth } from '../../services/firebase';
import { useClientPaymentsVisible } from '../../hooks/usePlatformSettings';

const Sidebar = () => {
  const paymentsVisible = useClientPaymentsVisible();
  const menuItems = [
    { icon: LayoutDashboard, label: 'Dashboard', path: '/' },
    { icon: Megaphone, label: 'Campaigns', path: '/campaigns' },
    { icon: Users, label: 'Leads', path: '/leads' },
    // Payments is hidden when the super admin turns off client payment visibility.
    ...(paymentsVisible ? [{ icon: Wallet, label: 'Payments', path: '/payments' }] : []),
    { icon: Headset, label: 'Support', path: '/support' },
  ];

  const handleLogout = () => {
    auth.signOut();
  };

  return (
    <div className="sidebar" style={{
      width: 'var(--sidebar-width)',
      height: '100vh',
      background: 'white',
      borderRight: '1px solid var(--color-border)',
      position: 'fixed',
      left: 0,
      top: 0,
      display: 'flex',
      flexDirection: 'column',
      padding: '24px 16px'
    }}>
      <div className="logo" style={{
        padding: '30px 12px 20px',
        fontSize: '20px',
        fontWeight: '700',
        color: 'var(--color-primary)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '4px'
      }}>
        <img src="/logo.png" alt="Sherize Logo" style={{ width: '80px', height: '80px', objectFit: 'contain', transform: 'translateX(8px)' }} />
      </div>

      <nav style={{ flex: 1 }}>
        {menuItems.map((item) => (
          <NavLink
            key={item.path}
            to={item.path}
            style={({ isActive }) => ({
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              padding: '12px',
              borderRadius: '8px',
              textDecoration: 'none',
              color: isActive ? 'var(--color-primary)' : 'var(--color-text-muted)',
              background: isActive ? 'var(--slate-100)' : 'transparent',
              marginBottom: '4px',
              fontSize: '14px',
              fontWeight: isActive ? '600' : '500',
              transition: 'all 0.2s ease'
            })}
          >
            <item.icon size={20} />
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>

      <div className="sidebar-footer" style={{ borderTop: '1px solid var(--color-border)', paddingTop: '16px' }}>
        <NavLink
          to="/settings"
          style={({ isActive }) => ({
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            padding: '12px',
            borderRadius: '8px',
            textDecoration: 'none',
            color: isActive ? 'var(--color-primary)' : 'var(--color-text-muted)',
            marginBottom: '4px',
            fontSize: '14px'
          })}
        >
          <User size={20} />
          <span>My Profile</span>
        </NavLink>
        <button
          onClick={handleLogout}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            padding: '12px',
            borderRadius: '8px',
            border: 'none',
            background: 'transparent',
            color: 'var(--color-error)',
            width: '100%',
            cursor: 'pointer',
            fontSize: '14px'
          }}
        >
          <LogOut size={20} />
          <span>Logout</span>
        </button>
      </div>
    </div>
  );
};

export default Sidebar;
