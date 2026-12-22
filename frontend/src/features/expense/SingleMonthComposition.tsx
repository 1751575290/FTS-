import { Alert } from 'antd';
import { formatPercentage } from '../../components/format';
import type { DataQuery } from '../../api/types';
import { EmptyState } from '../../components/States';
import { ExpenseTreemap } from './ExpenseTreemap';
import { ExpenseMatrix } from './ExpenseMatrix';
import { expenseGroup, expenseSourceQuery } from './expenseData';
import type { ExpenseRow, ExpenseSection } from './expenseTypes';

export function SingleMonthComposition({
  sections,
  rateByPeriod,
  bars,
  share,
  onSource,
}: {
  sections: ExpenseSection[];
  rateByPeriod: ReadonlyMap<string, string | null>;
  bars?: boolean;
  share: boolean;
  onSource: (query: DataQuery) => void;
}) {
  const groups = new Map<string, ExpenseRow[]>();
  const parent = new Map<ExpenseRow, ExpenseSection>();
  for (const section of sections) {
    for (const row of section.monthly) {
      const key = expenseGroup(row);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(row);
      parent.set(row, section);
    }
  }
  if (!groups.size) return <EmptyState description="当月暂无二级科目数据" />;
  const Chart = bars ? ExpenseTreemap : ExpenseMatrix;
  return (
    <>
      {sections.some((s) => s.truncated) && (
        <Alert type="warning" title="部分二级科目未展示，请缩小筛选范围。" />
      )}
      <div className="small muted">占比按各自费用类别的当月合计计算。</div>
      {Array.from(groups, ([key, rows]) => (
        <section key={key} className="expense-chart-group">
          <strong title="当月四项期间费用合计 ÷ 当月营业收入">
            当月费用率　{formatPercentage(rateByPeriod.get(key + rows[0].period))}
            {rateByPeriod.get(key + rows[0].period) != null ? '%' : ''}
          </strong>
          <Chart
            title="四项期间费用二级科目构成"
            rows={rows}
            share={share}
            months={sections.map((s) => s.id)}
            categoryOf={(row) => parent.get(row)!.id}
            onSource={(row) => onSource(expenseSourceQuery(parent.get(row)!, row))}
          />
        </section>
      ))}
    </>
  );
}
