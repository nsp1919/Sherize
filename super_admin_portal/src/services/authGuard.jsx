import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';

const AuthGuard = ({ children }) => {
  const { currentUser, isSuperAdmin, loading } = useAuth();

  if (loading) {
    return (
      <div style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-primary)' }}>
        <div className="spinner-large loading-spinner"></div>
      </div>
    );
  }

  if (!currentUser || !isSuperAdmin) {
    return <Navigate to="/login" replace />;
  }

  return children;
};

export default AuthGuard;
