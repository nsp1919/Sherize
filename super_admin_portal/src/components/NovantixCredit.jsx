import React, { useEffect, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../services/firebase';

/**
 * "Designed & Developed by Novantix" credit line for the Super Admin portal.
 *
 * Reads the developer-controlled config from Firestore (`app_config/branding`),
 * applying the per-surface override `surfaces.superAdmin` over the global
 * defaults. Blank surface fields inherit from global. If disabled for this
 * surface (or globally), nothing renders.
 */
const DEFAULTS = {
  enabled: true,
  credit: 'Designed and Developed by',
  company: 'Novantix Innovation Technologies Pvt Ltd',
  website: 'novantixtech.com',
  websiteUrl: 'https://novantixtech.com',
};

const NovantixCredit = ({ style = {}, align = 'center' }) => {
  const [cfg, setCfg] = useState({ ...DEFAULTS, enabled: false }); // hidden until resolved

  useEffect(() => {
    let active = true;
    getDoc(doc(db, 'app_config', 'branding'))
      .then((snap) => {
        if (!active) return;
        const d = snap.exists() ? snap.data() : {};
        const o = (d.surfaces && d.surfaces.superAdmin) || {};
        const pick = (field) =>
          (o[field] || '').trim() || (d[field] || '').trim() || DEFAULTS[field];
        setCfg({
          enabled:
            typeof o.enabled === 'boolean' ? o.enabled : d.enabled !== false,
          credit: pick('credit'),
          company: pick('company'),
          website: pick('website'),
          websiteUrl: pick('websiteUrl'),
        });
      })
      .catch(() => setCfg((c) => ({ ...c, enabled: false })));
    return () => {
      active = false;
    };
  }, []);

  if (!cfg.enabled) return null;

  return (
    <div
      style={{
        textAlign: align,
        fontSize: '12px',
        color: 'var(--text-tertiary)',
        lineHeight: 1.5,
        ...style,
      }}
    >
      <div>{cfg.credit}</div>
      <div style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>{cfg.company}</div>
      <a
        href={cfg.websiteUrl}
        target="_blank"
        rel="noopener noreferrer"
        style={{ color: 'var(--accent-primary)', fontWeight: 600, textDecoration: 'none' }}
      >
        {cfg.website}
      </a>
    </div>
  );
};

export default NovantixCredit;
