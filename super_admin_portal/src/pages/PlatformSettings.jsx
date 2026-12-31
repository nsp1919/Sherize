import React, { useState, useEffect } from 'react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../services/firebase';
import { Settings, Save, AlertCircle, CheckCircle, Loader } from 'lucide-react';
import AndroidUpdateSettings from '../components/AndroidUpdateSettings';

const DEFAULT_SETTINGS = {
  minWithdrawalAmount: 100,
  platformCommission: 10,
  maxTaskPayout: 500,
  maintenanceMode: false,
  earningsSystemEnabled: true,
  clientPaymentsVisible: true,
  announcement: '',
};

const PlatformSettings = () => {
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState({ text: '', type: '' });

  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'platform_settings', 'main'),
      (docSnap) => {
        if (docSnap.exists()) {
          // Merge so any new default keys are preserved
          setSettings({ ...DEFAULT_SETTINGS, ...docSnap.data() });
        } else {
          // Document doesn't exist yet — use defaults (will be created on first Save)
          setSettings(DEFAULT_SETTINGS);
        }
        setLoading(false);
        setLoadError('');
      },
      (err) => {
        console.error('PlatformSettings load error:', err);
        if (err.code === 'permission-denied' || err.message?.includes('permissions')) {
          setLoadError(
            'Permission denied reading platform_settings. Make sure your Firestore security rules allow super_admin to read the platform_settings collection.'
          );
        } else {
          setLoadError(`Failed to load settings: ${err.message}`);
        }
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setSaveMessage({ text: '', type: '' });
    try {
      await setDoc(doc(db, 'platform_settings', 'main'), settings, { merge: true });
      setSaveMessage({ text: 'Settings saved successfully.', type: 'success' });
      setTimeout(() => setSaveMessage({ text: '', type: '' }), 4000);
    } catch (err) {
      console.error(err);
      if (err.code === 'permission-denied' || err.message?.includes('permissions')) {
        setSaveMessage({
          text: 'Permission denied. Check Firestore rules — super_admin must have write access to platform_settings.',
          type: 'error',
        });
      } else {
        setSaveMessage({ text: `Error saving: ${err.message}`, type: 'error' });
      }
    } finally {
      setSaving(false);
    }
  };

  const update = (key, value) => setSettings(prev => ({ ...prev, [key]: value }));

  if (loading) {
    return (
      <div className="flex items-center justify-center" style={{ height: '300px' }}>
        <div className="spinner-large loading-spinner"></div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="animate-fade-in">
        <div className="mb-6">
          <h1 className="mb-2">Platform Settings</h1>
          <p>Manage global configuration, payouts, and system states.</p>
        </div>
        <div className="glass-panel" style={{
          padding: '24px', display: 'flex', alignItems: 'flex-start', gap: '12px',
          color: 'var(--danger)', fontSize: '14px'
        }}>
          <AlertCircle size={20} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>Could not load platform settings</strong>
            <div style={{ marginTop: '4px', fontSize: '13px', opacity: 0.8 }}>{loadError}</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="animate-fade-in">
      <div className="mb-6">
        <h1 className="mb-2">Platform Settings</h1>
        <p>Manage global configuration, payouts, and system states.</p>
      </div>

      <form onSubmit={handleSave} className="glass-panel" style={{ padding: '32px', maxWidth: '820px' }}>

        {/* ── Financial ── */}
        <h3 className="mb-6 pb-4 flex items-center gap-2" style={{ borderBottom: '1px solid var(--border-color)' }}>
          <Settings color="var(--accent-primary)" size={20} /> Financial Configuration
        </h3>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px', marginBottom: '32px' }}>
          <div className="input-group" style={{ margin: 0 }}>
            <label className="input-label">Minimum Withdrawal Amount (₹)</label>
            <input
              type="number" min="0" className="input-field"
              value={settings.minWithdrawalAmount}
              onChange={e => update('minWithdrawalAmount', parseInt(e.target.value) || 0)}
            />
          </div>
          <div className="input-group" style={{ margin: 0 }}>
            <label className="input-label">Platform Commission (%)</label>
            <input
              type="number" min="0" max="100" className="input-field"
              value={settings.platformCommission}
              onChange={e => update('platformCommission', parseInt(e.target.value) || 0)}
            />
          </div>
          <div className="input-group" style={{ margin: 0 }}>
            <label className="input-label">Maximum Task Payout (₹)</label>
            <input
              type="number" min="1" className="input-field"
              value={settings.maxTaskPayout}
              onChange={e => update('maxTaskPayout', parseInt(e.target.value) || 0)}
            />
          </div>
        </div>

        {/* ── System Status ── */}
        <h3 className="mb-6 pb-4 flex items-center gap-2 mt-8" style={{ borderBottom: '1px solid var(--border-color)' }}>
          <AlertCircle color="var(--warning)" size={20} /> System Status
        </h3>

        <div className="input-group mb-6">
          <label
            className="flex items-center justify-between"
            style={{ cursor: 'pointer', padding: '16px', borderRadius: '12px', background: 'var(--fill-subtle)' }}
          >
            <div>
              <div style={{ color: 'var(--text-primary)', fontSize: '15px', fontWeight: 500 }}>
                Employee Earnings System
              </div>
              <div style={{ color: 'var(--text-secondary)', fontSize: '13px', marginTop: '4px' }}>
                When ON, employees see per-lead amounts, wallet balance and the Earnings tab. Turn OFF to hide all
                earnings from employees (e.g. when paying by cash). Backend accrual keeps running, so turning it back
                ON restores everything with history intact.
              </div>
            </div>
            <label className="toggle-switch" style={{ flexShrink: 0, marginLeft: '16px' }}>
              <input
                type="checkbox"
                checked={settings.earningsSystemEnabled !== false}
                onChange={e => update('earningsSystemEnabled', e.target.checked)}
              />
              <span className="toggle-slider"></span>
            </label>
          </label>
        </div>

        <div className="input-group mb-6">
          <label
            className="flex items-center justify-between"
            style={{ cursor: 'pointer', padding: '16px', borderRadius: '12px', background: 'var(--fill-subtle)' }}
          >
            <div>
              <div style={{ color: 'var(--text-primary)', fontSize: '15px', fontWeight: 500 }}>
                Client Payment Visibility
              </div>
              <div style={{ color: 'var(--text-secondary)', fontSize: '13px', marginTop: '4px' }}>
                When ON, clients see budgets, per-lead payouts, wallet balance and the Payments page. Turn OFF to hide
                all money from the client portal (closed-platform mode) — clients then see only work progress and call
                recordings. Campaigns keep working; turning it back ON restores everything.
              </div>
            </div>
            <label className="toggle-switch" style={{ flexShrink: 0, marginLeft: '16px' }}>
              <input
                type="checkbox"
                checked={settings.clientPaymentsVisible !== false}
                onChange={e => update('clientPaymentsVisible', e.target.checked)}
              />
              <span className="toggle-slider"></span>
            </label>
          </label>
        </div>

        <div className="input-group mb-6">
          <label
            className="flex items-center justify-between"
            style={{ cursor: 'pointer', padding: '16px', borderRadius: '12px', background: 'var(--fill-subtle)' }}
          >
            <div>
              <div style={{ color: 'var(--text-primary)', fontSize: '15px', fontWeight: 500 }}>
                Maintenance Mode
              </div>
              <div style={{ color: 'var(--text-secondary)', fontSize: '13px', marginTop: '4px' }}>
                Suspend all employee activities across the app. Employees will see a maintenance message.
              </div>
            </div>
            <label className="toggle-switch" style={{ flexShrink: 0, marginLeft: '16px' }}>
              <input
                type="checkbox"
                checked={!!settings.maintenanceMode}
                onChange={e => update('maintenanceMode', e.target.checked)}
              />
              <span className="toggle-slider"></span>
            </label>
          </label>
        </div>

        {/* ── Announcement ── */}
        <div className="input-group mb-8">
          <label className="input-label">Global Dashboard Announcement</label>
          <textarea
            className="input-field"
            rows="3"
            placeholder="Type an announcement to display to all employees on their dashboard…"
            value={settings.announcement || ''}
            onChange={e => update('announcement', e.target.value)}
          />
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '6px' }}>
            Leave blank to hide the announcement banner.
          </div>
        </div>

        {/* ── Footer ── */}
        <div className="flex justify-between items-center pt-6" style={{ borderTop: '1px solid var(--border-color)' }}>
          <span style={{
            fontSize: '14px',
            color: saveMessage.type === 'error' ? 'var(--danger)' : 'var(--success)',
            display: 'flex', alignItems: 'center', gap: '6px'
          }}>
            {saveMessage.text && (
              <>
                {saveMessage.type === 'error'
                  ? <AlertCircle size={16} />
                  : <CheckCircle size={16} />}
                {saveMessage.text}
              </>
            )}
          </span>
          <button type="submit" disabled={saving} className="btn btn-primary"
            style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {saving
              ? <><Loader size={16} style={{ animation: 'spin 1s linear infinite' }} /> Saving…</>
              : <><Save size={18} /> Save Configuration</>
            }
          </button>
        </div>
      </form>
      <AndroidUpdateSettings />
    </div>
  );
};

export default PlatformSettings;
