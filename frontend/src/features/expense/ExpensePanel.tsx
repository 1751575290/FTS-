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
import { categorySlice, expenseGroup, expenseSourceQuery } from './expenseData';
import type { ExpenseRequest, ExpenseResult, ExpenseRow, ExpenseSection } from './expenseTypes';

export function ExpensePanel({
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
  const { period, showValues = false, behavior, monthly = false } = controls;
  const isAnalysis = request.view === 'special' || request.view === 'behavior';
  const comparison = isAnalysis && !monthly ? controls.comparison : undefined;
  const composition = !!category && !!controls.composition;
  const detail = composition && category !== compositionSummary;
  const title = category ? category + (composition ? '月度构成' : '金额与占比') : initial.title;
  const localRequest = {
    ...request,
    view: detail ? 'composition' : request.view,
    scope: {
      ...request.scope,
      ...(period ? { periodFrom: period[0], periodTo: period[1] } : {}),
      filters: [
        ...request.scope.filters,
        ...(behavior
          ? [{ field: 'costBehavior', operator: 'eq', value: behavior === '未分类' ? null : behavior }]
          : []),
      ],
    },
  };
  const local = useQuery({
    queryKey: ['analytics', 'expense', 'panel', localRequest],
    enabled: detail || !!period || !!behavior,
    queryFn: ({ signal }) =>
      api<ExpenseResult>('/analytics/expense/workspace', {
        method: 'POST',
        body: JSON.stringify(localRequest),
        signal,
      }),
  });
  const base =
    detail || period || behavior
      ? local.data?.sections.find((s) => s.id === (detail ? category : initial.id))
      : initial;
  const section = base && category && !composition ? categorySlice(base, category) : base;
  const rates =
    category && !composition
      ? (section?.monthly ?? []).map((row) => ({
          dimension: row.period!,
          currency: row.currency,
          sourceUnit: row.unit,
          value: row.share ?? null,
        }))
      : (local.data?.rateSeries ?? rateSeries);
  const hasMonthly = !isAnalysis || monthly;
  const monthlyTable = hasMonthly && !controls.periodSummary;
  const rateByPeriod = new Map(rates.map((row) => [expenseGroup(row) + row.dimension, row.value]));
  if (local.error) return <ErrorState error={local.error} retry={() => local.refetch()} />;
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
          {category && category !== compositionSummary && (
            <Segmented
              aria-label="费用构成视图"
              value={composition ? 'detail' : 'trend'}
              options={[
                { label: '金额与占比', value: 'trend' },
                { label: '二级科目构成', value: 'detail' },
              ]}
              onChange={(value) => onControls({ composition: value === 'detail', periodSummary: false })}
            />
          )}
          {composition && (
            <Segmented
              aria-label="构成展示方式"
              options={['热力表', '柱状图']}
              value={controls.compositionBars ? '柱状图' : '热力表'}
              onChange={(v) => onControls({ compositionBars: v === '柱状图' })}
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
          {isAnalysis && !monthly && (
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
          <Checkbox checked={showValues} onChange={(e) => onControls({ showValues: e.target.checked })}>
            {composition ? '显示占比' : '显示数字'}
          </Checkbox>
          <Button size="small" disabled={!section || local.isFetching} onClick={() => source()}>
            数据明细
          </Button>
          <ExportAction
            compact
            disabled={!section || local.isFetching}
            options={
              section ? [{ dataset: 'expense', label: title, query: expenseSourceQuery(section) }] : []
            }
          />
        </div>
      </div>
      {!section ? (
        <Spin />
      ) : (
        <>
          {section.truncated && (
            <Alert type="warning" title="分组已截断，请缩小范围；导出包含筛选状态下全部明细。" />
          )}
          {!category && !isAnalysis && (period ? local.data?.rateCoverageNotice : trendNotice) && (
            <div className="small muted">
              月度趋势 · {period ? local.data?.rateCoverageNotice : trendNotice}
            </div>
          )}
          <ExpenseCharts
            compositionBars={controls.compositionBars}
            key={category ? title : monthly ? 'monthly' : 'group'}
            section={section}
            kind={composition ? 'composition' : monthly ? 'monthly' : isAnalysis ? 'bar' : 'overview'}
            lineLabel={category && !composition ? category + '占比' : '费用率'}
            compare={comparison}
            showValues={showValues}
            rateSeries={rates}
            onSource={source}
          />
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
              ...(monthlyTable && !category && !isAnalysis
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
        </>
      )}
    </section>
  );
}
