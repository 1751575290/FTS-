import { useState, type ComponentProps } from 'react';
import { Input, Table, Tag } from 'antd';
import type { TaxField, TaxReport } from './taxReports';

const tableComponents = {
  table: (props: ComponentProps<'table'>) => <table {...props} aria-label="税务指标结构" />,
};

export function TaxFieldTable({ report }: { report: TaxReport }) {
  const [search, setSearch] = useState('');
  const [draftSearch, setDraftSearch] = useState('');
  const fields = report.fields.filter((field) =>
    `${field.label} ${field.source} ${field.summary}`.includes(search),
  );
  return (
    <section className="surface">
      <div className="table-toolbar">
        <div className="table-title">
          {report.label} · 指标口径<Tag>待规则确认</Tag>
        </div>
        <Input.Search
          className="tax-search"
          type="search"
          aria-label="查询税务指标"
          placeholder="查询指标或取数规则"
          value={draftSearch}
          onChange={(event) => setDraftSearch(event.target.value)}
          allowClear
          onSearch={(value) => setSearch(value.trim())}
          enterButton="查询"
        />
      </div>
      <Table<TaxField>
        size="small"
        pagination={false}
        rowKey="key"
        dataSource={fields}
        scroll={{ x: 850 }}
        components={tableComponents}
        columns={[
          { title: '指标', dataIndex: 'label' },
          { title: '格式', dataIndex: 'format', width: 85 },
          { title: '取数来源', dataIndex: 'source' },
          { title: '汇总方式', dataIndex: 'summary' },
          { title: '状态', render: () => <Tag>待规则确认</Tag>, width: 125 },
        ]}
      />
      <div className="table-footnote">
        来源结构：{report.source}
        。按公司、期间、指标或事项保留记录；金额、比例与事项文本分别存储，保留原始单元格和版本。空白不视为零。
      </div>
    </section>
  );
}
