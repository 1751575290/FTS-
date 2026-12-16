import { expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderApp, testUser } from '../test/render';
import { AppShell } from './AppShell';
it('allows a scoped reviewer to navigate audit without exposing user management', () => {
  renderApp(<AppShell />, { ...testUser, roles: ['REVIEWER'], modules: ['expense'] });
  expect(screen.getByRole('link', { name: /操作审计/ })).toHaveAttribute('href', '/audit');
  expect(screen.queryByRole('link', { name: /用户与权限/ })).not.toBeInTheDocument();
});
it('does not treat an admin module grant as an admin role', () => {
  renderApp(<AppShell />, { ...testUser, roles: ['VIEWER'], modules: ['admin', 'expense'] });
  expect(screen.queryByRole('link', { name: /用户与权限/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /操作审计/ })).not.toBeInTheDocument();
});
