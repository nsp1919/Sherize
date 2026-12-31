// Approved developer identities. Each user must also have the Firestore role.
export const DEVELOPER_EMAILS = [
  'nspi1919@gmail.com',
  'hellonsp1919@gmail.com',
  // Account holding role:'developer' in Firestore (per console). Both spellings
  // added because o/0 is ambiguous; only the real one + developer role passes.
  'nspv2.o@gmail.com',
  'nspv2.0@gmail.com',
];
export const DEVELOPER_ROLE = 'developer';

// Fallback credit values (mirror the Flutter AppConstants defaults).
export const BRANDING_DEFAULTS = {
  enabled: true,
  locked: true,
  credit: 'Designed and Developed by',
  company: 'Novantix Innovation Technologies Pvt Ltd',
  website: 'novantixtech.com',
  websiteUrl: 'https://novantixtech.com',
};

// Surfaces the credit can be customised for. 'global' holds the defaults;
// each other surface stores overrides under app_config/branding.surfaces.<key>
// and inherits any blank field from global.
export const BRANDING_SURFACES = [
  { key: 'global', label: 'Global default' },
  { key: 'clientPortal', label: 'Client Portal' },
  { key: 'superAdmin', label: 'Super Admin' },
  { key: 'mobile', label: 'Mobile App' },
];

export const PRODUCTION_PORTALS = [
  { label: 'Super Admin', url: 'https://admin.sherize.in/admins' },
  { label: 'Team Leader', url: 'https://teamleader.sherize.in/' },
  { label: 'Client Portal', url: 'https://client.sherize.in/' },
];

export const ROLES = [
  'worker',
  'admin',
  'super_admin',
  'task_review_admin',
  'kyc_admin',
  'support_admin',
  'payment_admin',
  'team_leader',
  'developer',
];

export const CREATABLE_ADMIN_ROLES = [
  'admin',
  'task_review_admin',
  'kyc_admin',
  'payment_admin',
  'support_admin',
  'team_leader',
  'super_admin',
];
