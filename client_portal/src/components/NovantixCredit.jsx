import React, { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '../services/firebase';

/**
 * "Designed & Developed by Novantix" credit line.
 *
 * Reads the developer-controlled config from Firestore (`app_config/branding`)
 * with a hardcoded fallback, so the developer can toggle/edit it centrally.
 * If the developer disables it (`enabled: false`), nothing renders.
 */
const DEFAULTS = {
  enabled: true,
  credit: 'Designed and Developed by',
  company: 'Novantix Innovation Technologies Pvt Ltd',
  website: 'novantixtech.com',
  websiteUrl: 'https://novantixtech.com',
};

const NovantixCredit = ({ style = {}, align = 'center' }) => {
  const [cfg, setCfg] = useState(DEFAULTS);

  useEffect(() => {
    return onSnapshot(
      doc(db, 'app_config', 'branding'),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data();
        // Per-surface override (client portal) merged over the global defaults;
        // any blank surface field inherits from global.
        const o = (d.surfaces && d.surfaces.clientPortal) || {};
        const pick = (field) =>
          (o[field] || '').trim() || (d[field] || '').trim() || DEFAULTS[field];
        setCfg({
          enabled: d.enabled !== false && o.enabled !== false,
          credit: pick('credit'),
          company: pick('company'),
          website: pick('website'),
          websiteUrl: pick('websiteUrl'),
        });
      },
      () => {
        /* keep defaults on error */
      },
    );
  }, []);

  if (!cfg.enabled) return null;

  return (
    <div
      style={{
        textAlign: align,
        fontSize: '12px',
        color: 'var(--slate-400)',
        lineHeight: 1.5,
        ...style,
      }}
    >
      <div>{cfg.credit}</div>
      <div style={{ fontWeight: 600, color: 'var(--slate-500)' }}>{cfg.company}</div>
      <a
        href={cfg.websiteUrl}
        target="_blank"
        rel="noopener noreferrer"
        style={{ color: 'var(--color-primary)', fontWeight: 600, textDecoration: 'none' }}
      >
        {cfg.website}
      </a>
    </div>
  );
};

export default NovantixCredit;
