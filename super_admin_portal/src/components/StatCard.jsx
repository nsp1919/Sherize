import React from 'react';

const StatCard = ({ title, value, icon, gradient = false, trend = null }) => {
  return (
    <div className="glass-card" style={{ padding: '24px', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
      <div>
        <h4 style={{ marginBottom: '8px' }}>{title}</h4>
        <p style={{ 
          fontSize: '28px', 
          fontWeight: '800', 
          color: gradient ? 'var(--accent-primary)' : 'var(--text-primary)'
        }}>
          {value}
        </p>
        
        {trend && (
          <div className="flex items-center gap-2 mt-4">
            <span className={`badge ${trend.positive ? 'badge-success' : 'badge-danger'}`} style={{ padding: '2px 8px', fontSize: '11px' }}>
              {trend.positive ? '+' : '-'}{Math.abs(trend.value)}%
            </span>
            <span style={{ fontSize: '12px', color: 'var(--text-tertiary)' }}>vs last week</span>
          </div>
        )}
      </div>
      <div style={{ 
        padding: '16px', 
        borderRadius: '14px', 
        background: gradient ? 'var(--accent-soft)' : 'var(--fill-subtle)',
        color: gradient ? 'var(--accent-primary)' : 'var(--text-secondary)'
      }}>
        {icon}
      </div>
    </div>
  );
};

export default StatCard;
