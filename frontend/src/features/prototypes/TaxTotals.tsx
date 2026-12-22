import { Alert, Table } from 'antd';
import type { TaxResult, TaxTotal } from './taxData';
import { taxReports } from './taxReports';
import { formatDecimal } from '../../components/format';

export function TaxTotals({ result }: { result: TaxResult }) {
  if (result.summaryTruncated) return <Alert type="info" title="汇总超过 500 组，请按月份或分类缩小范围" />;
  if (!result.summary?.length) return null;
  return (
    <section className="surface data-panel" aria-label="公司汇总表">
      <div className="table-toolbar panel-toolbar">
        <h3>公司汇总</h3>
        <span className="muted small">仅合计同口径已报公司 · 比例按公司查看 · 下方图表保留分列来源</span>
      </div>
      <Table<TaxTotal>
        size="small"
        scroll={{ x: 940 }}
        rowKey={(r) => JSON.stringify(r)}
        dataSource={result.summary}
        pagination={result.summary.length > 6 ? { pageSize: 6, showSizeChanger: false } : false}
        columns={[
          { title: '报告月', dataIndex: 'period' },
          {
            title: '指标',
            render: (_, r) =>
              taxReports.find((t) => t.key === r.report)?.fields.find((f) => f.key === r.metric)?.label ||
              r.metric,
          },
          { title: '来源分类', dataIndex: 'category' },
          { title: '覆盖公司', dataIndex: 'companies', align: 'right' },
          {
            title: '合计',
            align: 'right',
            render: (_, r) => (r.value == null ? r.status : <b>{formatDecimal(r.value)}</b>),
          },
          { title: '币种 / 单位', render: (_, r) => [r.currency, r.unit].filter(Boolean).join(' · ') },
          { title: '源表期间', dataIndex: 'sourcePeriod' },
          { title: '取数口径', dataIndex: 'basis' },
        ]}
      />
    </section>
  );
}
