import { Table, Button } from 'antd';

import type { DataQuery } from '../../api/types';
import { EmptyState } from '../../components/States';
import { CompositionBars } from './CompositionBars';
import { overviewMonths } from './ExpenseCharts';
import { formatPercentage } from '../../components/format';
import { formatExpenseAmount, expenseGroup, expenseSourceQuery } from './expenseData';
import type { ExpenseResult, ExpenseRow, ExpenseSection } from './expenseTypes';

const names = ['固定成本', '变动成本'] as const;

export function pairedSource(section: ExpenseSection): DataQuery {
  return {
    ...section.query,
    filters: [...section.query.filters, { field: 'costBehavior', operator: 'in', value: names }],
  };
}
export function BehaviorComparison({
  section,
  showLabels,
  onSource,
}: {
  section: ExpenseSection;
  showLabels: boolean;
  onSource: (query: DataQuery) => void;
}) {
  const rows = section.pairedMonthly ?? [];
  const sources = new Map<ExpenseRow, string>(rows.map((r) => [r, r.costBehavior]));
  if (!rows.length)
    return <EmptyState description="所选范围没有固定或变动成本记录，可切换月度构成查看其他性态。" />;
  const drill = (row: ExpenseRow) =>
    onSource(
      expenseSourceQuery(
        {
          ...section,
          dimension: 'expenseAccountLevel2',
          query: {
            ...section.query,
            filters: [
              ...section.query.filters,
              { field: 'costBehavior', operator: 'eq', value: sources.get(row)! },
            ],
          },
        },
        row,
      ),
    );
  const months = overviewMonths(section);
  const buckets = new Map<string, ExpenseRow[]>();
  for (const row of rows) {
    if (!row.period) continue;
    const list = buckets.get(row.period) ?? [];
    list.push(row);
    buckets.set(row.period, list);
  }
  return (
    <>
      {[...new Set(rows.map(expenseGroup))].map((key) => (
        <CompositionBars
          key={key}
          rows={rows.filter((r) => expenseGroup(r) === key)}
          months={months}
          title="固定与变动成本月度分组百分比堆积"
          share
          percentageLabels={showLabels}
          paired={{ names, stackOf: (r) => sources.get(r)! }}
          onSource={drill}
        />
      ))}
      <Table<ExpenseRow>
        size="small"
        rowKey={(r) => JSON.stringify([r.period, sources.get(r)!, r.dimension, r.currency, r.unit])}
        dataSource={months.flatMap((m) => buckets.get(m) ?? [])}
        pagination={{ defaultPageSize: 12, hideOnSinglePage: true, showSizeChanger: true }}
        columns={[
          { title: '月份', dataIndex: 'period' },
          { title: '成本性态', render: (_, r) => sources.get(r)! },
          { title: '二级科目', render: (_, r) => r.dimension ?? '未分类' },
          {
            title: '金额',
            align: 'right',
            render: (_, r) => (r.status === 'READY' && r.value != null ? formatExpenseAmount(r.value) : '—'),
          },
          { title: '币种／单位', render: (_, r) => r.currency + ' · ' + r.unit },
          {
            title: '占两类合计',
            align: 'right',
            render: (_, r) => (r.share == null ? '—' : formatPercentage(r.share) + '%'),
          },
          {
            title: '操作',
            render: (_, r) => (
              <Button type="link" size="small" onClick={() => drill(r)}>
                查看明细
              </Button>
            ),
          },
        ]}
      />
    </>
  );
}
