import { AccountButton } from '../AccountGuide';
import dayjs from 'dayjs';
import { useEffect, useState } from 'react';
import { Alert, Button, Collapse, Form, Input, Segmented, Select, Space, Statistic, Tabs, Tag } from 'antd';
import { DownloadOutlined, ReloadOutlined } from '@ant-design/icons';
import { useQuery } from '@tanstack/react-query';
import { Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { useWorkspacePageState } from '../../app/WorkspacePageState';
import { api } from '../../api/client';
import type { DataRow } from '../../api/types';
import { EmptyState, ErrorState, LoadingState, PageHeader } from '../../components/States';
import { DateField } from '../../components/DateField';
import { formatDecimal } from '../../components/format';
import { useUser } from '../auth/session';
import { ModuleImportActions } from '../imports/ModuleImportActions';
import { ExportAction } from '../datasets/ExportAction';
import { SourceDrawer } from '../datasets/SourceDrawer';
import { taxReports, taxSections } from './taxReports';
import { TaxFieldTable } from './TaxFieldTable';
import { TaxTotals } from './TaxTotals';
import { TaxCharts } from './TaxCharts';
import { TaxPanel, type TaxPanelScope } from './TaxPanel';
import { TaxSnapshot } from './TaxSnapshot';
import { TaxDemoSource, TaxMilestones, TaxRecords } from './TaxRecords';
import { taxRequest, type TaxDataset, type TaxResult } from './taxData';
import { demoTaxCompanies, demoTaxPeriods, queryTaxDemo, taxDemoCsv, demoTaxMetrics } from './taxDemo';

export function TaxWorkspace() {
  const [params] = useSearchParams();
  if (params.has('query')) return <TaxSnapshot key={params.toString()} params={params} />;
  if (!params.toString()) return <LatestTax />;
  return <TaxReports />;
}

function LatestTax() {
  const user = useUser();
  const latest = useQuery({
    queryKey: ['tax-latest', user.id, user.companyIds],
    staleTime: 0,
    queryFn: ({ signal }) =>
      api<{ items: DataRow[] }>('/datasets/tax_observation/query', {
        method: 'POST',
        body: JSON.stringify({
          companyIds: [],
          filters: [],
          page: 1,
          pageSize: 1,
          sort: [{ field: 'period', direction: 'desc' }],
        }),
        signal,
      }),
  });
  if (latest.error) return <ErrorState error={latest.error} retry={() => latest.refetch()} />;
  if (!latest.data || latest.isFetching) return <LoadingState />;
  const period = latest.data.items[0]?.values.period;
  return (
    <Navigate
      replace
      to={'?dataMode=actual' + (period ? '&period=' + encodeURIComponent(String(period)) : '')}
    />
  );
}

function TaxReports() {
  const user = useUser();
  const location = useLocation();
  const { remember } = useWorkspacePageState();
  const [params, setParams] = useSearchParams();
  const tab = ['data', 'timeline'].includes(params.get('tab') || '') ? params.get('tab')! : 'dashboard';
  const mode = params.get('dataMode') === 'actual' ? 'actual' : 'demo';
  const initialCompany = params.get('companyId');
  const initialPeriod = params.get('period');
  const scopeKey =
    params.get('view') || params.get('batch') || JSON.stringify([initialCompany, initialPeriod]);
  const initialFilters = {
    key: scopeKey,
    scope: 'summary',
    companies: { demo: [] as string[], actual: initialCompany ? [initialCompany] : ([] as string[]) },
    periods: {
      demo: '2025-12',
      actual: initialPeriod && /^\d{4}-(0[1-9]|1[0-2])$/.test(initialPeriod) ? initialPeriod : '',
    },
  };
  const saved = location.state?.workspaceTax as
    | {
        userId: string;
        filters: typeof initialFilters;
        view: { key: string; page: number; search: string; draftSearch: string };
      }
    | undefined;
  const [filters, setFilters] = useState(
    saved?.userId === user.id && saved.filters.periods ? saved.filters : initialFilters,
  );
  const { scope, companies, periods } = filters.key === scopeKey ? filters : initialFilters;
  const period = periods[mode];
  const updateFilters = (patch: Partial<typeof filters>) =>
    setFilters((previous) => ({ ...(previous.key === scopeKey ? previous : initialFilters), ...patch }));
  const setScope = (scope: string) => updateFilters({ scope });
  const setPeriod = (period: string) => updateFilters({ periods: { ...periods, [mode]: period } });
  const selectedCompanies = scope === 'company' ? companies[mode].slice(0, 1) : companies[mode];
  const [view, setView] = useState<{
    key: string;
    page: number;
    search: string;
    draftSearch: string;
    source?: DataRow;
  }>(saved?.userId === user.id ? saved.view : { key: '', page: 1, search: '', draftSearch: '' });
  useEffect(() => {
    remember(location.pathname, {
      href: `${location.pathname}${location.search}`,
      state: {
        ...location.state,
        workspaceTax: {
          userId: user.id,
          filters,
          view: { key: view.key, page: view.page, search: view.search, draftSearch: view.draftSearch },
        },
      },
    });
  }, [location.pathname, location.search, location.state, user.id, filters, view, remember]);
  const requestedReport = taxReports.find((item) => item.key === params.get('report'));
  const section =
    taxSections.find((item) => item.key === params.get('section')) ||
    taxSections.find((item) => item.key === requestedReport?.section) ||
    taxSections[1];
  const allReport = {
    key: 'all',
    section: section.key,
    label: '全部生效指标',
    source: '税务指标固定模板',
    presentation: '逐条展示已导入源值',
    fields: [],
  };
  const allowAll = mode === 'actual' && tab === 'data' && section.key !== 'risk';
  const reports = [
    ...(allowAll ? [allReport] : []),
    ...taxReports.filter((item) => item.section === section.key),
  ];
  const report =
    allowAll && params.get('report') === 'all'
      ? allReport
      : reports.find((item) => item.key === requestedReport?.key) ||
        reports.find((item) => item.key !== 'all')!;
  const isCases = tab === 'timeline' || (tab === 'data' && section.key === 'risk');
  const dataset: TaxDataset = isCases ? 'tax_case' : 'tax_observation';
  const context = `${scopeKey}:${mode}:${section.key}:${report.key}:${tab}`;
  const defaults = { key: context, page: 1, search: '', draftSearch: '', source: undefined };
  const currentView = view.key === context ? view : defaults;
  const { page, search, draftSearch, source } = currentView;
  const updateView = (patch: Partial<typeof view>) =>
    setView((previous) => ({ ...(previous.key === context ? previous : defaults), ...patch }));
  const setPage = (value: number) => updateView({ page: value });
  const setSearch = (value: string) => updateView({ search: value });
  const setDraftSearch = (value: string) => updateView({ draftSearch: value });
  const setSource = (value: DataRow | undefined) => updateView({ source: value });
  const request = taxRequest(report.key, dataset, selectedCompanies, period, search, page);
  const needsCompany = scope === 'company' && !selectedCompanies.length;
  const actual = useQuery({
    queryKey: ['tax-data', user.id, dataset, request],
    queryFn: ({ signal }) =>
      api<TaxResult>(`/tax/${dataset}/query`, { method: 'POST', body: JSON.stringify(request), signal }),
    enabled: mode === 'actual' && !needsCompany,
  });
  const result = mode === 'demo' ? queryTaxDemo(dataset, request) : actual.data;
  const panelScope: TaxPanelScope = { mode, dataset, query: request, versionIds: result?.versionIds || [] };
  const demoMetrics = mode === 'demo' && !isCases ? demoTaxMetrics(request) : undefined;
  const reset = () => {
    setPage(1);
    setSource(undefined);
  };
  const navigate = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.set(key, value);
    if (key === 'section') next.delete('report');
    setParams(next);
    reset();
    setSearch('');
    setDraftSearch('');
  };
  const selectCompanies = (values: string[]) => {
    updateFilters({ companies: { ...companies, [mode]: values } });
    reset();
  };
  const downloadDemo = () => {
    if (!result || result.chartTruncated) return;
    const url = URL.createObjectURL(
      new Blob([taxDemoCsv(result.chartRows)], { type: 'text/csv;charset=utf-8' }),
    );
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `税务演示数据_非真实_${isCases ? '事项' : report.label}_${period || '全部期间'}.csv`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <>
      <PageHeader
        eyebrow="TAX MANAGEMENT"
        title="税务管理"
        description="发票额度、缴税分析、税负监控与税务事项。按公司和月份查询，保留每条数据的来源。"
        extra={
          <>
            <AccountButton scope="tax" />{' '}
            <Segmented
              aria-label="税务数据来源"
              value={mode}
              options={[
                { value: 'demo', label: '演示数据' },
                { value: 'actual', label: '已导入数据' },
              ]}
              onChange={(value) => navigate('dataMode', value)}
            />
          </>
        }
      />
      <Alert
        showIcon
        type={mode === 'demo' ? 'warning' : 'info'}
        title={mode === 'demo' ? '演示数据 · 非真实财务结果' : '源表值预览 · 税务计算规则待确认'}
        description={
          mode === 'demo'
            ? '当前公司、金额、事项和日期均为合成样例，用于确认图表和交互。切换“已导入数据”可查询已生效的税务模板记录。'
            : '按原表展示，未还原缩放金额。请核对下方取数口径，含个税和不含个税的月份不宜直接对比。'
        }
      />
      <Tabs
        activeKey={tab}
        onChange={(value) => navigate('tab', value)}
        items={[
          { key: 'dashboard', label: '仪表盘' },
          { key: 'data', label: '数据明细' },
          { key: 'timeline', label: '事项时间线' },
        ]}
        tabBarExtraContent={
          <Space>
            <ModuleImportActions module="tax" />
          </Space>
        }
      />
      <Tabs
        activeKey={section.key}
        onChange={(value) => navigate('section', value)}
        items={taxSections.map((item) => ({ key: item.key, label: item.label }))}
      />
      <section className="surface tax-filters">
        <Form layout="inline" className="filter-strip">
          <Form.Item label="分析专题">
            <Select
              aria-label="税务分析专题"
              virtual={false}
              value={report.key}
              onChange={(value) => navigate('report', value)}
              options={reports.map((item) => ({ value: item.key, label: item.label }))}
            />
          </Form.Item>
          <Form.Item label="查看方式">
            <Segmented
              value={isCases && scope === 'columns' ? 'summary' : scope}
              options={[
                { value: 'summary', label: '公司汇总' },
                ...(!isCases ? [{ value: 'columns', label: '公司分列' }] : []),
                { value: 'company', label: '公司单体' },
              ]}
              onChange={(value) => {
                setScope(value);
                if (value === 'company') selectCompanies(selectedCompanies.slice(0, 1));
                reset();
              }}
            />
          </Form.Item>
          <Form.Item label="公司范围" className="filter-field wide">
            <Select
              aria-label="税务公司范围"
              virtual={false}
              mode={scope !== 'company' ? 'multiple' : undefined}
              allowClear
              value={scope !== 'company' ? selectedCompanies : selectedCompanies[0]}
              placeholder={
                scope !== 'company' ? (mode === 'demo' ? '全部演示公司' : '全部授权公司') : '请选择一家公司'
              }
              onChange={(value: string | string[] | undefined) =>
                selectCompanies(value ? (Array.isArray(value) ? value : [value]) : [])
              }
              options={
                mode === 'demo' ? demoTaxCompanies : user.companyIds.map((value) => ({ value, label: value }))
              }
            />
          </Form.Item>
          <Form.Item label="报告期间">
            <DateField
              aria-label="税务报告期间"
              value={period}
              onChange={(value) => {
                setPeriod(value);
                reset();
              }}
            />
          </Form.Item>
          <Form.Item className="tax-filter-search">
            <Input.Search
              type="search"
              aria-label="查询税务数据"
              placeholder={isCases ? '查询事项说明' : '查询来源分类／地区'}
              value={draftSearch}
              onChange={(event) => setDraftSearch(event.target.value)}
              allowClear
              onSearch={(value) => {
                setSearch(value.trim());
                reset();
              }}
              enterButton="查询"
            />
          </Form.Item>
        </Form>
        <div className="table-toolbar tax-filter-secondary">
          <Space wrap>
            {mode === 'actual' && (
              <Space>
                <Button
                  disabled={!period || period === '0001-01'}
                  onClick={() => {
                    setPeriod(dayjs(period).subtract(1, 'month').format('YYYY-MM'));
                    reset();
                  }}
                >
                  上月
                </Button>
                <Button
                  disabled={!period || period === '9999-12'}
                  onClick={() => {
                    setPeriod(dayjs(period).add(1, 'month').format('YYYY-MM'));
                    reset();
                  }}
                >
                  下月
                </Button>
              </Space>
            )}
            {mode === 'demo' && (
              <Segmented
                size="small"
                value={period}
                options={demoTaxPeriods}
                onChange={(value) => {
                  setPeriod(value);
                  reset();
                }}
              />
            )}
          </Space>
          <Space>
            {mode === 'demo' ? (
              <Button
                icon={<DownloadOutlined />}
                disabled={needsCompany || !result?.total || result.chartTruncated}
                onClick={downloadDemo}
              >
                导出演示明细
              </Button>
            ) : (
              <>
                <Button
                  icon={<ReloadOutlined />}
                  aria-label="刷新税务数据"
                  onClick={() => {
                    reset();
                    void actual.refetch();
                  }}
                  disabled={needsCompany}
                />
                <ExportAction
                  disabled={needsCompany || !result?.total || actual.isFetching}
                  options={[
                    {
                      dataset,
                      label: isCases ? '税务事项' : '税务指标源值',
                      query: { ...request, versionIds: result?.versionIds },
                    },
                  ]}
                />
              </>
            )}
          </Space>
        </div>
        <div className="applied-bar">
          <Tag>{mode === 'demo' ? '演示样例' : '已导入源值'}</Tag>
          <Tag>{period || '全部期间'}</Tag>
          <Tag>
            {scope === 'company' ? '公司单体' : scope === 'columns' && !isCases ? '公司分列' : '公司汇总视图'}
          </Tag>
          <span>{mode === 'demo' ? '演示月份：2025-10 至 2025-12' : '仅展示授权范围内的生效记录'}</span>
        </div>
      </section>
      {needsCompany ? (
        <EmptyState description="请选择一家公司查看单体数据" />
      ) : mode === 'actual' && actual.isPending ? (
        <LoadingState />
      ) : mode === 'actual' && actual.error ? (
        <ErrorState error={actual.error} retry={() => actual.refetch()} />
      ) : (
        result && (
          <>
            {!result.total ? (
              <EmptyState
                description={mode === 'demo' ? '当前筛选范围没有演示记录' : '当前范围暂无已导入税务数据'}
              />
            ) : (
              <>
                <div className="tax-summary-strip surface">
                  {demoMetrics && scope !== 'columns' ? (
                    report.fields
                      .filter((field) => field.format !== '文本' && field.format !== '日期')
                      .slice(0, 4)
                      .map((field) => {
                        const metric = demoMetrics.get(field.key);
                        return (
                          <Statistic
                            key={field.key}
                            title={`${field.label} · 演示`}
                            value={metric?.value || '分公司查看'}
                            formatter={() => (metric ? formatDecimal(metric.value) : '分公司查看')}
                            suffix={metric?.unit}
                          />
                        );
                      })
                  ) : (
                    <>
                      <Statistic title="当前范围记录" value={result.total} suffix="条" />
                      <Statistic title="展示方式" value={isCases ? '事项台账' : '源值对比'} />
                      <Statistic title="数据口径" value={mode === 'demo' ? '演示样例' : '未推算／未换算'} />
                      <Statistic title="报告期间" value={period || '全部期间'} />
                    </>
                  )}
                </div>
                {mode === 'actual' && scope === 'summary' && !isCases && (
                  <TaxTotals key={context + JSON.stringify(request)} result={result} />
                )}
                {result.chartTruncated && (
                  <Alert
                    type="info"
                    showIcon
                    title="当前范围超过 200 条，请缩小筛选范围后查看完整图表／时间线；数据明细与导出仍覆盖全部筛选结果"
                  />
                )}
                {tab === 'dashboard' && !result.chartTruncated && (
                  <TaxCharts
                    key={JSON.stringify([mode, request, result.versionIds])}
                    rows={result.chartRows}
                    report={report}
                    onSelect={setSource}
                    demo={mode === 'demo'}
                    scope={panelScope}
                  />
                )}
                {tab === 'timeline' && !result.chartTruncated && (
                  <TaxPanel
                    key={JSON.stringify(['timeline', mode, request, result.versionIds])}
                    title="事项与里程碑"
                    scope={panelScope}
                    initial={result}
                    exportLabel="导出当前时间线来源"
                  >
                    {(local) =>
                      !local.chartTruncated && <TaxMilestones rows={local.chartRows} onSelect={setSource} />
                    }
                  </TaxPanel>
                )}
                <TaxPanel
                  key={JSON.stringify(['records', mode, request, result.versionIds])}
                  title={isCases ? '税务事项台账' : `${report.label} · 数据明细`}
                  scope={panelScope}
                  initial={result}
                  exportLabel="导出当前表格明细"
                >
                  {(local, localPage) => (
                    <TaxRecords
                      result={local}
                      report={report}
                      cases={isCases}
                      onSelect={setSource}
                      onPage={localPage}
                      embedded
                    />
                  )}
                </TaxPanel>
              </>
            )}
          </>
        )
      )}
      <Collapse
        className="tax-field-guide"
        items={[
          {
            key: 'fields',
            label: '取数说明、字段口径与接入方式',
            children: (
              <>
                <Alert
                  type="info"
                  title="通过本页“导入数据”下载并上传税务指标源值／税务事项模板"
                  description="现有横向工作簿需人工核对后转置到固定模板；单位可标为未确认，源表期间与报告期间分别保留。仅覆盖文件包含的公司和期间，未出现的保留。原始表的自动转换与正式计算需待口径确认。"
                />
                <TaxFieldTable key={report.key} report={report} />
              </>
            ),
          },
        ]}
      />
      {mode === 'demo' ? (
        <TaxDemoSource key={context} row={source} onClose={() => setSource(undefined)} />
      ) : (
        <SourceDrawer key={context} dataset={dataset} row={source} onClose={() => setSource(undefined)} />
      )}
    </>
  );
}
