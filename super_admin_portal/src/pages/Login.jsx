import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { signInWithEmailAndPassword } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../services/firebase';
import { Lock, Mail, AlertCircle, Eye, EyeOff } from 'lucide-react';
import NovantixCredit from '../components/NovantixCredit';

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
      const userCredential = await signInWithEmailAndPassword(auth, email, password);
      const user = userCredential.user;

      // Verify super_admin role
      let userDoc;
      try {
        userDoc = await getDoc(doc(db, 'users', user.uid));
      } catch {
        throw new Error('Access denied. Super Admin privileges required.');
      }
      
      if (!userDoc.exists() || userDoc.data().role !== 'super_admin') {
        throw new Error('Access denied. Super Admin privileges required.');
      }

      navigate('/dashboard');
    } catch (err) {
      console.error(err);
      auth.signOut();
      setError(err.message || 'Failed to sign in. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-primary)', padding: '24px' }}>
      <div className="glass-panel animate-fade-in" style={{ width: '100%', maxWidth: '400px', padding: '40px' }}>
        <div style={{ textAlign: 'center', marginBottom: '32px' }}>
          <div className="brand-logo" style={{ width: '150px', margin: '0 auto 18px' }}>
            <img src="/logo-transparent.png" alt="Sherize" />
          </div>
          <h1 style={{ fontSize: '22px', marginBottom: '6px' }}>Super Admin Portal</h1>
          <p style={{ color: 'var(--text-secondary)' }}>Sign in to access platform controls</p>
        </div>

        {error && (
          <div style={{ display: 'flex', gap: '12px', padding: '16px', background: 'var(--danger-bg)', border: '1px solid rgba(239, 68, 68, 0.3)', borderRadius: '12px', marginBottom: '24px', color: 'var(--danger)', fontSize: '14px' }}>
            <AlertCircle size={20} />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleLogin}>
          <div className="input-group">
            <label className="input-label">Email Address</label>
            <div style={{ position: 'relative' }}>
              <div style={{ position: 'absolute', top: '50%', transform: 'translateY(-50%)', left: '16px', color: 'var(--text-tertiary)' }}>
                <Mail size={18} />
              </div>
              <input
                type="email"
                required
                className="input-field"
                style={{ width: '100%', paddingLeft: '44px' }}
                placeholder="admin@sherize.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>

          <div className="input-group" style={{ marginBottom: '32px' }}>
            <label className="input-label">Password</label>
            <div style={{ position: 'relative' }}>
              <div style={{ position: 'absolute', top: '50%', transform: 'translateY(-50%)', left: '16px', color: 'var(--text-tertiary)' }}>
                <Lock size={18} />
              </div>
              <input
                type={showPassword ? 'text' : 'password'}
                required
                className="input-field"
                style={{ width: '100%', paddingLeft: '44px', paddingRight: '44px' }}
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? 'Hide password' : 'Show password'} style={{ position: 'absolute', top: '50%', right: '14px', transform: 'translateY(-50%)', background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--text-tertiary)', display: 'flex' }}>
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          <button 
            type="submit" 
            disabled={loading}
            className="btn btn-primary"
            style={{ width: '100%', padding: '14px', fontSize: '15px' }}
          >
            {loading ? <div className="loading-spinner" style={{ width: '20px', height: '20px', borderWidth: '2px' }}></div> : 'Sign In as Super Admin'}
          </button>
        </form>

        <NovantixCredit style={{ marginTop: '28px' }} />
      </div>
    </div>
  );
};

export default Login;
