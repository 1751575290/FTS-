import { Flex, Tag } from 'antd';
import type { DataResult, Field } from '../../api/types';
import { formatDecimal } from '../../components/format';
import { metricNames } from '../analytics/analyticsTypes';

const derived = (metric: string) => metric === 'grossProfit' || metric === 'grossMargin';

export function sourceFields(metric: string, fields: Field[]): Field[] {
  const priority = [
    'period',
    'projectName',
    'amount',
    'amountCurrency',
    'unit',
    'accountName',
    'companyName',
  ];
  return [
    { key: 'sourceKind', label: '指标分类', type: 'string', derived: true },
    {
      key: 'metricContribution',
      label: derived(metric) ? '毛利贡献' : '计入金额',
      type: 'decimal',
      derived: true,
    },
    ...priority.flatMap((key) => fields.filter((field) => field.key === key)),
    ...fields.filter((field) => !priority.includes(field.key)),
  ];
}

export function RevenueReconciliation({
  metric,
  groups,
}: {
  metric: string;
  groups: DataResult['totalsByCurrency'];
}) {
  return (
    <Flex vertical gap={6}>
      <span>
        {derived(metric)
          ? '收入减成本，按规则方向列示每笔贡献。'
          : '仅含符合分类规则的记录，计入金额已按规则调整方向。'}
        合计覆盖当前筛选的全部记录。
      </span>
      {groups?.map(({ currency, unit, totals }, index) => (
        <Flex key={index} wrap gap={8} align="center" className="numeric">
          <Tag>
            {currency || '币种待确认'} · {unit || '单位待确认'}
          </Tag>
          {derived(metric) ? (
            <>
              <span>收入 {formatDecimal(totals.revenue)}</span>
              <span>成本 {formatDecimal(totals.cost)}</span>
              <strong>毛利 {formatDecimal(totals.metricContribution)}</strong>
              <span>毛利率 {totals.grossMargin == null ? '—' : formatDecimal(totals.grossMargin) + '%'}</span>
            </>
          ) : (
            <strong>
              {metricNames[metric]} {formatDecimal(totals.metricContribution)}
            </strong>
          )}
        </Flex>
      ))}
    </Flex>
  );
}
