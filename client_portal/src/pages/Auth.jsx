import React, { useState } from 'react';
import { auth, db } from '../services/firebase';
import { createUserWithEmailAndPassword, signInWithEmailAndPassword } from 'firebase/auth';
import { doc, setDoc, serverTimestamp } from 'firebase/firestore';
import { useNavigate, Link } from 'react-router-dom';
import { Mail, Lock, User, Building2, Check, Eye, EyeOff } from 'lucide-react';
import NovantixCredit from '../components/NovantixCredit';

// Strong-password policy for client signup: min 8 chars, at least one letter,
// one number, and one symbol. Rules are reused for both live UI and validation.
const PASSWORD_RULES = [
  { test: (p) => p.length >= 8, label: 'At least 8 characters' },
  { test: (p) => /[A-Za-z]/.test(p), label: 'One letter' },
  { test: (p) => /[0-9]/.test(p), label: 'One number' },
  { test: (p) => /[^A-Za-z0-9]/.test(p), label: 'One symbol (e.g. ! @ # $)' },
];

function passwordError(p) {
  return PASSWORD_RULES.every((r) => r.test(p))
    ? null
    : 'Password must be at least 8 characters and include a letter, a number, and a symbol.';
}

const Auth = ({ mode = 'login' }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const navigate = useNavigate();

  const handleAuth = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      if (mode === 'signup') {
        // Enforce the strong-password policy before creating the account.
        const pwErr = passwordError(password);
        if (pwErr) {
          setError(pwErr);
          setLoading(false);
          return;
        }
        const userCredential = await createUserWithEmailAndPassword(auth, email, password);
        const user = userCredential.user;
        
        // Create client profile
        await setDoc(doc(db, 'clients', user.uid), {
          clientId: user.uid,
          email,
          companyName,
          status: 'onboarding',
          createdAt: serverTimestamp()
        });
      } else {
        await signInWithEmailAndPassword(auth, email, password);
      }
      navigate('/');
    } catch (err) {
      const messages = {
        'auth/invalid-credential': 'Invalid email or password.',
        'auth/wrong-password': 'Invalid email or password.',
        'auth/user-not-found': 'Invalid email or password.',
        'auth/invalid-email': 'Please enter a valid email address.',
        'auth/too-many-requests': 'Too many attempts. Please try again later.',
        'auth/network-request-failed': 'Unable to connect. Check your internet connection and try again.',
        'auth/user-disabled': 'This account is disabled. Please contact support.',
        'auth/email-already-in-use': 'This email is already registered. Please log in instead.',
        'auth/weak-password': 'Please choose a stronger password.',
      };
      setError(messages[err?.code] || (mode === 'signup'
        ? 'Unable to complete sign up. Please try again.'
        : 'Unable to log in. Please try again.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{
      minHeight: '100vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      background: 'var(--slate-50)'
    }}>
      <div className="card" style={{ width: '100%', maxWidth: '440px' }}>
        <div style={{ textAlign: 'center', marginBottom: '32px' }}>
          <div style={{
            width: '48px',
            height: '48px',
            background: 'var(--color-primary)',
            borderRadius: '12px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'white',
            margin: '0 auto 16px',
            fontSize: '24px',
            fontWeight: 'bold'
          }}>H</div>
          <h2 style={{ fontSize: '24px', fontWeight: '700' }}>
            {mode === 'login' ? 'Welcome Back' : 'Get Started with Human BPO'}
          </h2>
          <p className="text-muted">
            {mode === 'login' ? 'Login to manage your business campaigns' : 'Create an account for your business'}
          </p>
        </div>

        {error && (
          <div role="alert" style={{
            padding: '12px',
            background: '#fee2e2',
            color: '#dc2626',
            borderRadius: '8px',
            fontSize: '14px',
            marginBottom: '20px'
          }}>
            {error}
          </div>
        )}

        <form onSubmit={handleAuth}>
          {mode === 'signup' && (
            <div className="input-group">
              <label className="input-label">Company Name</label>
              <div style={{ position: 'relative' }}>
                <Building2 size={18} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--slate-400)' }} />
                <input 
                  className="input-field" 
                  style={{ paddingLeft: '40px' }}
                  placeholder="Acme Corp"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  required
                />
              </div>
            </div>
          )}

          <div className="input-group">
            <label className="input-label">Email Address</label>
            <div style={{ position: 'relative' }}>
              <Mail size={18} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--slate-400)' }} />
              <input 
                className="input-field" 
                style={{ paddingLeft: '40px' }}
                placeholder="name@company.com"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="input-group">
            <label className="input-label">Password</label>
            <div style={{ position: 'relative' }}>
              <Lock size={18} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--slate-400)' }} />
              <input 
                className="input-field" 
                style={{ paddingLeft: '40px', paddingRight: '44px' }}
                placeholder="••••••••"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={mode === 'signup' ? 8 : undefined}
              />
              <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? 'Hide password' : 'Show password'} style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--slate-400)', display: 'flex' }}>
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            {mode === 'signup' && (
              <div style={{ marginTop: '10px', display: 'grid', gap: '6px' }}>
                {PASSWORD_RULES.map((r) => {
                  const ok = r.test(password);
                  return (
                    <div key={r.label} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: ok ? '#16a34a' : 'var(--slate-400)' }}>
                      <span style={{
                        width: 16, height: 16, borderRadius: '50%', flexShrink: 0,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        background: ok ? '#16a34a' : 'var(--slate-200)', color: '#fff'
                      }}>
                        <Check size={11} strokeWidth={3} />
                      </span>
                      {r.label}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <button className="btn btn-primary" style={{ width: '100%', marginTop: '8px', height: '48px' }} disabled={loading}>
            {loading ? 'Processing...' : (mode === 'login' ? 'Login' : 'Create Account')}
          </button>
        </form>

        <p style={{ textAlign: 'center', marginTop: '24px', fontSize: '14px' }} className="text-muted">
          {mode === 'login' ? "Don't have an account? " : "Already have an account? "}
          <Link 
            to={mode === 'login' ? '/signup' : '/login'} 
            style={{ color: 'var(--color-secondary)', fontWeight: '600', textDecoration: 'none' }}
          >
            {mode === 'login' ? 'Sign up' : 'Login'}
          </Link>
        </p>

        <NovantixCredit style={{ marginTop: '24px' }} />
      </div>
    </div>
  );
};

export default Auth;
