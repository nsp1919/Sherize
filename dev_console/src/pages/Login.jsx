import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Terminal, Mail, Lock, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function Login() {
  const { login, resetPassword } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setLoading(true);
    const err = await login(email, password);
    setLoading(false);
    if (err) setError(err);
    else navigate('/', { replace: true });
  };

  const forgotPassword = async () => {
    setError('');
    setMessage('');
    if (!email.trim()) {
      setError('Enter your developer email first.');
      return;
    }
    setLoading(true);
    const err = await resetPassword(email);
    setLoading(false);
    if (err) setError(err);
    else setMessage('Password reset email sent.');
  };

  return (
    <div className="center">
      <form className="card auth" onSubmit={submit}>
        <div className="auth-head">
          <Terminal size={40} />
          <h1>Developer Console</h1>
          <p className="muted">Novantix — restricted access</p>
        </div>

        {error && <div className="banner err">{error}</div>}
        {message && <div className="banner ok">{message}</div>}

        <label className="field">
          <span>Email</span>
          <div className="input">
            <Mail size={18} />
            <input
              type="email"
              name="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoFocus
              required
            />
          </div>
        </label>

        <label className="field">
          <span>Password</span>
          <div className="input">
            <Lock size={18} />
            <input
              type={show ? 'text' : 'password'}
              name="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <button
              type="button"
              className="icon-btn"
              onClick={() => setShow((s) => !s)}
              aria-label="Toggle password"
            >
              {show ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
        </label>

        <div className="auth-actions">
          <button className="btn primary" disabled={loading}>
            {loading ? 'Please wait…' : 'Sign In'}
          </button>
          <button
            type="button"
            className="text-btn"
            onClick={forgotPassword}
            disabled={loading}
          >
            Forgot password?
          </button>
        </div>
      </form>
    </div>
  );
}
