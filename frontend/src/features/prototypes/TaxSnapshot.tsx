import { useEffect, useState } from 'react';
import { Alert, Button } from 'antd';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useLocation } from 'react-router-dom';
import { api } from '../../api/client';
import type { DataQuery, DataRow } from '../../api/types';
import { useWorkspacePageState } from '../../app/WorkspacePageState';
import { EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/States';
import { useUser } from '../auth/session';
import { SourceDrawer } from '../datasets/SourceDrawer';
import { TaxPanel } from './TaxPanel';
import { TaxRecords } from './TaxRecords';
import type { TaxDataset, TaxResult } from './taxData';

const nonempty = (value: unknown): value is string => typeof value === 'string' && !!value.trim();

// Only accept the fixed single-company, single-month link emitted by the release checklist.
type CheckedScope = { dataset: TaxDataset; query: DataQuery & { periodFrom: string } };
function snapshot(params: URLSearchParams): CheckedScope | undefined {
  const dataset = params.get('dataset');
  if (dataset !== 'tax_case' && dataset !== 'tax_observation') return;
  try {
    const query = JSON.parse(params.get('query') || '') as DataQuery;
    if (
      !Array.isArray(query.companyIds) ||
      query.companyIds.length !== 1 ||
      !nonempty(query.companyIds[0]) ||
      !nonempty(query.periodFrom) ||
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(query.periodFrom) ||
      query.periodTo !== query.periodFrom ||
      !(
        nonempty(query.releaseId) ||
        (Array.isArray(query.versionIds) && query.versionIds.length && query.versionIds.every(nonempty))
      ) ||
      (query.filters != null && (!Array.isArray(query.filters) || query.filters.length)) ||
      (query.sort != null && (!Array.isArray(query.sort) || query.sort.length))
    )
      return;
    return {
      dataset,
      query: {
        companyIds: query.companyIds,
        periodFrom: query.periodFrom,
        periodTo: query.periodTo,
        releaseId: query.releaseId,
        versionIds: query.versionIds,
        filters: [],
        sort: [],
        page: 1,
        pageSize: 50,
      },
    };
  } catch {
    return;
  }
}

export function TaxSnapshot({ params }: { params: URLSearchParams }) {
  const pinned = snapshot(params);
  if (!pinned) return <Alert type="error" showIcon title="税务核对链接无效，请从月度发布清单重新打开" />;
  return <CheckedRecords {...pinned} />;
}

function CheckedRecords({ dataset, query }: CheckedScope) {
  const location = useLocation();
  const navigate = useNavigate();
  const { remember } = useWorkspacePageState();
  const user = useUser();
  const [source, setSource] = useState<DataRow>();
  useEffect(() => {
    remember(location.pathname, { href: location.pathname + location.search, state: location.state });
  }, [location, remember]);
  const result = useQuery({
    queryKey: ['tax-data', user.id, dataset, query],
    queryFn: ({ signal }) =>
      api<TaxResult>(`/tax/${dataset}/query`, { method: 'POST', body: JSON.stringify(query), signal }),
  });
  const cases = dataset === 'tax_case';
  const title = cases ? '税务事项台账' : '税务指标源值';
  const current = new URLSearchParams({
    dataMode: 'actual',
    tab: 'data',
    section: cases ? 'risk' : 'payments',
    report: 'all',
    companyId: query.companyIds[0],
    period: query.periodFrom,
  });
  return (
    <>
      <PageHeader
        eyebrow="TAX MANAGEMENT"
        title="税务管理"
        description={`${query.companyIds[0]} · ${query.periodFrom} · ${title}`}
        extra={<Button onClick={() => navigate(`/tax?${current}`)}>查看当前生效数据</Button>}
      />
      <Alert
        showIcon
        type="info"
        title={query.releaseId ? '已导入数据 · 发布快照' : '已导入数据 · 固定核对版本'}
        description={`${query.releaseId ? '发布编号' : '数据版本'} ${query.releaseId || query.versionIds?.join('、')}。仅核对源值，正式税务计算规则待确认。`}
      />
      {result.isPending ? (
        <LoadingState />
      ) : result.error ? (
        <ErrorState error={result.error} retry={() => result.refetch()} />
      ) : !result.data.total ? (
        <EmptyState description="当前范围暂无已导入税务数据" />
      ) : (
        <TaxPanel
          title={title}
          initial={result.data}
          scope={{ mode: 'actual', dataset, query, versionIds: result.data.versionIds }}
          exportLabel="导出当前表格明细"
        >
          {(local, setPage) => (
            <TaxRecords result={local} cases={cases} onPage={setPage} onSelect={setSource} embedded />
          )}
        </TaxPanel>
      )}
      <SourceDrawer dataset={dataset} row={source} onClose={() => setSource(undefined)} />
    </>
  );
}
