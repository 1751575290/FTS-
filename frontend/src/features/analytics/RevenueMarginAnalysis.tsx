import { useState } from 'react';
import { Alert, Button, Select, Table } from 'antd';
import { AnalysisChart } from './AnalysisChart';
import { ExportAction, type ExportOption } from '../datasets/ExportAction';
import { formatDecimal } from '../../components/format';
import type { DataQuery } from '../../api/types';
import type { AnalysisRecord, AnalyticsResult } from './analyticsTypes';

const identity = (row: AnalysisRecord) =>
  JSON.stringify([row.dimensionKey ?? row.dimension, row.currency, row.sourceUnit]);
export function RevenueMarginAnalysis({
  data,
  onDrill,
  sourceQuery,
  exportOptions,
  comparison,
}: {
  data: AnalyticsResult;
  onDrill: (row: AnalysisRecord, previous?: boolean) => void;
  sourceQuery?: (row: AnalysisRecord) => DataQuery | undefined;
  exportOptions: ExportOption[];
  comparison: string;
}) {
  const [selected, setSelected] = useState<string>();
  const all = data.table.filter((row) => row.metric === 'grossMargin');
  const row = all.find((row) => identity(row) === selected);
  const rows = row ? [row] : all;
  const query = row && sourceQuery?.(row);
  const ready =
    comparison === 'previous-year' || comparison === 'previous-period'
      ? rows.filter((row) => row.comparison?.status === 'READY' && row.comparison.change != null)
      : [];
  return (
    <section className="revenue-margin-panel" aria-label="项目毛利变动分析">
      <div className="table-toolbar">
        <h3>项目毛利率{comparison === 'previous-period' ? '环比' : '同比'}变动</h3>
        <div className="table-toolbar-actions">
          <Select
            className="panel-select"
            aria-label="筛选毛利变动项目"
            placeholder="全部项目"
            allowClear
            value={row ? selected : undefined}
            onChange={setSelected}
            options={all.map((row) => ({
              value: identity(row),
              label: `${row.dimension ?? '未归属项目'} · ${row.currency || '—'} · ${row.sourceUnit || '—'}`,
            }))}
          />
          <ExportAction
            compact
            options={
              row ? (query ? [{ dataset: 'revenue_cost', label: '所选项目来源', query }] : []) : exportOptions
            }
          />
        </div>
      </div>
      <p className="small muted">
        本期与{comparison === 'previous-period' ? '上月同期' : '上年同期'}
        比较，以百分点展示毛利率升降；正值为改善，负值为下降。
      </p>
      {!ready.length ? (
        <Alert
          type="info"
          showIcon
          title="暂无可比的项目毛利率数据"
          description={`请选择完整期间；缺少${comparison === 'previous-period' ? '上月同期' : '上年同期'}、固定快照未指定可比版本或分组不完整时，不补零、不判定异常。`}
        />
      ) : (
        <AnalysisChart
          horizontal
          trend={false}
          names={{ grossMargin: comparison === 'previous-period' ? '毛利率环比变动' : '毛利率同比变动' }}
          showValues
          rows={ready.map((row) => ({
            ...row,
            value: row.comparison!.change!,
            unit: '百分点',
            comparison: undefined,
          }))}
          onSelect={(point) => {
            const original = rows.find((row) => identity(row) === identity(point));
            if (original) onDrill(original);
          }}
        />
      )}
      <Table<AnalysisRecord>
        size="small"
        rowKey={identity}
        dataSource={rows}
        pagination={{ pageSize: 10 }}
        scroll={{ x: 700 }}
        columns={[
          { title: '项目／区域', dataIndex: 'dimension', render: (value) => value ?? '未归属项目' },
          {
            title: '币种／来源单位',
            render: (_, row) => `${row.currency || '—'} · ${row.sourceUnit || '—'}`,
          },
          { title: '本期毛利率（%）', align: 'right', render: (_, row) => formatDecimal(row.value) },
          {
            title: comparison === 'previous-period' ? '上月同期（%）' : '上年同期（%）',
            align: 'right',
            render: (_, row) =>
              comparison !== 'none' && row.comparison?.status === 'READY'
                ? formatDecimal(row.comparison.value)
                : '暂无可比数据',
          },
          {
            title: '变动（百分点）',
            align: 'right',
            render: (_, row) =>
              comparison !== 'none' && row.comparison?.status === 'READY'
                ? formatDecimal(row.comparison.change)
                : '—',
          },
          {
            title: '追溯',
            render: (_, row) => (
              <>
                <Button type="link" onClick={() => onDrill(row)}>
                  查看来源明细
                </Button>
                {comparison !== 'none' &&
                  row.comparison?.status === 'READY' &&
                  !!data.comparisonSourceVersions?.length && (
                    <Button type="link" onClick={() => onDrill(row, true)}>
                      查看同期明细
                    </Button>
                  )}
              </>
            ),
          },
        ]}
      />
    </section>
  );
}
