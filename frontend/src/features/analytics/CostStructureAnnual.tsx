import { useState } from 'react';
import { Alert, Button, DatePicker, Select, Spin, Table } from 'antd';
import dayjs from 'dayjs';
import { useQueries } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { DataQuery } from '../../api/types';
import { ErrorState } from '../../components/States';
import { formatDecimal, formatPercentage } from '../../components/format';
import { ExportAction } from '../datasets/ExportAction';
import {
  statusLabels,
  type AnalysisRecord,
  type AnalyticsQuery,
  type AnalyticsResult,
} from './analyticsTypes';
import {
  annualCostQuery,
  costComparisonRows,
  costSourceQuery,
  costVersionsConsistent,
  type AnnualCostResult,
  type CostComparisonRow,
} from './costStructureData';
import { CostStructureCharts } from './CostStructureCharts';

const tableComponents = {
  table: (props: React.ComponentProps<'table'>) => <table {...props} aria-label="年度成本结构明细" />,
};
export function CostStructureAnnual({
  data,
  applied,
  onSource,
}: {
  data: AnalyticsResult;
  applied: AnalyticsQuery;
  onSource: (query: DataQuery) => void;
}) {
  const closingYear = Number(
    (data.scope.periodTo || applied.periodTo || dayjs().format('YYYY-MM')).slice(0, 4),
  );
  const [range, setRange] = useState<[number, number]>([
    Math.min(Number(data.scope.periodFrom?.slice(0, 4) || closingYear), closingYear - 1),
    closingYear,
  ]);
  const [focus, setFocus] = useState(closingYear);
  const validRange = range[1] >= range[0] && range[1] - range[0] < 10;
  const years = validRange ? Array.from({ length: range[1] - range[0] + 1 }, (_, i) => range[0] + i) : [];
  // Fetch the preceding year too so prior-only categories are not lost when the
  // first displayed year is selected. It is not included in the trend/export range.
  const queryYears = validRange ? [range[0] - 1, ...years] : [];
  const queries = queryYears.map((year) => annualCostQuery(applied, data.scope.companyIds, year));
  const requests = useQueries({
    queries: queries.map((query) => ({
      queryKey: ['cost-structure-annual', query],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        api<AnalyticsResult>('/analytics/revenue/query', {
          method: 'POST',
          body: JSON.stringify(query),
          signal,
        }),
      staleTime: 30_000,
    })),
  });
  const allResults: AnnualCostResult[] = requests.flatMap((request, index) =>
    request.data ? [{ year: queryYears[index], query: queries[index], data: request.data }] : [],
  );
  const results = allResults.filter((result) => years.includes(result.year));
  const selected = results.find((result) => result.year === focus) || results.at(-1);
  const pending = requests.some((r) => r.isPending);
  const busy = requests.some((r) => r.isFetching);
  const error = requests.find((r) => r.error)?.error;
  const consistent = costVersionsConsistent(allResults);
  const refresh = () => requests.forEach((r) => void r.refetch());
  const showSource = (annual: AnnualCostResult, row?: AnalysisRecord, previous = false) => {
    if (busy || !consistent) return;
    const query = costSourceQuery(annual, row, previous);
    if (query) onSource(query);
  };
  const currentSource = selected && costSourceQuery(selected);
  const availableSources = results
    .map((result) => costSourceQuery(result))
    .filter((query): query is DataQuery => !!query);
  const fullSource: DataQuery | undefined = availableSources.length
    ? {
        ...availableSources[0],
        periodFrom: `${range[0]}-01`,
        periodTo: `${range[1]}-12`,
        versionIds: [...new Set(availableSources.flatMap((q) => q.versionIds || []))],
        revenueSource: {
          metric: 'cost',
          ruleVersionIds: [
            ...new Set(availableSources.flatMap((q) => q.revenueSource?.ruleVersionIds ?? [])),
          ],
        },
      }
    : undefined;
  const exportFor = (query: DataQuery | undefined) =>
    query ? [{ dataset: 'revenue_cost', label: '成本结构来源明细', query }] : [];
  const fixed = applied.versionIds !== undefined || !!applied.releaseId;
  const changeStatus = (row: AnalysisRecord) =>
    fixed ? '固定快照未指定可比年度' : row.status !== 'READY' ? '本年数据未就绪' : '缺少上年同期数据';
  return (
    <section className="cost-annual-analysis" aria-label="成本结构年度对比">
      <div className="cost-trend-filters">
        <label className="cost-trend-field">
          <span>年度范围</span>
          <DatePicker.RangePicker
            picker="year"
            allowClear={false}
            aria-label="成本结构年度范围"
            value={[dayjs(`${range[0]}-01-01`), dayjs(`${range[1]}-01-01`)]}
            onChange={(dates) => {
              if (dates?.[0] && dates[1]) {
                const next: [number, number] = [dates[0].year(), dates[1].year()];
                setRange(next);
                setFocus(next[1]);
              }
            }}
          />
        </label>
        <span className="small muted">按自然年统计，沿用公司与业务筛选；悬停年度数据点切换上方构成。</span>
      </div>
      {!validRange ? (
        <Alert type="info" title="一次最多比较 10 个年度，请缩小年度范围" />
      ) : error ? (
        <ErrorState error={error} retry={refresh} />
      ) : pending ? (
        <Spin />
      ) : !consistent ? (
        <Alert
          type="warning"
          title="年度数据或规则版本发生变化，请刷新后比较"
          action={<Button onClick={refresh}>刷新年度数据</Button>}
        />
      ) : (
        selected && (
          <>
            {fixed && (
              <Alert
                type="info"
                title="固定快照保留原版本范围；尚未指定可比年度时，变动额和变动比例显示待确认。"
              />
            )}
            {allResults.some((r) => r.data.readiness.groupsTruncated) && (
              <Alert
                type="warning"
                title="当前或比较年度科目分组已截断，对比可能不完整；可导出完整明细核对。"
              />
            )}
            {selected.data.readiness.reasons.length > 0 && (
              <Alert
                type="info"
                title={`${selected.year}年数据状态`}
                description={selected.data.readiness.reasons.join('；')}
              />
            )}
            <section aria-label="年度成本构成">
              <div className="table-toolbar">
                <h3>{selected.year}年成本构成</h3>
                <div className="table-toolbar-actions">
                  <Select
                    aria-label="构成年度"
                    className="panel-select"
                    value={selected.year}
                    onChange={setFocus}
                    options={years.map((year) => ({ value: year, label: `${year}年` }))}
                  />
                  <ExportAction compact options={exportFor(currentSource)} disabled={busy} />
                </div>
              </div>
              <CostStructureCharts
                results={results}
                selected={selected}
                onYear={setFocus}
                onSource={showSource}
                kind="pie"
              />
            </section>
            <section aria-label="年度成本趋势">
              <div className="table-toolbar">
                <h3>成本结构年度趋势</h3>
                <div className="table-toolbar-actions">
                  <span className="small muted">
                    {range[0]}—{range[1]}年
                  </span>
                  <ExportAction compact options={exportFor(fullSource)} disabled={busy} />
                </div>
              </div>
              <CostStructureCharts
                results={results}
                selected={selected}
                onYear={setFocus}
                onSource={showSource}
                kind="line"
              />
            </section>
            <section aria-label="年度成本对比明细">
              <div className="table-toolbar">
                <h3>
                  {selected.year}年成本结构对比 · 上年同期 {selected.year - 1}年
                </h3>
                <ExportAction compact options={exportFor(currentSource)} disabled={busy} />
              </div>
              <Table<CostComparisonRow>
                components={tableComponents}
                size="small"
                rowKey={(row) => JSON.stringify([row.dimension, row.currency, row.sourceUnit])}
                dataSource={costComparisonRows(
                  selected,
                  allResults.find((result) => result.year === selected.year - 1),
                )}
                pagination={{ pageSize: 10 }}
                scroll={{ x: 1100 }}
                columns={[
                  { title: '成本科目', dataIndex: 'dimension', render: (value) => value ?? '未归属科目' },
                  {
                    title: '币种／单位',
                    render: (_, row) => `${row.currency || '—'} · ${row.sourceUnit || row.unit || '—'}`,
                  },
                  {
                    title: `${selected.year}年金额`,
                    align: 'right',
                    render: (_, row) =>
                      row.currentIncomplete
                        ? '本年数据不完整，无法判断是否有记录'
                        : row.priorOnly
                          ? '本年无记录'
                          : formatDecimal(row.value),
                  },
                  {
                    title: '构成占比',
                    align: 'right',
                    render: (_, row) =>
                      row.shareStatus === 'READY' && row.share != null
                        ? `${formatPercentage(row.share)}%`
                        : '—',
                  },
                  {
                    title: `${selected.year - 1}年金额`,
                    align: 'right',
                    render: (_, row) =>
                      row.priorOnly || row.comparison?.status === 'READY'
                        ? formatDecimal(row.comparison?.value)
                        : changeStatus(row),
                  },
                  {
                    title: '同比变动额',
                    align: 'right',
                    render: (_, row) =>
                      row.comparison?.status === 'READY' ? formatDecimal(row.comparison.change) : '—',
                  },
                  {
                    title: '同比变动比例',
                    align: 'right',
                    render: (_, row) =>
                      row.comparison?.status !== 'READY' ? (
                        '—'
                      ) : row.comparison.changeRate == null ? (
                        '基期为零，比例未定义'
                      ) : (
                        <span
                          className={
                            row.comparison.changeRate.startsWith('-') ? 'cost-change-down' : 'cost-change-up'
                          }
                        >
                          {formatPercentage(row.comparison.changeRate)}%
                        </span>
                      ),
                  },
                  { title: '状态', render: (_, row) => statusLabels[row.status] || row.status },
                  {
                    title: '追溯',
                    render: (_, row) => (
                      <>
                        <Button
                          type="link"
                          size="small"
                          disabled={busy || !currentSource || (!!row.priorOnly && !row.currentIncomplete)}
                          onClick={() => showSource(selected, row)}
                        >
                          查看本年明细
                        </Button>
                        {(row.priorOnly || row.comparison?.status === 'READY') && (
                          <Button
                            type="link"
                            size="small"
                            disabled={
                              busy ||
                              !(row.priorOnly
                                ? costSourceQuery(row.priorOnly, row)
                                : costSourceQuery(selected, row, true))
                            }
                            onClick={() =>
                              row.priorOnly ? showSource(row.priorOnly, row) : showSource(selected, row, true)
                            }
                          >
                            查看上年明细
                          </Button>
                        )}
                      </>
                    ),
                  },
                ]}
              />
              <p className="small muted">
                变动比例＝（本年成本－上年同期成本）÷上年同期成本绝对值×100%。金额、占比和比例均取服务端结果；缺失不补零。明细和导出仅包含对应年度筛选范围内的营业成本来源，保留原始金额和指标贡献。
              </p>
            </section>
          </>
        )
      )}
    </section>
  );
}
