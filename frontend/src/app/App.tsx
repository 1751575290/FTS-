import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useParams, useSearchParams } from 'react-router-dom';
import { Result } from 'antd';
import { AuthBoundary } from '../features/auth/AuthBoundary';
import { LoginPage } from '../features/auth/LoginPage';
import { hasModule, useUser } from '../features/auth/session';
const DatasetModule = lazy(() =>
  import('../features/datasets/DatasetModule').then((module) => ({ default: module.DatasetModule })),
);
const ImportDetail = lazy(() =>
  import('../features/imports/ImportDetail').then((module) => ({ default: module.ImportDetail })),
);
const ImportList = lazy(() =>
  import('../features/imports/ImportList').then((module) => ({ default: module.ImportList })),
);
const ImportWizard = lazy(() =>
  import('../features/imports/ImportWizard').then((module) => ({ default: module.ImportWizard })),
);
const TemplateCatalog = lazy(() =>
  import('../features/imports/TemplateCatalog').then((module) => ({ default: module.TemplateCatalog })),
);
import { masterTypes } from '../features/master/masterTypes';
const MasterPage = lazy(() =>
  import('../features/master/MasterPage').then((module) => ({ default: module.MasterPage })),
);
const PrototypePage = lazy(() =>
  import('../features/prototypes/PrototypePage').then((module) => ({ default: module.PrototypePage })),
);
import { LoadingState, PageHeader } from '../components/States';
const AppShell = lazy(() => import('./AppShell').then((module) => ({ default: module.AppShell })));
import { ModuleGate } from './ModuleGate';
function HomeRedirect() {
  const user = useUser();
  const module = ['revenue', 'expense', 'investment', 'imports', 'master', 'releases', 'admin'].find((item) =>
    hasModule(user, item),
  );
  return module ? (
    <Navigate to={`/${module}`} replace />
  ) : (
    <Result status="403" title="尚未分配业务模块" subTitle="请联系管理员配置访问权限。" />
  );
}
function ImportRoute() {
  const { id } = useParams();
  return <ImportDetail key={id} batchId={id!} />;
}
function NewImportRoute() {
  const [params] = useSearchParams();
  return (
    <ImportWizard
      initialTemplate={params.get('templateId') || undefined}
      revisionOf={params.get('revisionOf') || undefined}
    />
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
function IntegrationPending({ title }: { title: string }) {
  return (
    <>
      <PageHeader title={title} description="此工作区正在接入服务端流程。" />
      <section className="surface">
        <Result status="info" title="功能接入中" subTitle="当前不会展示尚未生成的数据或执行发布操作。" />
      </section>
    </>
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
                    <DatasetModule module={module} />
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
            <Route
              path="/templates"
              element={
                <ModuleGate module="imports">
                  <TemplateCatalog />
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
            {['consolidation', 'entities', 'impairment', 'tax', 'risk'].map((module) => (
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
                  <IntegrationPending title="月度发布" />
                </ModuleGate>
              }
            />
            <Route
              path="/admin"
              element={
                <ModuleGate module="admin">
                  <IntegrationPending title="用户与权限" />
                </ModuleGate>
              }
            />
            <Route
              path="/audit"
              element={
                <ModuleGate module="admin">
                  <IntegrationPending title="操作审计" />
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
