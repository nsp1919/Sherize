import { useEffect, useState } from 'react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { Download, Save, RefreshCw } from 'lucide-react';
import { db } from '../services/firebase';

const defaults = { enabled: false, latestBuild: 0, minimumBuild: 0, message: '' };

export default function AndroidUpdateSettings() {
  const [policy, setPolicy] = useState(defaults);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');

  useEffect(() => onSnapshot(doc(db, 'app_config', 'android_update'), snapshot => {
    setPolicy({ ...defaults, ...snapshot.data() });
    setLoadError('');
    setLoading(false);
  }, () => {
    setLoadError('Could not load Android update settings. Check your connection and permissions.');
    setLoading(false);
  }), [retry]);

  const update = (key, value) => {
    setPolicy(previous => ({ ...previous, [key]: value }));
    setStatus('');
  };

  const save = async event => {
    event.preventDefault();
    const latestBuild = Number(policy.latestBuild);
    const minimumBuild = Number(policy.minimumBuild);
    if (policy.latestBuild === '' || policy.minimumBuild === '' ||
        !Number.isInteger(latestBuild) || !Number.isInteger(minimumBuild) ||
        minimumBuild < 0 || latestBuild < 0 || latestBuild > 2100000000 ||
        minimumBuild > latestBuild || (policy.enabled && latestBuild === 0)) {
      setStatus('Enter whole build numbers. Minimum cannot exceed latest; enabled updates need a latest build greater than zero.');
      return;
    }
    if (policy.enabled && minimumBuild > 0 && !window.confirm(
      `Require build ${minimumBuild} or newer? Older supported apps will be blocked. Continue only after this update is available in Google Play to all intended users.`
    )) return;
    setSaving(true);
    setStatus('');
    try {
      await setDoc(doc(db, 'app_config', 'android_update'), {
        enabled: policy.enabled === true, latestBuild, minimumBuild, message: policy.message.trim(),
      });
      setStatus('Android update settings saved.');
    } catch {
      setStatus('Could not save Android update settings. Check your connection, role and deployed Firestore rules.');
    } finally {
      setSaving(false);
    }
  };

  return <section aria-labelledby="android-update-heading" style={{ maxWidth: 820, marginTop: 32, paddingTop: 24, borderTop: '1px solid var(--border-color)' }}>
    <h3 id="android-update-heading" className="flex items-center gap-2 mb-6"><Download size={20} /> Android App Updates</h3>
    {loading ? <p role="status">Loading update settings...</p> : loadError ? <div role="alert">
      <p>{loadError}</p>
      <button type="button" className="btn btn-secondary" onClick={() => { setLoading(true); setRetry(previous => previous + 1); }}>
        <RefreshCw size={16} /> Retry
      </button>
    </div> : <form onSubmit={save} aria-label="Android app updates">
      <fieldset disabled={saving} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <label className="flex items-center gap-2 mb-6">
          <input type="checkbox" checked={policy.enabled === true} onChange={event => update('enabled', event.target.checked)} />
          Update prompts enabled
        </label>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 24 }}>
          <div className="input-group">
            <label className="input-label" htmlFor="android-latest-build">Latest available build</label>
            <input id="android-latest-build" className="input-field" type="number" min={policy.enabled ? 1 : 0} max="2100000000" step="1" required
              value={policy.latestBuild} onChange={event => update('latestBuild', event.target.value)} />
          </div>
          <div className="input-group">
            <label className="input-label" htmlFor="android-minimum-build">Minimum required build</label>
            <input id="android-minimum-build" className="input-field" type="number" min="0" max={policy.latestBuild || 0} step="1" required
              value={policy.minimumBuild} onChange={event => update('minimumBuild', event.target.value)} />
          </div>
        </div>
        <div className="input-group">
          <label className="input-label" htmlFor="android-update-message">Update message (optional)</label>
          <textarea id="android-update-message" className="input-field" rows="3" maxLength="300"
            value={policy.message} onChange={event => update('message', event.target.value)} />
        </div>
        <button className="btn btn-primary" type="submit"><Save size={18} /> {saving ? 'Saving...' : 'Save Android Updates'}</button>
      </fieldset>
      <p role="status" style={{ marginTop: 12 }}>{status}</p>
    </form>}
  </section>;
}