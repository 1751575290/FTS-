import { expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { ModuleGate } from './ModuleGate';
import { renderApp, testUser } from '../test/render';
it('prevents an ungranted module from rendering business content', () => {
  renderApp(
    <ModuleGate module="admin">
      <div>受保护的用户管理</div>
    </ModuleGate>,
    { ...testUser, roles: ['VIEWER'] },
  );
  expect(screen.queryByText('受保护的用户管理')).not.toBeInTheDocument();
  expect(screen.getByText('未取得模块访问权限')).toBeInTheDocument();
});
it('requires explicit module grants for administrators as well', () => {
  renderApp(
    <ModuleGate module="admin">
      <div>受保护的用户管理</div>
    </ModuleGate>,
    { ...testUser, roles: ['ADMIN'], modules: ['master'] },
  );
  expect(screen.queryByText('受保护的用户管理')).not.toBeInTheDocument();
});
