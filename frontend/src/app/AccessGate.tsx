import { Result } from 'antd';
import { useUser } from '../features/auth/session';
import { canManageUsers, canReadAudit } from '../features/admin/adminTypes';
export function AccessGate({ kind, children }: { kind: 'users' | 'audit'; children: React.ReactNode }) {
  const user = useUser();
  return (kind === 'users' ? canManageUsers(user) : canReadAudit(user)) ? (
    <>{children}</>
  ) : (
    <Result status="403" title="当前角色或授权范围不允许访问" />
  );
}
