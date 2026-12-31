import React from 'react';
import { Bell, User } from 'lucide-react';

const Header = () => {
  return (
    <header className="topbar">
      <div>
        <h3 style={{ margin: 0, fontSize: '18px', fontWeight: '600', color: 'var(--text-primary)' }}>Overview</h3>
      </div>
      
      <div className="flex items-center gap-6">
        <button className="btn-icon" style={{ position: 'relative' }}>
          <Bell size={20} />
          <span style={{ position: 'absolute', top: '6px', right: '6px', width: '8px', height: '8px', backgroundColor: 'var(--danger)', borderRadius: '50%', border: '2px solid var(--bg-glass)' }}></span>
        </button>
        
        <div className="flex items-center gap-4" style={{ paddingLeft: '24px', borderLeft: '1px solid var(--border-color)' }}>
          <div style={{ textAlign: 'right' }}>
            <p style={{ margin: 0, fontSize: '14px', fontWeight: '600', color: 'var(--text-primary)' }}>Sherize</p>
            <p style={{ margin: 0, fontSize: '12px', color: 'var(--accent-primary)', fontWeight: '500' }}>Platform Owner</p>
          </div>
          <div style={{ width: '40px', height: '40px', borderRadius: '50%', background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <User size={20} color="var(--text-secondary)" />
          </div>
        </div>
      </div>
    </header>
  );
};

export default Header;
