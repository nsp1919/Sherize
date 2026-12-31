import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../services/firebase';
import { ShieldCheck, Lock, Mail, AlertCircle, Eye, EyeOff } from 'lucide-react';

const ADMIN_ROLES = ['admin', 'super_admin', 'task_review_admin', 'kyc_admin', 'payment_admin'];

const Login = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const navigate = useNavigate();

  const handleLogin = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const { user } = await signInWithEmailAndPassword(auth, email, password);

      let userDoc;
      try {
        userDoc = await getDoc(doc(db, 'users', user.uid));
      } catch {
        throw new Error('Access denied. Admin privileges required.');
      }

      const role = userDoc.exists() ? userDoc.data().role : null;
      if (!ADMIN_ROLES.includes(role)) {
        throw new Error('Access denied. Admin privileges required.');
      }

      navigate('/', { replace: true });
    } catch (err) {
      console.error(err);
      await auth.signOut();
      setError(err.message || 'Failed to sign in. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0f172a', padding: '20px' }}>
      <div style={{ width: '100%', maxWidth: '400px', padding: '40px', background: '#1e293b', borderRadius: '16px', boxShadow: '0 10px 40px rgba(0,0,0,0.4)' }}>
        <div style={{ textAlign: 'center', marginBottom: '28px' }}>
          <div style={{ width: '56px', height: '56px', borderRadius: '14px', background: '#3B82F6', margin: '0 auto 16px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <ShieldCheck color="white" size={28} />
          </div>
          <h1 style={{ fontSize: '22px', color: '#F1F5F9', margin: '0 0 6px' }}>Admin Dashboard</h1>
          <p style={{ color: '#94A3B8', fontSize: '14px', margin: 0 }}>Sign in with an admin account</p>
        </div>

        {error && (
          <div style={{ display: 'flex', gap: '10px', padding: '12px 14px', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: '10px', marginBottom: '20px', color: '#FCA5A5', fontSize: '13px' }}>
            <AlertCircle size={18} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleLogin}>
          <label style={{ display: 'block', color: '#CBD5E1', fontSize: '13px', marginBottom: '6px' }}>Email Address</label>
          <div style={{ position: 'relative', marginBottom: '16px' }}>
            <Mail size={16} style={{ position: 'absolute', top: '50%', left: '12px', transform: 'translateY(-50%)', color: '#64748B' }} />
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@sherize.com"
              style={{ width: '100%', boxSizing: 'border-box', padding: '11px 12px 11px 36px', background: '#0f172a', border: '1px solid #334155', borderRadius: '10px', color: '#F1F5F9', fontSize: '14px' }}
            />
          </div>

          <label style={{ display: 'block', color: '#CBD5E1', fontSize: '13px', marginBottom: '6px' }}>Password</label>
          <div style={{ position: 'relative', marginBottom: '24px' }}>
            <Lock size={16} style={{ position: 'absolute', top: '50%', left: '12px', transform: 'translateY(-50%)', color: '#64748B' }} />
            <input
              type={showPassword ? 'text' : 'password'}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              style={{ width: '100%', boxSizing: 'border-box', padding: '11px 40px 11px 36px', background: '#0f172a', border: '1px solid #334155', borderRadius: '10px', color: '#F1F5F9', fontSize: '14px' }}
            />
            <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? 'Hide password' : 'Show password'} style={{ position: 'absolute', top: '50%', right: '10px', transform: 'translateY(-50%)', background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: '#64748B', display: 'flex' }}>
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>

          <button
            type="submit"
            disabled={loading}
            style={{ width: '100%', padding: '12px', background: loading ? '#1d4ed8' : '#3B82F6', color: 'white', border: 'none', borderRadius: '10px', fontSize: '15px', fontWeight: 600, cursor: loading ? 'default' : 'pointer' }}
          >
            {loading ? 'Signing in…' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
};

export default Login;
