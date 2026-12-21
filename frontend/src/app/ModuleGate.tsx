import { Result } from 'antd';
import { hasModule, useUser } from '../features/auth/session';
export function ModuleGate({ module, children }: { module: string; children: React.ReactNode }) {
  return hasModule(useUser(), module) ? (
    <>{children}</>
  ) : (
    <Result status="403" title="未取得模块访问权限" subTitle="请联系管理员核对模块和公司授权。" />
  );
}
