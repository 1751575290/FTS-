import { useCallback, useRef } from 'react';
import { Alert, Button, Space, Tabs } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../api/client';
import type { DataQuery, Dataset } from '../../api/types';
import { ErrorState, LoadingState, PageHeader } from '../../components/States';
import { DatasetModule } from '../datasets/DatasetModule';
import { AnalyticsWorkspace } from './AnalyticsWorkspace';
import { InvestmentWorkspace } from '../investment/InvestmentWorkspace';
import { ExpenseWorkspace } from '../expense/ExpenseWorkspace';
import type { AnalyticsState } from './analyticsTypes';
import { useUser } from '../auth/session';
import { ModuleImportActions } from '../imports/ModuleImportActions';
import { useWorkspacePageState } from '../../app/WorkspacePageState';
import { financialModuleTitle } from './moduleTitles';
export function FinancialModule({ module }: { module: string }) {
  const Dashboard = module === 'investment' ? InvestmentWorkspace : AnalyticsWorkspace;
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const user = useUser();
  const { remember } = useWorkspacePageState();
  const origin = (
    location.state as { analysis?: { module: string; userId: string; snapshot: AnalyticsState } } | null
  )?.analysis;
  const initialState = origin?.module === module && origin.userId === user.id ? origin.snapshot : undefined;
  const latestAnalysis = useRef<{ locationKey: string; snapshot: AnalyticsState } | undefined>(undefined);
  const rememberAnalysis = useCallback(
    (snapshot: AnalyticsState) => {
      latestAnalysis.current = { locationKey: location.key, snapshot };
      const next = new URLSearchParams(location.search);
      for (const key of ['releaseId', 'companyId', 'period']) next.delete(key);
      if (snapshot.applied.releaseId) {
        next.set('releaseId', snapshot.applied.releaseId);
        if (snapshot.applied.companyIds.length === 1) next.set('companyId', snapshot.applied.companyIds[0]);
        if (snapshot.applied.periodFrom === snapshot.applied.periodTo && snapshot.applied.periodFrom)
          next.set('period', snapshot.applied.periodFrom);
      }
      remember(location.pathname, {
        href: `${location.pathname}?${next}`,
        state: { analysis: { module, userId: user.id, snapshot } },
      });
    },
    [location.key, location.pathname, location.search, module, user.id, remember],
  );
  const catalog = useQuery({
    queryKey: ['datasets'],
    queryFn: ({ signal }) => api<Dataset[]>('/datasets', { signal }),
  });
  const dataTab = params.get('tab') === 'data';
  let incoming: Partial<DataQuery> | undefined;
  let invalid = false;
  if (params.has('query')) {
    try {
      const value: unknown = JSON.parse(params.get('query')!);
      if (
        !value ||
        typeof value !== 'object' ||
        Array.isArray(value) ||
        !Array.isArray((value as DataQuery).companyIds) ||
        !Array.isArray((value as DataQuery).filters)
      )
        invalid = true;
      else incoming = value as DataQuery;
    } catch {
      invalid = true;
    }
  }
  const release = params.get('releaseId');
  const releaseQuery: Partial<DataQuery> | undefined = release
    ? {
        releaseId: release,
        companyIds: params.get('companyId') ? [params.get('companyId')!] : [],
        periodFrom: params.get('period') || undefined,
        periodTo: params.get('period') || undefined,
        filters: [],
        sort: [],
        page: 1,
        pageSize: 50,
      }
    : undefined;
  const activeQuery: DataQuery | undefined =
    params.get('scope') === 'active'
      ? { companyIds: [], filters: [], sort: [], page: 1, pageSize: 50 }
      : undefined;
  const navigateWithAnalysis = (next: URLSearchParams, snapshot?: AnalyticsState) => {
    if (!snapshot) {
      setParams(next, { state: location.state });
      return;
    }
    next.delete('releaseId');
    next.delete('companyId');
    next.delete('period');
    if (snapshot.applied.releaseId) {
      next.set('releaseId', snapshot.applied.releaseId);
      if (snapshot.applied.companyIds.length === 1) next.set('companyId', snapshot.applied.companyIds[0]);
      if (snapshot.applied.periodFrom && snapshot.applied.periodFrom === snapshot.applied.periodTo)
        next.set('period', snapshot.applied.periodFrom);
    }
    setParams(next, { state: { analysis: { module, userId: user.id, snapshot } } });
  };
  const switchTab = (tab: string) => {
    const next = new URLSearchParams(params);
    next.set('tab', tab);
    if (tab === 'analysis') {
      next.delete('query');
      next.delete('dataset');
      next.delete('switched');
      next.delete('scope');
    }
    if (
      tab === 'analysis' &&
      module === 'revenue' &&
      dataTab &&
      incoming?.revenueSource &&
      origin?.module === 'expense' &&
      origin.userId === user.id
    ) {
      navigate('/expense?' + next, { state: location.state });
      return;
    }
    if (tab === 'data' && !dataTab) {
      const current = latestAnalysis.current;
      navigateWithAnalysis(next, current?.locationKey === location.key ? current.snapshot : initialState);
    } else setParams(next, { state: location.state });
  };
  if (catalog.isPending) return <LoadingState />;
  if (catalog.error) return <ErrorState error={catalog.error} retry={() => catalog.refetch()} />;
  const moduleDatasets = (catalog.data || []).filter((dataset) => dataset.module === module);
  const selectedDataset =
    moduleDatasets.find((dataset) => dataset.id === params.get('dataset')) || moduleDatasets[0];
  const navigation = (
    <Tabs
      activeKey={dataTab ? 'data' : 'analysis'}
      onChange={switchTab}
      items={[
        { key: 'analysis', label: '仪表盘' },
        { key: 'data', label: '数据明细' },
      ]}
      tabBarExtraContent={
        <Space>
          {dataTab && params.has('query') ? (
            <Button onClick={() => switchTab('analysis')}>返回原分析</Button>
          ) : release && dataTab ? (
            <Button onClick={() => setParams({ tab: dataTab ? 'data' : 'analysis' })}>退出发布快照</Button>
          ) : undefined}
          <ModuleImportActions module={module} dataset={dataTab ? selectedDataset?.id : undefined} />
        </Space>
      }
    />
  );
  return (
    <>
      {invalid ? (
        <>
          <PageHeader title={financialModuleTitle(module)} />
          {navigation}
          <Alert
            type="error"
            showIcon
            title="下钻链接中的查询条件无效"
            description="请返回分析页重新选择来源，不会自动扩大数据范围。"
            action={<Button onClick={() => switchTab('analysis')}>返回分析</Button>}
          />
        </>
      ) : dataTab ? (
        <DatasetModule
          module={module}
          navigation={navigation}
          initialQuery={incoming || releaseQuery || activeQuery}
        />
      ) : module === 'expense' ? (
        <ExpenseWorkspace
          key={`${release || 'draft'}:${params.get('companyId') || ''}:${params.get('period') || ''}`}
          navigation={navigation}
          initialQuery={releaseQuery}
          initialState={initialState}
          onStateChange={rememberAnalysis}
          onExitSnapshot={() => setParams({ tab: 'analysis' }, { state: null })}
          onDrilldown={(query, snapshot, dataset = 'expense') => {
            const next = new URLSearchParams(params);
            next.set('tab', 'data');
            next.set('dataset', dataset);
            next.set('query', JSON.stringify(query));
            if (dataset === 'revenue_cost') {
              navigate('/revenue?' + next, { state: { analysis: { module, userId: user.id, snapshot } } });
              return;
            }
            navigateWithAnalysis(next, snapshot);
          }}
        />
      ) : (
        <Dashboard
          key={`${module}:${release || 'draft'}:${params.get('companyId') || ''}:${params.get('period') || ''}`}
          module={module}
          navigation={navigation}
          datasets={catalog.data || []}
          initialQuery={releaseQuery}
          initialState={initialState}
          onStateChange={rememberAnalysis}
          onExitSnapshot={() => setParams({ tab: 'analysis' })}
          onDrilldown={(dataset, query, snapshot) => {
            const next = new URLSearchParams(params);
            next.set('tab', 'data');
            next.set('dataset', dataset);
            next.set('query', JSON.stringify(query));
            if (module === 'expense' && dataset === 'revenue_cost') {
              navigate('/revenue?' + next, { state: { analysis: { module, userId: user.id, snapshot } } });
              return;
            }
            navigateWithAnalysis(next, snapshot);
          }}
        />
      )}
    </>
  );
}
