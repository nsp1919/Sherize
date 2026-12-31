import React, { useEffect, useState } from 'react';
import {
  doc,
  onSnapshot,
  setDoc,
  serverTimestamp,
  collection,
  query,
  where,
  getDocs,
  updateDoc,
  getCountFromServer,
} from 'firebase/firestore';
import {
  Terminal,
  Copyright,
  UserPlus,
  UserCog,
  Wrench,
  Wallet,
  LogOut,
  ExternalLink,
  BarChart3,
  SlidersHorizontal,
} from 'lucide-react';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '../services/firebase';
import { useAuth } from '../context/AuthContext';
import {
  BRANDING_DEFAULTS,
  BRANDING_SURFACES,
  CREATABLE_ADMIN_ROLES,
  PRODUCTION_PORTALS,
  ROLES,
} from '../config';
import Analytics from '../components/Analytics';

const createAdminUser = httpsCallable(functions, 'createAdminUser');

// Build the editable form for a surface: 'global' shows the top-level values;
// other surfaces show their stored overrides (blank = inherit from global).
function formForSurface(key, globalCfg, surfacesMap) {
  if (key === 'global') {
    return {
      enabled: globalCfg.enabled,
      credit: globalCfg.credit,
      company: globalCfg.company,
      website: globalCfg.website,
      websiteUrl: globalCfg.websiteUrl,
    };
  }
  const o = surfacesMap[key] || {};
  return {
    enabled: typeof o.enabled === 'boolean' ? o.enabled : globalCfg.enabled,
    credit: o.credit || '',
    company: o.company || '',
    website: o.website || '',
    websiteUrl: o.websiteUrl || '',
  };
}

