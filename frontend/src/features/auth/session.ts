import { createContext, useContext } from 'react';
import type { User } from '../../api/types';
export const SessionContext = createContext<User | null>(null);
export function useUser() {
  const user = useContext(SessionContext);
  if (!user) throw new Error('缺少登录会话');
  return user;
}
export function canWrite(user: User) {
  return user.roles.includes('ADMIN') || user.roles.includes('MAINTAINER');
}
export function hasModule(user: User, module: string) {
  return user.modules.includes(module);
}
