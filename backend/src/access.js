import { HttpError } from './errors.js';

export function requireAccess(user, ability) {
  if (ability === 'platform' && user.role === 'platform') return;
  if (user.role === 'admin' && ability !== 'platform') return;
  if (user.role === 'manager' && (ability === 'read' || user.permissions.includes(ability))) return;
  if (user.role === 'resident' && ability === 'resident') return;
  throw new HttpError(403, 'Your account does not have access to this action.');
}
