import { useState } from 'react';
import { Alert, Button, Select, Table, Tag } from 'antd';
import type { DataQuery } from '../../api/types';
import { ExportAction } from '../datasets/ExportAction';
import { formatDecimal } from '../../components/format';
import type { AnalysisRecord, AnalyticsResult } from './analyticsTypes';
import { AnalysisChart } from './AnalysisChart';
import { RevenueOverviewChart } from './RevenueOverviewChart';

export function RevenueLossProjects({
  data,
  onDrill,
  sourceQuery,
}: {
  data: AnalyticsResult;
  onDrill: (row: AnalysisRecord) => void;
  sourceQuery?: (row: AnalysisRecord) => DataQuery | undefined;
}) {
  const [selected, setSelected] = useState<string>();
  const rows = data.lossProjects || [];
  const rowKey = (row: AnalysisRecord) =>
    JSON.stringify([row.dimensionKey ?? row.dimension, row.currency, row.sourceUnit]);
  const row = rows.find((row) => rowKey(row) === selected);
  const query = row && sourceQuery?.(row);
  const visible = row ? [row] : rows;
  const keys = new Set(visible.map(rowKey));
  const attribution = data.table.filter(
    (item) => keys.has(rowKey(item)) && ['revenue', 'cost', 'grossMargin'].includes(item.metric),
  );
  return (
    <section className="revenue-loss-panel" aria-label="亏损项目分析">
      <div className="table-toolbar">
        <h3>亏损项目与归因核对</h3>
        <Tag>异常阈值待配置</Tag>
        <div className="table-toolbar-actions">
          <Select
            className="panel-select"
            aria-label="筛选亏损项目"
            placeholder="全部亏损项目"
            allowClear
            value={row ? selected : undefined}
            onChange={setSelected}
            options={rows.map((row) => ({
              value: rowKey(row),
              label: `${row.dimension ?? '未归属项目'} · ${row.currency || '—'} · ${row.sourceUnit ?? row.unit}`,
            }))}
          />
          <ExportAction
            compact
            label="导出所选项目来源"
            disabled={!query || data.lossProjectsStatus !== 'READY'}
            options={query ? [{ dataset: 'revenue_cost', label: '所选亏损项目来源', query }] : []}
          />
        </div>
      </div>
      <Alert
        type="info"
        showIcon
        title="按毛利小于零识别；原因需结合收入、成本来源明细核对"
        description="尚未归属项目的成本保留在原分组，不自动分摊。毛利率变化不直接等于经营异常。"
      />
      {data.lossProjectsStatus !== 'READY' ? (
        <p className="small muted">
          数据或规则尚未齐备，或分组超过图表上限；当前不输出完整亏损项目清单，请通过来源明细核对。
        </p>
      ) : (
        <>
          {!!visible.length && (
            <>
              <AnalysisChart
                rows={visible}
                names={{ grossProfit: '亏损项目毛利' }}
                trend={false}
                horizontal
                onSelect={onDrill}
              />
              <h3>亏损项目收入、成本与毛利率对比</h3>
              <RevenueOverviewChart
                rows={attribution}
                dimension={
                  visible.some((row) => row.dimensionFilters?.length) ? 'projectRegion' : 'projectName'
                }
                trend={false}
                onSelect={onDrill}
              />
            </>
          )}
          <Table<AnalysisRecord>
            size="small"
            pagination={false}
            dataSource={visible}
            scroll={{ x: 650 }}
            rowKey={rowKey}
            locale={{ emptyText: '当前完整分析范围内没有毛利为负的分组' }}
            columns={[
              { title: '项目／区域', dataIndex: 'dimension', render: (value) => value ?? '未归属项目' },
              { title: '币种／单位', render: (_, row) => `${row.currency} · ${row.sourceUnit ?? row.unit}` },
              {
                title: '毛利',
                align: 'right',
                render: (_, row) => <span className="numeric negative">{formatDecimal(row.value)}</span>,
              },
              {
                title: '毛利变动额',
                align: 'right',
                render: (_, row) => formatDecimal(row.comparison?.change),
              },
              {
                title: '核对',
                render: (_, row) => (
                  <Button type="link" size="small" onClick={() => onDrill(row)}>
                    核对收入成本明细
                  </Button>
                ),
              },
            ]}
          />
        </>
      )}
    </section>
  );
}
