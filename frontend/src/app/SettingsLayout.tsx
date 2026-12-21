import { Suspense } from 'react';
import { Outlet } from 'react-router-dom';
import { LoadingState } from '../components/States';

export function SettingsLayout() {
  return (
    <section aria-label="系统设置">
      <Suspense fallback={<LoadingState />}>
        <Outlet />
      </Suspense>
    </section>
  );
}
