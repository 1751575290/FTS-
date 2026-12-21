import type { User } from '../../api/types';
export interface AccountSummary extends User {
  enabled: boolean;
}
export const roleNames: Record<string, string> = {
  ADMIN: '系统管理员',
  REVIEWER: '审核发布员',
  MAINTAINER: '数据维护员',
  VIEWER: '只读查看员',
};
export const moduleNames: Record<string, string> = {
  revenue: '收入与成本',
  expense: '费用分析',
  investment: '投资与基金',
  imports: '数据导入与记录',
  master: '主数据管理',
  releases: '月度发布',
  consolidation: '合并经营',
  entities: '主体经营',
  impairment: '减值测算',
  tax: '税务管理',
  risk: 'AI 风险预警',
  admin: '用户与权限',
};
export const canManageUsers = (user: User) => user.roles.includes('ADMIN') && user.modules.includes('admin');
export const canReadAudit = (user: User) =>
  user.roles.some((role) => role === 'ADMIN' || role === 'REVIEWER') && user.modules.length > 0;
