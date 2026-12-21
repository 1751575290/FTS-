import type { ComponentProps } from 'react';
import { Button, Descriptions, Drawer, Table, Tag, Timeline } from 'antd';
import type { DataRow } from '../../api/types';
import { formatDecimal } from '../../components/format';
import { taxText, type TaxResult } from './taxData';
import { taxReports, type TaxReport } from './taxReports';

const components = {
  table: (props: ComponentProps<'table'>) => <table {...props} aria-label="税务数据明细" />,
};
export function TaxRecords({
  result,
  report,
  cases,
  onSelect,
  onPage,
  embedded = false,
}: {
  result: TaxResult;
  report?: TaxReport;
  cases: boolean;
  onSelect: (row: DataRow) => void;
  onPage: (page: number) => void;
  embedded?: boolean;
}) {
  const textColumn = (title: string, key: string, width?: number) => ({
    title,
    key,
    width,
    render: (_: unknown, row: DataRow) => taxText(row, key) || '—',
  });
  return (
    <section className={embedded ? undefined : 'surface'}>
      {!embedded && (
        <div className="table-toolbar">
          <strong>{cases ? '税务事项台账' : `${report?.label || '全部指标'} · 数据明细`}</strong>
          <span className="muted">共 {result.total} 条 · 空白不视为零</span>
        </div>
      )}
      <Table<DataRow>
        components={components}
        size="small"
        rowKey="id"
        scroll={{ x: cases ? 1180 : 1280 }}
        dataSource={result.items}
        pagination={{
          current: result.page,
          pageSize: result.pageSize,
          total: result.total,
          showSizeChanger: false,
          onChange: onPage,
        }}
        columns={[
          {
            title: '公司',
            key: 'company',
            width: 140,
            render: (_, row) => taxText(row, 'companyName') || taxText(row, 'companyId'),
          },
          textColumn('报告期间', 'period', 100),
          textColumn('分类', 'category', 130),
          ...(cases
            ? [
                textColumn('事项说明', 'description', 210),
                textColumn('责任人', 'owner', 130),
                textColumn('状态', 'status', 90),
                textColumn('截止日期', 'dueOn', 115),
                textColumn('里程碑', 'milestone', 130),
              ]
            : [
                {
                  title: '分析专题',
                  key: 'report',
                  width: 160,
                  render: (_: unknown, row: DataRow) =>
                    taxReports.find((item) => item.key === row.values.report)?.label ||
                    taxText(row, 'report'),
                },
                {
                  title: '指标',
                  key: 'metric',
                  width: 160,
                  render: (_: unknown, row: DataRow) =>
                    taxReports
                      .find((item) => item.key === row.values.report)
                      ?.fields.find((field) => field.key === row.values.metric)?.label ||
                    taxText(row, 'metric'),
                },
                {
                  title: '源值',
                  key: 'value',
                  width: 125,
                  render: (_: unknown, row: DataRow) => formatDecimal(row.values.value as string | null),
                },
                textColumn('币种', 'currency', 80),
                textColumn('单位', 'unit', 80),
                textColumn('原表期间／年度', 'sourcePeriod', 140),
              ]),
          textColumn('来源位置', 'sourceCell', 100),
          {
            title: '操作',
            key: 'action',
            width: 105,
            fixed: 'right',
            render: (_, row) => (
              <Button type="link" size="small" onClick={() => onSelect(row)}>
                查看来源
              </Button>
            ),
          },
        ]}
      />
    </section>
  );
}

export function TaxMilestones({ rows, onSelect }: { rows: DataRow[]; onSelect: (row: DataRow) => void }) {
  return (
    <section className="surface tax-content">
      <h2>事项与里程碑</h2>
      <Timeline
        items={rows.map((row) => ({
          color: taxText(row, 'status') === '已完成' ? 'gray' : 'orange',
          title:
            taxText(row, 'dueOn') ||
            (taxText(row, 'sourcePeriod') ? '原表期间 ' + taxText(row, 'sourcePeriod') : '截止日期待补充'),
          content: (
            <div>
              <Button type="link" onClick={() => onSelect(row)}>
                {taxText(row, 'description')}
              </Button>
              <Tag>{taxText(row, 'status')}</Tag>
              <div>{taxText(row, 'milestone') || '里程碑待补充'}</div>
              <div className="muted small">
                {taxText(row, 'companyName') || taxText(row, 'companyId')} ·{' '}
                {taxText(row, 'owner') || '责任人待补充'}
              </div>
            </div>
          ),
        }))}
      />
    </section>
  );
}

export function TaxDemoSource({ row, onClose }: { row?: DataRow; onClose: () => void }) {
  return (
    <Drawer title="演示来源明细" open={!!row} onClose={onClose} size={560}>
      <Tag color="orange">演示样例 · 不对应原始财务文件</Tag>
      {row && (
        <Descriptions
          column={1}
          size="small"
          bordered
          items={Object.entries(row.values).map(([key, value]) => ({
            key,
            label:
              (
                {
                  companyName: '公司',
                  companyId: '公司编码',
                  period: '报告期间',
                  sourcePeriod: '原表期间',
                  sourceFile: '来源文件',
                  sourceSheet: '工作表',
                  sourceCell: '单元格',
                  value: '源值',
                  metric: '指标键',
                  category: '分类',
                  unit: '单位',
                  currency: '币种',
                  basis: '取数说明',
                  description: '事项说明',
                  owner: '责任人',
                  status: '状态',
                  dueOn: '截止日期',
                  milestone: '里程碑',
                } as Record<string, string>
              )[key] || key,
            children: String(value ?? '—'),
          }))}
        />
      )}
    </Drawer>
  );
}
