import { BehaviorComparison, pairedSource } from './BehaviorComparison';
import { monthlyColumnLabel } from './MonthlyAccountBars';
import { compositionSummary } from './expenseTypes';
import type { ExpensePanelState } from '../analytics/analyticsTypes';
import { Alert, Button, Checkbox, DatePicker, Select, Segmented, Spin, Table } from 'antd';
import dayjs from 'dayjs';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { DataQuery } from '../../api/types';
import { ErrorState } from '../../components/States';
import { formatPercentage } from '../../components/format';
import { formatExpenseAmount } from './expenseData';
import { ExportAction } from '../datasets/ExportAction';
import { ExpenseCharts } from './ExpenseCharts';
import { SingleMonthComposition } from './SingleMonthComposition';
import { categorySlice, expenseGroup, expenseSourceQuery } from './expenseData';
import type { ExpenseRequest, ExpenseResult, ExpenseRow, ExpenseSection } from './expenseTypes';

export function ExpensePanel({
  onOrder,
  category,
  onOverview,
  section: initial,
  request,
  rateSeries,
  trendNotice,
  controls,
  onControls,
  onSource,
}: {
  onOrder?: (value: ExpenseRequest['order']) => void;
  category?: string;
  onOverview: () => void;
  section: ExpenseSection;
  request: ExpenseRequest;
  rateSeries: ExpenseResult['rateSeries'];
  trendNotice?: string;
  controls: ExpensePanelState;
  onControls: (patch: ExpensePanelState) => void;
  onSource: (query: DataQuery) => void;
}) {
  const { period, showValues = !!category, behavior, monthly = false } = controls;
  const isAnalysis = request.view === 'special' || request.view === 'behavior';
  const paired = request.view === 'behavior' && request.dimension === 'costBehavior' && !monthly && !behavior;
  const comparison = isAnalysis && !monthly && !paired ? controls.comparison : undefined;
  const composition = !!category;
  const bars = controls.compositionBars ?? true;
  const detail = composition && category !== compositionSummary;
  const localRequest = {
    ...request,
    view: request.view,
    scope: {
      ...request.scope,
      ...(period ? { periodFrom: period[0], periodTo: period[1] } : {}),
    },
  };
  const localPeriod = !isAnalysis && period;
  const local = useQuery({
    queryKey: ['analytics', 'expense', 'panel', localRequest],
    enabled: !!localPeriod,
    queryFn: ({ signal }) =>
      api<ExpenseResult>('/analytics/expense/workspace', {
        method: 'POST',
        body: JSON.stringify(localRequest),
        signal,
      }),
  });
  const { periodFrom, periodTo } = localRequest.scope;
  const singleMonth = !!periodFrom && periodFrom === periodTo;
  const chartLabel = singleMonth ? '构成图' : '柱状图';
  const split = category === compositionSummary && singleMonth;
  const title = split
    ? periodFrom + ' 四项期间费用二级科目构成'
    : category
      ? category + '月度构成'
      : initial.title;
  const totals = localPeriod ? local.data?.sections.find((s) => s.id === initial.id) : initial;
  const projectSplit =
    monthly &&
    singleMonth &&
    request.view === 'special' &&
    request.specialty === '无形资产摊销费' &&
    initial.dimension === 'expenseAccountLevel3';
  const projectColumns = monthly && singleMonth && initial.dimension === 'projectName';
  const stacked = paired || (monthly && !singleMonth && request.view === 'special');
  const breakdownRequest: ExpenseRequest = {
    ...request,
    view: projectSplit ? 'special' : 'composition',
    ...(projectSplit ? { specialty: '游戏项目摊销', dimension: 'projectName' } : {}),
    scope: { ...localRequest.scope, versionIds: totals?.query.versionIds },
  };
  const breakdown = useQuery({
    queryKey: ['analytics', 'expense', 'panel', breakdownRequest],
    enabled: !!totals && (detail || !!split || projectSplit),
    queryFn: ({ signal }) =>
      api<ExpenseResult>('/analytics/expense/workspace', {
        method: 'POST',
        body: JSON.stringify(breakdownRequest),
        signal,
      }),
  });
  const base = detail ? breakdown.data?.sections.find((s) => s.id === category) : totals;
  const combined = detail && bars;
  const categorySummary = combined && totals && category ? categorySlice(totals, category) : undefined;
  const section = combined && !singleMonth ? categorySummary : base;
  const rates = localPeriod ? (local.data?.rateSeries ?? []) : rateSeries;
  const hasMonthly = !isAnalysis || monthly;
  const monthlyTable = hasMonthly && !controls.periodSummary;
  const rateByPeriod = new Map(rates.map((row) => [expenseGroup(row) + row.dimension, row.value]));
  if (local.error) return <ErrorState error={local.error} retry={() => local.refetch()} />;
  if ((detail || split) && breakdown.error)
    return <ErrorState error={breakdown.error} retry={() => breakdown.refetch()} />;
  const detailQuery = section ? (paired ? pairedSource(section) : expenseSourceQuery(section)) : undefined;
  const source = (row?: ExpenseRow, previous?: string) => {
    if (!section || local.isFetching) return;
    if (previous) {
      const q = section.comparisonQueries[previous];
      if (q)
        onSource(
          expenseSourceQuery({ ...section, query: q }, row ? { ...row, period: undefined } : undefined),
        );
    } else onSource(expenseSourceQuery(section, row));
  };
  return (
    <section className="expense-panel" aria-label={title}>
      <div className="table-toolbar">
        <h3>
          {title}
          {category && (
            <Button type="link" size="small" onClick={onOverview}>
              返回费用总览
            </Button>
          )}
        </h3>
        <div className="table-toolbar-actions expense-panel-controls">
          {isAnalysis && onOrder && (
            <Select
              aria-label="费用金额排序"
              className="expense-sort-select"
              value={request.order === 'none' ? undefined : request.order}
              allowClear
              placeholder="金额排序"
              onChange={(v) => onOrder(v || 'none')}
              options={[
                { value: 'desc', label: '金额从高到低' },
                { value: 'asc', label: '金额从低到高' },
              ]}
            />
          )}
          {composition && (
            <Segmented
              aria-label="构成展示方式"
              options={[chartLabel, '热力表']}
              value={bars ? chartLabel : '热力表'}
              onChange={(v) => onControls({ compositionBars: v === chartLabel })}
            />
          )}
          {isAnalysis && (
            <Segmented
              aria-label="分析图表"
              value={monthly ? 'monthly' : 'groups'}
              options={[
                { label: '分组对比', value: 'groups' },
                { label: '月度构成', value: 'monthly' },
              ]}
              onChange={(value) => onControls({ monthly: value === 'monthly' })}
            />
          )}
          <DatePicker.RangePicker
            picker="month"
            aria-label={`${title}月份范围`}
            placeholder={['开始月份', '结束月份']}
            value={
              period
                ? [dayjs(`${period[0]}-01`), dayjs(`${period[1]}-01`)]
                : request.scope.periodFrom && request.scope.periodTo
                  ? [dayjs(request.scope.periodFrom), dayjs(request.scope.periodTo)]
                  : null
            }
            onChange={(dates) =>
              onControls({
                period:
                  dates?.[0] && dates[1]
                    ? [dates[0].format('YYYY-MM'), dates[1].format('YYYY-MM')]
                    : undefined,
              })
            }
          />
          {request.view === 'behavior' && (
            <Select
              aria-label={`${initial.title}成本性态`}
              placeholder="全部性态"
              allowClear
              value={behavior}
              onChange={(behavior) => onControls({ behavior })}
              options={['固定成本', '变动成本', '混合成本', '未分类'].map((value) => ({
                value,
                label: value,
              }))}
            />
          )}
          {isAnalysis && !monthly && !paired && (
            <Select
              aria-label={`${initial.title}对比期间`}
              placeholder="不比较"
              allowClear
              value={comparison}
              onChange={(comparison) => onControls({ comparison })}
              options={[
                { value: 'previous-year', label: '上年同期' },
                { value: 'previous-period', label: '上月同期' },
              ]}
            />
          )}
          {!projectColumns && (
            <Checkbox
              checked={stacked ? (controls.showValues ?? true) : showValues}
              onChange={(e) => onControls({ showValues: e.target.checked })}
            >
              {composition
                ? '显示占比'
                : stacked
                  ? '显示百分比'
                  : monthly && monthlyColumnLabel(initial.dimension, singleMonth)
                    ? '显示金额'
                    : '显示数字'}
            </Checkbox>
          )}
          <Button
            size="small"
            disabled={!section || local.isFetching}
            onClick={() => detailQuery && onSource(detailQuery)}
          >
            数据明细
          </Button>
          <ExportAction
            compact
            disabled={!section || local.isFetching}
            options={
              detailQuery
                ? [{ dataset: 'expense', label: paired ? '固定与变动成本' : title, query: detailQuery }]
                : []
            }
          />
        </div>
      </div>
      {!section || !base || (split && !breakdown.data) ? (
        <Spin />
      ) : (
        <>
          {(section.truncated || base.truncated) && (
            <Alert type="warning" title="分组已截断，请缩小范围；导出包含筛选状态下全部明细。" />
          )}
          {!detail && !isAnalysis && (period ? local.data?.rateCoverageNotice : trendNotice) && (
            <div className="small muted">
              月度趋势 · {period ? local.data?.rateCoverageNotice : trendNotice}
            </div>
          )}
          {paired ? (
            <BehaviorComparison
              section={section}
              showLabels={controls.showValues ?? true}
              onSource={onSource}
            />
          ) : split ? (
            <SingleMonthComposition
              rateByPeriod={rateByPeriod}
              sections={breakdown.data?.sections ?? []}
              bars={bars}
              share={showValues}
              onSource={onSource}
            />
          ) : (
            <ExpenseCharts
              compositionBars={bars}
              singleMonth={singleMonth}
              percentageLabels={controls.showValues ?? true}
              categoryTotals={categorySummary?.monthly}
              onTotal={(row) => onSource(expenseSourceQuery(totals!, row))}
              key={category ? title : monthly ? 'monthly' : 'group'}
              section={base}
              kind={composition ? 'composition' : monthly ? 'monthly' : isAnalysis ? 'bar' : 'overview'}
              compare={comparison}
              showValues={showValues}
              rateSeries={rates}
              onSource={combined ? (row) => onSource(expenseSourceQuery(base, row)) : source}
            />
          )}
          {projectSplit && (
            <div>
              <h4>游戏项目摊销 · {periodFrom} 按项目汇总</h4>
              {breakdown.error ? (
                <ErrorState error={breakdown.error} retry={() => breakdown.refetch()} />
              ) : breakdown.data ? (
                breakdown.data.sections.map((project) => (
                  <div key={project.id}>
                    {project.truncated && <Alert type="warning" title="项目未全部显示，请缩小筛选范围。" />}
                    <ExpenseCharts
                      section={project}
                      kind="monthly"
                      singleMonth
                      rateSeries={[]}
                      showValues
                      onSource={(row) => onSource(expenseSourceQuery(project, row))}
                    />
                  </div>
                ))
              ) : (
                <Spin />
              )}
            </div>
          )}
          {hasMonthly && (
            <Segmented
              size="small"
              aria-label="表格期间"
              value={monthlyTable ? 'month' : 'summary'}
              options={[
                { label: '月度明细', value: 'month' },
                { label: '期间汇总', value: 'summary' },
              ]}
              onChange={(value) => onControls({ periodSummary: value === 'summary' })}
            />
          )}
          {!paired && (
            <Table<ExpenseRow>
              key={String(monthlyTable)}
              size="small"
              sticky={{ offsetScroll: 0 }}
              rowKey={(row) => JSON.stringify([row.period, row.dimension, row.currency, row.unit])}
              dataSource={monthlyTable ? section.monthly : section.rows}
              pagination={{
                defaultPageSize: monthlyTable ? 12 : 10,
                showSizeChanger: true,
                hideOnSinglePage: true,
              }}
              scroll={{ x: 1050 }}
              columns={[
                ...(monthlyTable ? [{ title: '月份', dataIndex: 'period' }] : []),
                { title: '分析维度', dataIndex: 'dimension', render: (v) => v ?? '未填写／未分类' },
                {
                  title: '金额',
                  align: 'right',
                  render: (_, r) =>
                    r.status === 'READY'
                      ? formatExpenseAmount(r.value)
                      : r.status === 'NO_DATA'
                        ? '本期无记录'
                        : '数据缺失',
                },
                { title: '币种／单位', render: (_, r) => `${r.currency} · ${r.unit}` },
                {
                  title: '构成占比',
                  align: 'right',
                  render: (_, r) => (r.share != null ? `${formatPercentage(r.share)}%` : '—'),
                },
                ...(monthlyTable && !detail && !isAnalysis
                  ? [
                      {
                        title: '当月费用率',
                        align: 'right' as const,
                        render: (_: unknown, r: ExpenseRow) => {
                          const v = rateByPeriod.get(expenseGroup(r) + r.period);
                          return v == null ? '—' : formatPercentage(v) + '%';
                        },
                      },
                    ]
                  : []),
                ...(monthlyTable ? [] : ['previous-year', 'previous-period']).map((mode) => ({
                  title: mode === 'previous-year' ? '同比变动' : '环比变动',
                  align: 'right' as const,
                  render: (_: unknown, r: ExpenseRow) => {
                    const c = r.comparisons?.[mode];
                    return c?.status === 'READY'
                      ? `${formatExpenseAmount(c.change)} / ${c.changeRate != null ? `${formatPercentage(c.changeRate)}%` : '基期为零'}${c.reason ? '（覆盖不齐）' : ''}`
                      : '缺少可比数据';
                  },
                })),
                {
                  title: '操作',
                  render: (_, r) => (
                    <>
                      <Button
                        type="link"
                        size="small"
                        disabled={r.status === 'NO_DATA' || local.isFetching}
                        onClick={() => source(r)}
                      >
                        查看明细
                      </Button>
                      {comparison && r.comparisons?.[comparison]?.value != null && (
                        <Button type="link" size="small" onClick={() => source(r, comparison)}>
                          查看基期
                        </Button>
                      )}
                    </>
                  ),
                },
              ]}
            />
          )}
        </>
      )}
    </section>
  );
}
