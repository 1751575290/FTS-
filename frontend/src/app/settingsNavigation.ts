import type { User } from '../api/types';
import { canManageUsers, canReadAudit } from '../features/admin/adminTypes';
import { hasModule } from '../features/auth/session';

export const settingsPages = [
  { path: '/templates', label: '标准模板库', allowed: (user: User) => hasModule(user, 'imports') },
  { path: '/data-management', label: '数据管理', allowed: (user: User) => hasModule(user, 'imports') },
  { path: '/master', label: '09 公共字段与规则', allowed: (user: User) => hasModule(user, 'master') },
  { path: '/admin', label: '用户与权限', allowed: canManageUsers },
  { path: '/audit', label: '操作审计', allowed: canReadAudit },
];

export function matchSettingsPage(pathname: string) {
  return settingsPages.find(({ path }) => pathname === path || pathname.startsWith(`${path}/`));
}

export function firstSettingsPath(user: User) {
  return settingsPages.find((page) => page.allowed(user))?.path;
}
