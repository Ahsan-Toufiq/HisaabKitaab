import type { User } from './api';

export const paths = {
  dashboard: '/dashboard', ledger: '/ledgers', billing: '/billing',
  properties: '/properties', accounts: '/access', audit: '/logs',
} as const;
export type Tab = keyof typeof paths;
export const ownerPath = '/ledgers/owner';
export const rulesPath = '/billing/rules';
export const workspaceRoutes = [...Object.values(paths), ownerPath, rulesPath];
export const clean = (path: string) => path.replace(/\.html$/, '').replace(/\/$/, '') || '/';

export function section(path: string): Tab | undefined {
  if (path === ownerPath) return 'ledger';
  if (path === rulesPath) return 'billing';
  return (Object.keys(paths) as Tab[]).find(tab => paths[tab] === path);
}

export function allowed(user: User, tab: Tab) {
  if (user.role === 'platform') return tab === 'accounts';
  if (user.role === 'resident') return tab === 'dashboard' || tab === 'ledger';
  return user.role === 'admin' || (tab !== 'accounts' && tab !== 'audit');
}

export function statementPath(lease: string, month: string) {
  return paths.ledger + '?' + new URLSearchParams({lease, month});
}

export function statementSelection(route: string) {
  const [path, query] = route.split('?');
  if (clean(path) !== paths.ledger) return;
  const params = new URLSearchParams(query);
  const lease = params.get('lease'), month = params.get('month');
  if (lease && /^[a-zA-Z0-9_-]{1,80}$/.test(lease) && month && /^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) {
    return {lease, month};
  }
}

function canonical(route: string) {
  const path = clean(route.split('?')[0]);
  if (!section(path)) return;
  const selection = statementSelection(route);
  return selection ? statementPath(selection.lease, selection.month) : path;
}

export function destination(user: User, route: string) {
  if (user.role === 'platform') return clean(route) === '/admin/requests' ? '/admin/requests' : '/admin';
  const target = canonical(route);
  if (!target) return paths.dashboard;
  const path = target.split('?')[0], tab = section(path)!;
  if (!allowed(user, tab)) return paths.dashboard;
  if (path === ownerPath && user.role !== 'admin' && !(user.role === 'manager' && user.permissions.includes('ownerLedger'))) return paths.ledger;
  const selection = statementSelection(target);
  if (selection && user.role === 'resident' && selection.lease !== user.lease_id) return paths.ledger;
  return target;
}

export function returnPath(search: string) {
  const target = new URLSearchParams(search).get('next');
  return target === '/admin/requests' ? target : target ? canonical(target) : undefined;
}