export default function Console() {
  const { user, logout } = useAuth();

  const [tab, setTab] = useState('analytics');

  const [branding, setBranding] = useState(BRANDING_DEFAULTS);
  const [surfaces, setSurfaces] = useState({});
  const [surface, setSurface] = useState('global');
  const [form, setForm] = useState(BRANDING_DEFAULTS);
  const [seeded, setSeeded] = useState(false);
  const [savingCredit, setSavingCredit] = useState(false);

  const [maintenance, setMaintenance] = useState(false);

  const [roleEmail, setRoleEmail] = useState('');
  const [selectedRole, setSelectedRole] = useState('worker');
  const [savingRole, setSavingRole] = useState(false);

  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminRole, setAdminRole] = useState('admin');
  const [creatingAdmin, setCreatingAdmin] = useState(false);

  const [earningsCount, setEarningsCount] = useState(null);
  const [pendingWithdrawals, setPendingWithdrawals] = useState(null);

  const [toast, setToast] = useState(null);
  const notify = (msg, ok = true) => {
    setToast({ msg, ok });
    setTimeout(() => setToast(null), 3200);
  };

  // ── Branding config (live) ──────────────────────────────────
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'app_config', 'branding'),
      (snap) => {
        const d = snap.data() || {};
        const merged = {
          enabled: d.enabled !== false,
          locked: d.locked !== false,
          credit: (d.credit || '').trim() || BRANDING_DEFAULTS.credit,
          company: (d.company || '').trim() || BRANDING_DEFAULTS.company,
          website: (d.website || '').trim() || BRANDING_DEFAULTS.website,
          websiteUrl:
            (d.websiteUrl || '').trim() || BRANDING_DEFAULTS.websiteUrl,
        };
        const surfacesMap = d.surfaces || {};
        setBranding(merged);
        setSurfaces(surfacesMap);
        setSeeded((prev) => {
          if (!prev) setForm(formForSurface('global', merged, surfacesMap));
          return true;
        });
      },
      (err) => notify('Config read error: ' + (err.code || err.message), false),
    );
    return unsub;
  }, []);

  // ── Maintenance flag (live) ─────────────────────────────────
  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'platform_settings', 'main'), (snap) => {
      setMaintenance(snap.data()?.maintenanceMode === true);
    });
    return unsub;
  }, []);

  // ── Platform counts ─────────────────────────────────────────
  useEffect(() => {
    (async () => {
      try {
        const e = await getCountFromServer(collection(db, 'platform_earnings'));
        setEarningsCount(e.data().count);
      } catch {
        /* ignore */
      }
      try {
        const w = await getCountFromServer(
          query(
            collection(db, 'withdraw_requests'),
            where('status', '==', 'pending'),
          ),
        );
        setPendingWithdrawals(w.data().count);
      } catch {
        /* ignore */
      }
    })();
  }, []);

  const updateBranding = async (patch) => {
    try {
      await setDoc(
        doc(db, 'app_config', 'branding'),
        { ...patch, updatedAt: serverTimestamp() },
        { merge: true },
      );
      notify('Saved');
    } catch (e) {
      notify('Save failed: ' + (e.code || e.message), false);
    }
  };

  const saveCredit = async () => {
    setSavingCredit(true);
    const fields = {
      credit: form.credit.trim(),
      company: form.company.trim(),
      website: form.website.trim(),
      websiteUrl: form.websiteUrl.trim(),
    };
    if (surface === 'global') {
      await updateBranding(fields);
    } else {
      await updateBranding({ surfaces: { [surface]: fields } });
    }
    setSavingCredit(false);
  };

  // Switch to a surface and load its current values into the form.
  const changeSurface = (key) => {
    setSurface(key);
    setForm(formForSurface(key, branding, surfaces));
  };

  // Show/hide the credit for the selected surface (global writes top-level).
  const setSurfaceEnabled = async (v) => {
    setForm((f) => ({ ...f, enabled: v }));
    if (surface === 'global') {
      await updateBranding({ enabled: v });
    } else {
      await updateBranding({ surfaces: { [surface]: { enabled: v } } });
    }
  };

  const applyRole = async () => {
    const email = roleEmail.trim();
    if (!email) return notify('Enter a user email', false);
    setSavingRole(true);
    try {
      const res = await getDocs(
        query(collection(db, 'users'), where('email', '==', email)),
      );
      if (res.empty) {
        notify('No user found with that email', false);
      } else {
        await updateDoc(res.docs[0].ref, {
          role: selectedRole,
          roles: [selectedRole],
          updatedAt: serverTimestamp(),
        });
        notify(`Role set to ${selectedRole === 'worker' ? 'employee' : selectedRole}`);
        setRoleEmail('');
      }
    } catch (e) {
      notify('Failed: ' + (e.code || e.message), false);
    } finally {
      setSavingRole(false);
    }
  };

  const setMaint = async (val) => {
    try {
      await setDoc(
        doc(db, 'platform_settings', 'main'),
        { maintenanceMode: val },
        { merge: true },
      );
      notify(val ? 'Maintenance mode ON' : 'Maintenance mode OFF');
    } catch (e) {
      notify('Failed: ' + (e.code || e.message), false);
    }
  };

  const createAdmin = async () => {
    const fullName = adminName.trim();
    const email = adminEmail.trim().toLowerCase();
    if (!fullName || !email || !adminPassword) {
      return notify('Enter name, email, and password', false);
    }
    if (adminPassword.length < 6) {
      return notify('Password must be at least 6 characters', false);
    }
    if (
      adminRole === 'super_admin' &&
      !window.confirm(`Create super admin account for ${email}?`)
    ) {
      return;
    }

    setCreatingAdmin(true);
    try {
      await createAdminUser({
        fullName,
        email,
        password: adminPassword,
        roles: [adminRole],
      });
      notify(`${adminRole === 'super_admin' ? 'Super admin' : 'Admin'} account created`);
      setAdminName('');
      setAdminEmail('');
      setAdminPassword('');
      setAdminRole('admin');
    } catch (e) {
      notify('Create failed: ' + (e.message || e.code || 'Unknown error'), false);
    } finally {
      setCreatingAdmin(false);
    }
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <Terminal size={20} />
          <span>Developer Console</span>
        </div>
        <div className="topbar-right">
          <span className="muted small">{user?.email}</span>
          <button className="btn ghost" onClick={logout}>
            <LogOut size={16} /> Logout
          </button>
        </div>
      </header>

      <nav className="tabs">
        <button
          className={`tab ${tab === 'analytics' ? 'active' : ''}`}
          onClick={() => setTab('analytics')}
        >
          <BarChart3 size={16} /> Analytics
        </button>
        <button
          className={`tab ${tab === 'controls' ? 'active' : ''}`}
          onClick={() => setTab('controls')}
        >
          <SlidersHorizontal size={16} /> Controls
        </button>
      </nav>

      {tab === 'analytics' && <Analytics />}

      {tab === 'controls' && (
      <main className="grid">
        {/* Credit / branding */}
        <section className="card">
          <h2>
            <Copyright size={18} /> Credit / Branding
          </h2>

          {/* Surface selector */}
          <div className="switch-row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {BRANDING_SURFACES.map((s) => (
              <button
                key={s.key}
                type="button"
                className={`btn ${surface === s.key ? 'primary' : 'ghost'}`}
                style={{ padding: '6px 12px', fontSize: 13 }}
                onClick={() => changeSurface(s.key)}
              >
                {s.label}
              </button>
            ))}
          </div>
          <div className="muted small" style={{ margin: '4px 0 10px' }}>
            {surface === 'global'
              ? 'Global default — applies everywhere unless a surface overrides it.'
              : 'Overrides the global credit for this surface. Leave a field blank to inherit the global value.'}
          </div>

          <Switch
            label={surface === 'global' ? 'Show credit in apps' : 'Show credit on this surface'}
            checked={form.enabled}
            onChange={setSurfaceEnabled}
          />
          {surface === 'global' && (
            <Switch
              label="Lock (block other roles from changing)"
              checked={branding.locked}
              onChange={(v) => updateBranding({ locked: v })}
            />
          )}
          <Field
            label="Line 1 (credit)"
            value={form.credit}
            placeholder={surface === 'global' ? '' : branding.credit}
            onChange={(v) => setForm((f) => ({ ...f, credit: v }))}
          />
          <Field
            label="Line 2 (company)"
            value={form.company}
            placeholder={surface === 'global' ? '' : branding.company}
            onChange={(v) => setForm((f) => ({ ...f, company: v }))}
          />
          <Field
            label="Website label"
            value={form.website}
            placeholder={surface === 'global' ? '' : branding.website}
            onChange={(v) => setForm((f) => ({ ...f, website: v }))}
          />
          <Field
            label="Website URL"
            value={form.websiteUrl}
            placeholder={surface === 'global' ? '' : branding.websiteUrl}
            onChange={(v) => setForm((f) => ({ ...f, websiteUrl: v }))}
          />
          <button
            className="btn primary block"
            onClick={saveCredit}
            disabled={savingCredit}
          >
            {savingCredit ? 'Saving…' : 'Save credit'}
          </button>

          <div className="preview">
            <div className="muted small">
              Live preview — {BRANDING_SURFACES.find((s) => s.key === surface)?.label}
            </div>
            {form.enabled ? (
              <div className="credit-preview">
                <div>{form.credit || branding.credit}</div>
                <div style={{ fontWeight: 600 }}>{form.company || branding.company}</div>
                <a
                  href={form.websiteUrl || branding.websiteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {form.website || branding.website}
                </a>
              </div>
            ) : (
              <div className="muted small">Credit is hidden on this surface</div>
            )}
          </div>
        </section>

        {/* Roles */}
        <section className="card">
          <h2>
            <UserPlus size={18} /> Create Admin
          </h2>
          <Field label="Full name" value={adminName} onChange={setAdminName} />
          <Field
            label="Email"
            type="email"
            value={adminEmail}
            onChange={setAdminEmail}
          />
          <Field
            label="Temporary password"
            type="password"
            value={adminPassword}
            onChange={setAdminPassword}
          />
          <label className="field">
            <span>Role</span>
            <select value={adminRole} onChange={(e) => setAdminRole(e.target.value)}>
              {CREATABLE_ADMIN_ROLES.map((role) => (
                <option key={role} value={role}>{role}</option>
              ))}
            </select>
          </label>
          <button
            className="btn primary block"
            onClick={createAdmin}
            disabled={creatingAdmin}
          >
            {creatingAdmin ? 'Creating…' : 'Create account'}
          </button>
        </section>

        {/* Roles */}
        <section className="card">
          <h2>
            <UserCog size={18} /> Role Management
          </h2>
          <Field
            label="User email"
            value={roleEmail}
            onChange={setRoleEmail}
          />
          <label className="field">
            <span>Role</span>
            <select
              value={selectedRole}
              onChange={(e) => setSelectedRole(e.target.value)}
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r === 'worker' ? 'employee' : r}
                </option>
              ))}
            </select>
          </label>
          <button
            className="btn primary block"
            onClick={applyRole}
            disabled={savingRole}
          >
            {savingRole ? 'Applying…' : 'Apply role'}
          </button>
        </section>

        {/* Maintenance */}
        <section className="card">
          <h2>
            <Wrench size={18} /> Maintenance Mode
          </h2>
          <Switch
            label="Employee app maintenance mode"
            checked={maintenance}
            onChange={setMaint}
          />
          <div className="muted small">
            Client, team-leader, and admin portals remain available.
          </div>
        </section>

        {/* Overview */}
        <section className="card">
          <h2>
            <Wallet size={18} /> Platform Overview
          </h2>
          <div className="stats">
            <Stat label="Earnings records" value={earningsCount} />
            <Stat label="Pending withdrawals" value={pendingWithdrawals} />
          </div>
          <div className="portal-links">
            {PRODUCTION_PORTALS.map((portal) => (
              <a
                key={portal.url}
                className="btn ghost block"
                href={portal.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink size={16} /> {portal.label}
              </a>
            ))}
          </div>
        </section>
      </main>
      )}

      {toast && (
        <div className={`toast ${toast.ok ? 'ok' : 'err'}`}>{toast.msg}</div>
      )}
    </div>
  );
}

function Field({ label, value, onChange, placeholder, type = 'text' }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type={type}
        value={value}
        placeholder={placeholder || ''}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

function Switch({ label, checked, onChange }) {
  return (
    <div className="switch-row">
      <span>{label}</span>
      <button
        type="button"
        className={`switch ${checked ? 'on' : ''}`}
        onClick={() => onChange(!checked)}
        aria-pressed={checked}
      >
        <span className="knob" />
      </button>
    </div>
  );
}

function Stat({ label, value }) {
  return (
    <div className="stat">
      <div className="stat-value">{value ?? '…'}</div>
      <div className="muted small">{label}</div>
    </div>
  );
}
