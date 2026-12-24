import { useState } from 'react';
import { Alert, Button, Drawer, Input, Table, Tag } from 'antd';
import { ProfileOutlined } from '@ant-design/icons';
import type { Field } from '../../api/types';

const revenueNotes: Record<string, string> = {
  originalAmount: 'R 列固定本位币金额；与人民币金额独立保留。',
  amount: 'S 列人民币金额，读取原表公式缓存 ROUND(R × T, 2)，不在页面重算。',
  fxRate: 'T 列固定汇率快照，随源数据版本保存。外部快照来源/日期口径待补充，不替换为实时汇率。',
  mappedRelationship: 'U 列：按客户名称查询映射关系 A:B。缺失映射不能自动当作第三方。',
  mappedGameType: 'V 列：按原始游戏分类查询映射关系 N:O。公式缓存与固定值分别保留。',
  mappedRegion: 'W 列：按游戏名称查询映射关系 T:U。公式缓存与固定值分别保留。',
  originalRelationship: 'J 列原始关联方字段，与 U 列映射关联关系独立保留。',
  originalGameClassification: 'M 列原始游戏分类，与 V 列映射游戏类型独立保留。',
  customerRegion: 'I 列客户区域，与 W 列游戏映射区域独立保留。',
};
export function DataFieldGuide({ fields, dataset }: { fields: Field[]; dataset: string }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const revenue = dataset === 'revenue_cost';
  const originals = fields.filter((field) => field.sourceColumn !== undefined).length;
  return (
    <>
      <Button icon={<ProfileOutlined />} onClick={() => setOpen(true)}>
        字段与取数口径
      </Button>
      <Drawer title="字段与取数口径" open={open} onClose={() => setOpen(false)} size={850}>
        <p>
          共 {fields.length} 个字段 · {originals} 个源表字段 · 原始值、公式缓存和来源行均可追溯。
        </p>
        {revenue && (
          <Alert
            type="info"
            showIcon
            title="收入成本主表 · 月度全量更新"
            description="普通查询读取所选范围内各分区最新生效版本；下钻读取分析固定版本。新文件覆盖其包含的公司和期间，未出现的保留，旧版本可追溯。修正通过重新导入完成。"
          />
        )}
        <Input.Search
          aria-label="搜索字段口径"
          placeholder="搜索字段名称、字段编码"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          allowClear
          className="data-field-search"
        />
        <Table<Field>
          size="small"
          rowKey="key"
          pagination={false}
          scroll={{ x: 740 }}
          dataSource={fields.filter((field) =>
            `${field.label} ${field.key}`.toLowerCase().includes(search.toLowerCase()),
          )}
          columns={[
            {
              title: '来源',
              width: 80,
              render: (_, field) =>
                field.sourceColumn !== undefined ? `第 ${field.sourceColumn} 列` : <Tag>补充</Tag>,
            },
            {
              title: '字段',
              width: 150,
              render: (_, field) => (
                <>
                  <strong>{field.label}</strong>
                  <div className="small muted">{field.key}</div>
                </>
              ),
            },
            {
              title: '类型',
              dataIndex: 'type',
              width: 80,
              render: (value) =>
                ({ decimal: '数值', string: '文本', period: '期间', date: '日期' })[value as string] || value,
            },
            {
              title: '取数与核对说明',
              render: (_, field) => (
                <>
                  {(revenue && revenueNotes[field.key]) || field.description || '保留原表提供的值。'}
                  {field.required && <Tag>必填</Tag>}
                </>
              ),
            },
          ]}
        />
        {revenue && (
          <p className="small muted">
            使用本模块固定导入模板：23 个原始字段完整保留，另补充核算账簿、金额单位和报表币种。
            导入不执行上传公式；请保留 Excel
            已计算的缓存值。缺失值、零值、映射失败分别校验，阻断错误未处理前整批不会生效。
          </p>
        )}
      </Drawer>
    </>
  );
}
