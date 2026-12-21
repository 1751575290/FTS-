import { expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router-dom';
import { renderApp, testUser } from '../test/render';
import { AppShell } from './AppShell';

function Location() {
  const location = useLocation();
  return (
    <output aria-label="页面地址">
      {location.pathname}
      {location.search}
    </output>
  );
}
it('navigates through the sidebar without a duplicate open-page tab bar', async () => {
  renderApp(
    <Routes>
      <Route element={<AppShell />}>
        <Route path="*" element={<Location />} />
      </Route>
    </Routes>,
    { ...testUser, modules: [...testUser.modules, 'tax'] },
    '/revenue?tab=data',
  );
  await userEvent.click(
    within(screen.getByRole('navigation', { name: '主导航' })).getByRole('link', { name: '税务管理' }),
  );
  expect(screen.getByLabelText('页面地址')).toHaveTextContent('/tax');
  expect(screen.queryByRole('navigation', { name: '已打开页面' })).not.toBeInTheDocument();
  await userEvent.click(
    within(screen.getByRole('navigation', { name: '主导航' })).getByRole('link', {
      name: '收入、成本、毛利',
    }),
  );
  expect(screen.getByLabelText('页面地址')).toHaveTextContent('/revenue');
});
it('shows the current view and tax topic in an actionable breadcrumb', async () => {
  renderApp(
    <Routes>
      <Route element={<AppShell />}>
        <Route path="*" element={<Location />} />
      </Route>
    </Routes>,
    { ...testUser, modules: ['tax'] },
    '/tax?tab=data&section=burden&report=advertising',
  );
  const breadcrumb = screen.getByRole('navigation', { name: '当前位置' });
  expect(within(breadcrumb).getByText('数据明细')).toBeInTheDocument();
  expect(within(breadcrumb).getByText('税负监控')).toBeInTheDocument();
  await userEvent.click(within(breadcrumb).getByRole('link', { name: '税务管理' }));
  expect(screen.getByLabelText('页面地址').textContent).toBe(
    '/tax?tab=data&section=burden&report=advertising',
  );
});
