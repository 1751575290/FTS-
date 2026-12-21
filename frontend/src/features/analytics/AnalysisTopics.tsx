import { Button, Space, Tooltip } from 'antd';
import type { Dataset } from '../../api/types';
import { primaryDataset, type AnalyticsQuery } from './analyticsTypes';

interface Topic {
  label: string;
  metrics: string[];
  dimensions: string[];
}
const topics: Record<string, Topic[]> = {
  revenue: [
    {
      label: '收入成本总览',
      metrics: ['revenue', 'cost', 'grossProfit', 'grossMargin'],
      dimensions: ['period'],
    },
    {
      label: '营业收入分析',
      metrics: ['revenue'],
      dimensions: ['customerName', 'counterpartyName', 'customerId'],
    },
    { label: '营业成本分析', metrics: ['cost'], dimensions: ['category', 'accountName', 'accountCode'] },
    { label: '毛利分析', metrics: ['grossProfit', 'grossMargin'], dimensions: ['projectName', 'projectId'] },
  ],
  expense: [
    {
      label: '月度费用构成',
      metrics: ['expense'],
      dimensions: ['specialName', 'accountLevel1', 'accountName'],
    },
    { label: '费用率与趋势', metrics: ['expense', 'expenseRatio'], dimensions: ['period'] },
    { label: '部门费用', metrics: ['expense'], dimensions: ['departmentName', 'departmentId'] },
    { label: '供应商费用', metrics: ['expense'], dimensions: ['counterpartyName', 'counterpartyId'] },
    { label: '预算项目专项', metrics: ['expense'], dimensions: ['budgetItemName', 'budgetItemCode'] },
    { label: '固定与变动费用', metrics: ['expense'], dimensions: ['costBehavior'] },
  ],
  investment: [
    { label: '投资资产构成', metrics: ['carryingValue'], dimensions: ['category', 'accountName'] },
    { label: '利润影响', metrics: ['investmentPnl'], dimensions: ['period'] },
    { label: '基金管理', metrics: ['fundCarryingValue'], dimensions: ['fundId'] },
    {
      label: '投资项目分析',
      metrics: ['carryingValue', 'topConcentration'],
      dimensions: ['investeeName', 'investeeId'],
    },
  ],
};

export function AnalysisTopics({
  module,
  datasets,
  draft,
  onChange,
}: {
  module: string;
  datasets: Dataset[];
  draft: AnalyticsQuery;
  onChange: (query: AnalyticsQuery) => void;
}) {
  return (
    <section className="analysis-topics" aria-label="业务分析专题">
      <div className="section-note">分析专题 · 选择后点击“应用分析条件”</div>
      <Space wrap>
        {(topics[module] || []).map((topic) => {
          const target = primaryDataset(module, topic.metrics);
          const fields =
            datasets.find((dataset) => dataset.id === target && dataset.module === module)?.fields || [];
          const dimension = topic.dimensions.find((key) => fields.some((field) => field.key === key));
          const otherDataset = target !== primaryDataset(module, draft.metricIds);
          const reason = !dimension
            ? '当前数据集尚未提供此专题所需字段'
            : otherDataset &&
                (draft.versionIds !== undefined ||
                  draft.filters.some((filter) => !fields.some((field) => field.key === filter.field)))
              ? '当前固定版本或明细条件不适用于该专题，请先返回对应数据范围'
              : undefined;
          const selected =
            draft.dimension === dimension && draft.metricIds.join(',') === topic.metrics.join(',');
          return (
            <Tooltip key={topic.label} title={reason}>
              <Button
                disabled={!!reason}
                aria-pressed={selected}
                type={selected ? 'primary' : 'default'}
                onClick={() =>
                  onChange({ ...draft, metricIds: [...topic.metrics], dimension: dimension!, page: 1 })
                }
              >
                {topic.label}
              </Button>
            </Tooltip>
          );
        })}
      </Space>
    </section>
  );
}
