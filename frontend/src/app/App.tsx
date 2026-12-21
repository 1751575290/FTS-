import { lazy, Suspense, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { Result } from 'antd';
import { AuthBoundary } from '../features/auth/AuthBoundary';
import { LoginPage } from '../features/auth/LoginPage';
import { hasModule, useUser } from '../features/auth/session';
import type { Template } from '../api/types';
const FinancialModule = lazy(() =>
  import('../features/analytics/FinancialModule').then((module) => ({ default: module.FinancialModule })),
);
const ReleaseWorkspace = lazy(() =>
  import('../features/releases/ReleaseWorkspace').then((module) => ({ default: module.ReleaseWorkspace })),
);
const UserWorkspace = lazy(() =>
  import('../features/admin/UserWorkspace').then((module) => ({ default: module.UserWorkspace })),
);
const AuditWorkspace = lazy(() =>
  import('../features/admin/AuditWorkspace').then((module) => ({ default: module.AuditWorkspace })),
);
import { AccessGate } from './AccessGate';
const ImportDetail = lazy(() =>
  import('../features/imports/ImportDetail').then((module) => ({ default: module.ImportDetail })),
);
const ImportList = lazy(() =>
  import('../features/imports/ImportList').then((module) => ({ default: module.ImportList })),
);
const ExportHistory = lazy(() =>
  import('../features/datasets/ExportHistory').then((module) => ({ default: module.ExportHistory })),
);
const ImportWizard = lazy(() =>
  import('../features/imports/ImportWizard').then((module) => ({ default: module.ImportWizard })),
);
const TemplateCatalog = lazy(() =>
  import('../features/imports/TemplateCatalog').then((module) => ({ default: module.TemplateCatalog })),
);
const ImportDialog = lazy(() =>
  import('../features/imports/ImportDialog').then((module) => ({ default: module.ImportDialog })),
);
import { masterTypes } from '../features/master/masterTypes';
const MasterPage = lazy(() =>
  import('../features/master/MasterPage').then((module) => ({ default: module.MasterPage })),
);
const PrototypePage = lazy(() =>
  import('../features/prototypes/PrototypePage').then((module) => ({ default: module.PrototypePage })),
);
const TaxWorkspace = lazy(() =>
  import('../features/prototypes/TaxWorkspace').then((module) => ({ default: module.TaxWorkspace })),
);
import { LoadingState } from '../components/States';
const AppShell = lazy(() => import('./AppShell').then((module) => ({ default: module.AppShell })));
import { ModuleGate } from './ModuleGate';
import { firstSettingsPath } from './settingsNavigation';
const SettingsLayout = lazy(() =>
  import('./SettingsLayout').then((module) => ({ default: module.SettingsLayout })),
);
const DataManagement = lazy(() =>
  import('../features/versions/DataManagement').then((module) => ({ default: module.DataManagement })),
);
function SettingsHome() {
  const destination = firstSettingsPath(useUser());
  return destination ? (
    <Navigate to={destination} replace />
  ) : (
    <Result status="403" title="未取得系统设置访问权限" />
  );
}
function HomeRedirect() {
  const user = useUser();
  const module = [
    'revenue',
    'expense',
    'investment',
    'tax',
    'consolidation',
    'entities',
    'impairment',
    'risk',
    'imports',
    'master',
    'releases',
  ].find((item) => hasModule(user, item));
  const destination = module
    ? ['imports', 'master'].includes(module)
      ? '/settings'
      : `/${module}`
    : firstSettingsPath(user)
      ? '/settings'
      : undefined;
  return destination ? (
    <Navigate to={destination} replace />
  ) : (
    <Result status="403" title="尚未分配业务模块" subTitle="请联系管理员配置访问权限。" />
  );
}
function ImportRoute() {
  const { id } = useParams();
  const location = useLocation();
  const [params] = useSearchParams();
  return (
    <ImportDetail
      key={id}
      batchId={id!}
      autoImportNew={location.state?.autoImportNew === true}
      initialTab={params.get('tab') === 'preview' ? 'preview' : 'issues'}
    />
  );
}
function NewImportRoute() {
  const [params] = useSearchParams();
  return (
    <ImportWizard
      key={params.toString()}
      module={params.get('module') || undefined}
      initialTemplate={params.get('templateId') || undefined}
      revisionOf={params.get('revisionOf') || undefined}
    />
  );
}
function TemplateRoute() {
  const [template, setTemplate] = useState<Template>();
  return (
    <>
      <TemplateCatalog onUseTemplate={setTemplate} />
      <Suspense fallback={<LoadingState />}>
        {template && (
          <ImportDialog
            open
            dataset={template.dataset}
            templateId={template.id}
            onClose={() => setTemplate(undefined)}
          />
        )}
      </Suspense>
    </>
  );
}
function MasterRoute() {
  const { type = 'companies' } = useParams();
  return masterTypes[type] ? (
    <MasterPage key={type} type={type} />
  ) : (
    <Result status="404" title="未找到主数据类型" />
  );
}
export function App() {
  return (
    <Suspense fallback={<LoadingState />}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<AuthBoundary />}>
          <Route element={<AppShell />}>
            <Route index element={<HomeRedirect />} />
            {['revenue', 'expense', 'investment'].map((module) => (
              <Route
                key={module}
                path={`/${module}`}
                element={
                  <ModuleGate module={module}>
                    <FinancialModule module={module} />
                  </ModuleGate>
                }
              />
            ))}
            <Route
              path="/imports"
              element={
                <ModuleGate module="imports">
                  <ImportList />
                </ModuleGate>
              }
            />
            <Route path="/exports" element={<ExportHistory />} />
            <Route
              path="/imports/new"
              element={
                <ModuleGate module="imports">
                  <NewImportRoute />
                </ModuleGate>
              }
            />
            <Route
              path="/imports/:id"
              element={
                <ModuleGate module="imports">
                  <ImportRoute />
                </ModuleGate>
              }
            />
            <Route element={<SettingsLayout />}>
              <Route
                path="/data-management"
                element={
                  <ModuleGate module="imports">
                    <DataManagement />
                  </ModuleGate>
                }
              />
              <Route path="/settings" element={<SettingsHome />} />
              <Route
                path="/templates"
                element={
                  <ModuleGate module="imports">
                    <TemplateRoute />
                  </ModuleGate>
                }
              />
              <Route
                path="/master/:type?"
                element={
                  <ModuleGate module="master">
                    <MasterRoute />
                  </ModuleGate>
                }
              />
              <Route
                path="/admin"
                element={
                  <ModuleGate module="admin">
                    <AccessGate kind="users">
                      <UserWorkspace />
                    </AccessGate>
                  </ModuleGate>
                }
              />
              <Route
                path="/audit"
                element={
                  <AccessGate kind="audit">
                    <AuditWorkspace />
                  </AccessGate>
                }
              />
            </Route>
            <Route
              path="/tax"
              element={
                <ModuleGate module="tax">
                  <TaxWorkspace />
                </ModuleGate>
              }
            />
            {['consolidation', 'entities', 'impairment', 'risk'].map((module) => (
              <Route
                key={module}
                path={`/${module}`}
                element={
                  <ModuleGate module={module}>
                    <PrototypePage module={module} />
                  </ModuleGate>
                }
              />
            ))}
            <Route
              path="/releases"
              element={
                <ModuleGate module="releases">
                  <ReleaseWorkspace />
                </ModuleGate>
              }
            />
            <Route
              path="*"
              element={<Result status="404" title="页面不存在" subTitle="请从左侧导航选择工作区。" />}
            />
          </Route>
        </Route>
      </Routes>
    </Suspense>
  );
}
