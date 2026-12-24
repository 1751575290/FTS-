import { useState } from 'react';
import { Button, Drawer, Flex, Input, Table, Typography } from 'antd';

// Display references only. Never substitute these candidates for source account codes.
const assets = new Map([
  ['长期股权投资', ['1524', '长期股权投资']],
  ['其他非流动金融资产', ['1529', '以公允价值计量且其变动计入当期损益的金融资产（超过1年）']],
  ['交易性金融资产', ['1101', '以公允价值计量且其变动计入当期损益的金融资产（1年以内）']],
  ['其他权益工具', ['1530', '以公允价值计量且其变动计入其他综合收益的非交易性权益工具投资']],
]);
export function assetHint(label?: string | null) {
  const code = assets.get(label ?? '')?.[0];
  return code ? '参考 ' + code : '';
}
export const components = [
  ['income', '6111 投资收益', '#377983'],
  ['fair', '6101 公允价值变动收益', '#525f7a'],
  ['loss', '6701 资产减值损失', '#bf4651'],
] as const;
const operations = new Map([
  ['revenue', '6001 主营业务收入、6051 其他业务收入'],
  ['cost', '6401 主营业务成本、6402 其他业务成本'],
  ['销售费用', '6601 销售费用'],
  ['管理费用', '6602 管理费用'],
  ['研发费用', '6603 研发费用'],
  ['财务费用', '6604 财务费用'],
]);
export function metricHint(key: string) {
  const text = operations.get(key);
  return text ? '核对参考 · ' + text + '。以明细的实际科目编码为准。' : '';
}
const entries = [
  ...Array.from(assets, ([label, [code, name]]) => ['投资资产', label, code + ' ' + name]),
  ['投资资产', '累计减值准备（余额）', '1525 长期股权投资减值准备'],
  ...components.map(([, name]) => ['投资损益', '年度利润影响分项', name]),
  ...Array.from(operations, ([key, name]) => [
    key === 'cost' || key === 'revenue' ? '收入成本' : '期间费用',
    key === 'cost' ? '营业成本' : key === 'revenue' ? '营业收入' : key,
    name,
  ]),
  ['减值', '应收账款', '1122 应收账款 → 67010101 应收账款坏账损失'],
  ['减值', '其他应收款', '1231 其他应收款 → 67010102 其他应收款坏账损失'],
  ['减值', '长期应收款', '1532 长期应收款 → 67010104 长期应收款坏账损失'],
  ['减值', '长期股权投资', '1524 长期股权投资 → 670104 长期股权投资减值损失'],
  ['减值', '无形资产', '1701 无形资产 → 670107 无形资产减值损失'],
  ['减值', '开发支出', '530101 资本化支出 → 670110 开发支出减值损失'],
  ['减值', '商誉', '1711 商誉 → 670108 商誉减值损失'],
  ['税务', '负债余额', '2221 应交税费'],
  ['税务', '当期损益', '6801 所得税费用'],
].map(([group, label, reference]) => ({ group, label, reference }));
const scopes = {
  investment: ['投资资产', '投资损益', '减值'],
  impairment: ['减值', '投资资产'],
  tax: ['税务'],
  operating: ['收入成本', '期间费用', '投资损益', '税务'],
};
type Scope = keyof typeof scopes;
export function AccountGuide({ scope }: { scope?: Scope }) {
  const [search, setSearch] = useState('');
  const rows = entries.filter(
    ({ group, label, reference }) =>
      (!scope || scopes[scope].includes(group)) &&
      [group, label, reference].some((s) => s.includes(search.trim())),
  );
  return (
    <div className="surface-body">
      <p className="small muted">
        会计科目表 2026-12-06 · 常用科目核对参考。公司与账簿归属以已核准的映射为准，此处不参与取数或计算。
      </p>
      {scope === 'tax' && <p>实缴税额按税务月报核对，不能用应交税费余额或所得税费用替代。</p>}
      {scope === 'investment' && (
        <p>同一被投企业可能涉及多个资产科目。减值准备为余额，年度利润影响仅看本期损失。</p>
      )}
      <Flex className="account-guide-toolbar" align="center" justify="space-between" gap={12} wrap>
        <Input
          allowClear
          aria-label="搜索参考科目"
          placeholder="搜索编码、科目或报表项目"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Typography.Text type="secondary" className="small">
          共 {rows.length} 项参考
        </Typography.Text>
      </Flex>
      <Table
        size="small"
        rowKey="reference"
        pagination={false}
        dataSource={rows}
        columns={[
          { title: '板块', dataIndex: 'group', width: 88 },
          { title: '报表项目', dataIndex: 'label', width: 155 },
          { title: '参考科目', dataIndex: 'reference' },
        ]}
      />
    </div>
  );
}
export function AccountButton({ scope }: { scope: Scope }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="small" onClick={() => setOpen(true)}>
        科目对照
      </Button>
      <Drawer title="会计科目对照" size={680} open={open} onClose={() => setOpen(false)} destroyOnHidden>
        <AccountGuide scope={scope} />
      </Drawer>
    </>
  );
}
