import { PayrollTable } from './PayrollTable';
import { ExpenseTopicPicker } from './ExpenseTopicPicker';
import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Button, DatePicker, Input, Select, Spin, Tooltip } from 'antd';
import { InfoCircleOutlined } from '@ant-design/icons';
import { ExpenseMetrics } from './ExpenseMetrics';
import dayjs from 'dayjs';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { DataQuery } from '../../api/types';
import { CompanySelect } from '../../components/CompanySelect';
import { ErrorState, PageHeader } from '../../components/States';
import { revenuePeriodLabel as periodLabel } from '../analytics/revenuePeriodLabel';
import type { AnalyticsState, ExpensePanelState } from '../analytics/analyticsTypes';
import { ExpensePanel } from './ExpensePanel';
import {
  expenseDimensions,
  expenseSpecialties,
  type ExpenseRequest,
  type ExpenseResult,
  type ExpenseView,
} from './expenseTypes';
import './expense.css';

const departmentLevels = [
  { value: 'departmentName', label: '完整部门路径' },
  ...['一', '二', '三', '四', '五'].map((n, i) => ({
    value: 'departmentLevel' + (i + 1),
    label: n + '级部门',
  })),
];

export function ExpenseWorkspace({
  navigation,
  initialQuery,
  initialState,
  onStateChange,
  onDrilldown,
  onExitSnapshot,
}: {
  navigation: ReactNode;
  initialQuery?: Partial<DataQuery>;
  initialState?: AnalyticsState;
  onStateChange: (state: AnalyticsState) => void;
  onDrilldown: (query: DataQuery, state: AnalyticsState, dataset?: 'expense' | 'revenue_cost') => void;
  onExitSnapshot: () => void;
}) {
  const compatible = initialState?.chartMode === 'expense';
  const [panels, setPanels] = useState<Record<string, ExpensePanelState>>(
    compatible
      ? initialState.mode === 'composition'
        ? {
            ...initialState.expensePanels,
            销售费用: { ...initialState.expensePanels?.销售费用, composition: true },
          }
        : (initialState.expensePanels ?? {})
      : {},
  );
  const initial = initialState?.applied;
  const [scope, setScope] = useState<DataQuery>(() => ({
    ...{ companyIds: [], filters: [], sort: [], page: 1, pageSize: 50 },
    ...initialQuery,
    ...initial,
  }));
  const [draft, setDraft] = useState(scope);
  const [view, setView] = useState<ExpenseView>(
    compatible && ['special', 'behavior'].includes(initialState.mode)
      ? (initialState.mode as ExpenseView)
      : 'overview',
  );
  const [category, setCategory] = useState<string | undefined>(
    compatible
      ? (initialState.expenseCategory ?? (initialState.mode === 'composition' ? '销售费用' : undefined))
      : undefined,
  );
  const analysis = view !== 'overview';
  const [analysisView, setAnalysisView] = useState<ExpenseView>(
    view === 'behavior' || (compatible && initialState.expenseBehavior) ? 'behavior' : 'special',
  );
  const [dimension, setDimension] = useState(
    [...expenseDimensions, ...departmentLevels].some((d) => d.value === initial?.dimension)
      ? initial!.dimension
      : 'expenseAccountLevel3',
  );
  const [specialty, setSpecialty] = useState(
    compatible && expenseSpecialties.includes(initialState.activeMetric || '')
      ? initialState.activeMetric!
      : '职工薪酬',
  );
  const [order, setOrder] = useState<ExpenseRequest['order']>(initial?.dimensionOrder || 'none');
  const byDepartment = departmentLevels.some((d) => d.value === dimension);
  const panel = analysis ? panels[view] : undefined;
  const behavior = view === 'behavior' ? panel?.behavior : undefined;
  const paired = view === 'behavior' && dimension === 'costBehavior' && !panel?.monthly && !behavior;
  const topic = view === 'special' ? specialty : (behavior ?? (paired ? '固定与变动成本' : '全部性态'));
  const request: ExpenseRequest = {
    scope: {
      ...scope,
      ...(panel?.period && { periodFrom: panel.period[0], periodTo: panel.period[1] }),
      filters: [
        ...scope.filters,
        ...(paired
          ? [{ field: 'costBehavior', operator: 'in' as const, value: ['固定成本', '变动成本'] }]
          : behavior
            ? [
                {
                  field: 'costBehavior',
                  operator: 'eq' as const,
                  value: behavior === '未分类' ? null : behavior,
                },
              ]
            : []),
      ],
    },
    view,
    dimension,
    specialty,
    order,
  };
  const result = useQuery({
    queryKey: ['analytics', 'expense', 'workspace', request],
    queryFn: ({ signal }) =>
      api<ExpenseResult>('/analytics/expense/workspace', {
        method: 'POST',
        body: JSON.stringify(request),
        signal,
      }),
  });
  const snapshot: AnalyticsState = {
    expenseBehavior: analysisView === 'behavior',
    expenseCategory: category,
    expensePanels: panels,
    applied: {
      ...scope,
      metricIds: ['expense'],
      dimension,
      comparison: 'none',
      dimensionOrder: order === 'none' ? undefined : order,
    },
    mode: view,
    chartMode: 'expense',
    activeMetric: specialty,
  };
  useEffect(() => {
    onStateChange(snapshot);
  }, [scope, view, dimension, specialty, order, panels, category, analysisView, onStateChange]);
  const textFilter = (field: string) => String(draft.filters.find((f) => f.field === field)?.value || '');
  const changeText = (field: string, value: string) =>
    setDraft({
      ...draft,
      filters: [
        ...draft.filters.filter((f) => f.field !== field),
        ...(value ? [{ field, operator: 'contains' as const, value }] : []),
      ],
    });
  const reset = () => {
    setCategory(undefined);
    setPanels({});
    const empty = { companyIds: [], filters: [], sort: [], page: 1, pageSize: 50, ...initialQuery };
    setDraft(empty);
    setScope(empty);
    setOrder('none');
    setView('overview');
    setAnalysisView('special');
    setSpecialty('职工薪酬');
    setDimension('expenseAccountLevel3');
  };
  const data = result.data;
  const section =
    view === 'behavior' && dimension !== 'costBehavior'
      ? (data?.sections.find((s) => s.id === 'behavior-detail') ?? data?.sections[0])
      : data?.sections[0];
  const panelKey = analysis ? view : (category ?? view);
  const composition = !analysis && category && panels[category]?.composition;
  const selectComposition = (key: string) => {
    setView('overview');
    setCategory(key);
    setPanels((prev) => ({
      ...prev,
      [key]: { ...prev[key], composition: true, compositionBars: true, periodSummary: false },
    }));
  };
  return (
    <div className="expense-workspace">
      <PageHeader title="费用管理" />
      {navigation}
      {scope.releaseId && (
        <Alert
          type="info"
          title="正在查看发布快照"
          action={<Button onClick={onExitSnapshot}>退出快照</Button>}
        />
      )}
      <form
        className="expense-filter-bar surface"
        onSubmit={(e) => {
          e.preventDefault();
          setPanels(
            analysis
              ? { [view]: { monthly: panels[view]?.monthly, behavior: panels[view]?.behavior } }
              : composition && category
                ? {
                    [category]: {
                      composition: true,
                      compositionBars: panels[category]?.compositionBars,
                      showValues: panels[category]?.showValues,
                    },
                  }
                : {},
          );
          setScope(draft);
        }}
      >
        <label>
          <span>公司范围</span>
          <CompanySelect
            aria-label="费用公司范围"
            value={draft.companyIds}
            onChange={(companyIds) => setDraft({ ...draft, companyIds })}
          />
        </label>
        <label>
          <span>月份范围</span>
          <DatePicker.RangePicker
            picker="month"
            aria-label="费用月份范围"
            value={
              draft.periodFrom && draft.periodTo
                ? [dayjs(`${draft.periodFrom}-01`), dayjs(`${draft.periodTo}-01`)]
                : null
            }
            placeholder={view === 'overview' ? ['开始月份', '结束月份'] : ['最新数据年度', '截止月份']}
            onChange={(dates) =>
              setDraft({
                ...draft,
                periodFrom: dates?.[0]?.format('YYYY-MM'),
                periodTo: dates?.[1]?.format('YYYY-MM'),
              })
            }
          />
        </label>
        <label>
          <span>部门</span>
          <Input
            aria-label="费用部门"
            placeholder="输入部门名称"
            allowClear
            value={textFilter('departmentName')}
            onChange={(e) => changeText('departmentName', e.target.value)}
          />
        </label>
        <label>
          <span>供应商／客商</span>
          <Input
            aria-label="费用供应商"
            placeholder="输入客商名称"
            allowClear
            value={textFilter('counterpartyName')}
            onChange={(e) => changeText('counterpartyName', e.target.value)}
          />
        </label>
        <label>
          <span>
            分析主题{' '}
            <Tooltip
              title={
                <span>
                  {data && (
                    <>
                      {view === 'overview' &&
                      !scope.periodFrom &&
                      !scope.releaseId &&
                      !scope.versionIds &&
                      data.metricScope?.periodFrom
                        ? '最新数据月 '
                        : ''}
                      {periodLabel(data.metricScope ?? data.scope) || '当前范围'} ·{' '}
                    </>
                  )}
                  {analysis
                    ? '指标卡为四项期间费用 · 下方分析含全科目成本费用'
                    : '四项期间费用 · 点击费用卡查看金额、占比与构成'}
                </span>
              }
            >
              <Button
                className="expense-filter-help"
                type="text"
                size="small"
                icon={<InfoCircleOutlined />}
                aria-label="分析范围说明"
              />
            </Tooltip>
          </span>
          <ExpenseTopicPicker
            selection={{
              view,
              category: composition ? category : undefined,
              specialty,
              dimension,
              monthly: panels[view]?.monthly,
              behavior: panels[view]?.behavior,
            }}
            onPick={(next) => {
              if (next.view === 'overview' && next.category) return selectComposition(next.category);
              setCategory(undefined);
              setView(next.view);
              if (next.view === 'overview') return;
              setAnalysisView(next.view);
              setSpecialty(next.specialty);
              setDimension(next.dimension);
              setPanels((prev) => ({
                ...prev,
                [next.view]: {
                  showValues: prev[next.view]?.showValues,
                  monthly: next.monthly,
                  behavior: next.behavior,
                },
              }));
            }}
          />
        </label>{' '}
        {(view === 'special' || view === 'behavior') && (
          <>
            <label>
              聚合维度{' '}
              <Select
                aria-label="费用聚合维度"
                value={byDepartment ? 'departmentName' : dimension}
                onChange={setDimension}
                options={expenseDimensions}
              />
            </label>
            {byDepartment && (
              <label title="按部门名称中的短横线逐级汇总，较短的路径保留原部门">
                部门层级
                <Select
                  aria-label="部门层级"
                  value={dimension}
                  onChange={setDimension}
                  options={departmentLevels}
                />
              </label>
            )}
          </>
        )}
        <div className="expense-filter-actions">
          {' '}
          <Button type="primary" htmlType="submit" loading={result.isFetching}>
            查询
          </Button>
          <Button onClick={reset}>重置</Button>
          {JSON.stringify(draft) !== JSON.stringify(scope) && (
            <span className="expense-unapplied" role="status">
              筛选已修改，点击查询生效
            </span>
          )}
        </div>
      </form>{' '}
      {result.error ? (
        <ErrorState error={result.error} retry={() => result.refetch()} />
      ) : !data ? (
        <Spin />
      ) : (
        <>
          {analysis && (
            <div className="expense-analysis-note">
              <strong>{topic} · 期间费用</strong>
              <span className="ant-typography ant-typography-secondary">
                　指标卡仅统计销售、研发、管理和财务费用，费用率按同期营业收入计算。下方分析还包含营业成本等科目。
              </span>
            </div>
          )}
          <ExpenseMetrics
            data={data}
            category={category}
            onCategory={
              analysis
                ? undefined
                : (key) => {
                    setCategory(key);
                    if (key)
                      setPanels((prev) => ({
                        ...prev,
                        [key]: {
                          ...prev[key],
                          composition: true,
                          compositionBars: true,
                          periodSummary: false,
                        },
                      }));
                  }
            }
            period={periodLabel(data.metricScope ?? data.scope)}
            onSource={(q, dataset) => onDrilldown(q, snapshot, dataset)}
          />
          {data.rateCoverageNotice && <Alert showIcon type="info" title={data.rateCoverageNotice} />}
          {view === 'behavior' && (
            <Alert
              type="info"
              showIcon
              title="未填写成本性态的费用归入未分类。可控成本、异常增长、集中支付和跨期费用尚缺判定规则。"
            />
          )}
          {view === 'special' && specialty === '职工薪酬' && dimension === 'companyName' && (
            <PayrollTable
              rows={data.payroll ?? []}
              restricted={!!data.scope.filters.length || !!data.scope.versionIds}
            />
          )}
          {section && (
            <ExpensePanel
              onOrder={setOrder}
              key={`${JSON.stringify(request)}:${panelKey}`}
              category={analysis ? undefined : category}
              onOverview={() => setCategory(undefined)}
              section={section}
              controls={panels[panelKey] ?? {}}
              onControls={(patch) =>
                setPanels((previous) => ({
                  ...previous,
                  [panelKey]: { ...previous[panelKey], ...patch },
                }))
              }
              request={{ ...request, scope: data.scope }}
              rateSeries={data.rateSeries}
              trendNotice={
                data.trendCoverageNotice === data.rateCoverageNotice ? undefined : data.trendCoverageNotice
              }
              onSource={(query) => onDrilldown(query, snapshot)}
            />
          )}
        </>
      )}
    </div>
  );
}
