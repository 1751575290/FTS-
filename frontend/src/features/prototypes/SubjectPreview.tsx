import { AccountButton } from '../AccountGuide';
import { useState } from 'react';
import { Button, Table, Tabs, Tag, Space, Input, Segmented } from 'antd';
import { TopicChart } from './TopicChart';
import { FinancialChart } from '../../components/FinancialChart';

const accounts = ['应收账款', '其他应收款', '长期应收款', '长期股权投资', '无形资产', '开发支出', '商誉'];
const topics: Record<string, string[]> = {
  consolidation: ['核心经营', '利润构成', '趋势对比', '抵销核对', '合并质量'],
  entities: ['主体排名', '经营画像', '质量检查'],
  impairment: ['减值总览', ...accounts],
};
type Data = { titles: string; rows: (string | number)[][] };
const bridge = [
  ['收入', 0, 300, 260],
  ['成本', 120, -180, -155],
  ['费用', 50, -70, -60],
  ['投资收益', 50, 12, 10],
  ['减值', 56, -6, -5],
  ['所得税', 46, -10, -9],
  ['净利润', 0, 46, 41],
] as const;
function grid(topic: string): Data {
  switch (topic) {
    case '利润构成':
      return { titles: '项目 本期影响 同期影响', rows: bridge.map(([name, , v, p]) => [name, v, p]) };
    case '核心经营':
      return {
        titles:
          '期间 收入 成本 毛利 毛利率 期间费用率 归母净利润 扣非归母净利润 经营现金流 实际税负 亏损主体数',
        rows: [
          ['本期', 300, 180, 120, '40%', '23.33%', 43, 39, 51, '17.86%', 1],
          ['同期', 260, 155, 105, '40.38%', '23.08%', 38, 34, 47, '18%', 2],
        ],
      };
    case '趋势对比':
      return {
        titles: '月份 营业收入 营业成本 毛利率 净利润 同期净利润',
        rows: [
          ['01月', 80, 48, '40%', 12, 10],
          ['02月', 100, 65, '35%', 14, 12],
          ['03月', 120, 67, '44.17%', 20, 19],
        ],
      };
    case '抵销核对':
      return {
        titles: '交易双方 内部收入 对方成本 未匹配金额 复核结果',
        rows: [
          ['样例甲 → 样例乙', 30, 28, 2, '内部收入与成本不一致'],
          ['样例乙 → 样例丙', 15, 15, 0, '金额一致'],
        ],
      };
    case '合并质量':
    case '质量检查':
      return {
        titles: '检查项 核对依据 演示状态',
        rows: [
          ['主体完整性', '报表清单与应报主体', '样例乙缺报'],
          ['收入成本核对', '报表与明细账', '待复核'],
          ['费用核对', '四项期间费用与明细账', '一致'],
        ],
      };
    case '主体排名':
      return {
        titles: '主体 收入 成本 毛利率(%) 费用 费用率(%) 利润 税负(%) 风险标识',
        rows: [
          ['样例主体甲', 120, 72, 40, 24, 20, 15, 12, '正常'],
          ['样例主体乙', 90, 81, 10, 18, 20, -12, 0, '亏损'],
          ['样例主体丙', 80, 44, 45, 12, 15, 20, 20, '波动待核对'],
        ],
      };
    case '经营画像':
      return {
        titles: '主体 毛利 投资收益 资产减值损失 所得税 收入成本匹配 税务风险',
        rows: [
          ['样例主体甲', 48, 1, 2, 2, '一致', '待核对'],
          ['样例主体乙', 9, 0, 3, 0, '差异', '待核对'],
          ['样例主体丙', 36, 2, 1, 5, '一致', '待核对'],
        ],
      };
    case '减值总览':
      return {
        titles: '损失类型 科目 期末余额 减值余额 本期计提 同期计提',
        rows: accounts.map((name, i) => [
          i < 3 ? '信用减值' : '资产减值',
          name,
          100 + i * 10,
          20 + i,
          5 + i,
          4 + i,
        ]),
      };
    default: {
      const dim = ['无形资产', '开发支出'].includes(topic) ? '项目' : '客商';
      const i = accounts.indexOf(topic);
      return {
        titles: dim + '维度 科目 期末余额 减值余额 本期计提 同期计提',
        rows: [
          ['样例' + dim + '甲', topic, 60 + i * 10, 15 + i, 3 + i, 3 + i],
          ['样例' + dim + '乙', topic, 40, 5, 2, 1],
        ],
      };
    }
  }
}
function Waterfall() {
  const [index, setIndex] = useState(6);
  return (
    <>
      <FinancialChart
        label="本期利润构成瀑布图"
        height={260}
        onPoint={(_, i) => setIndex(i)}
        option={{
          grid: { left: 55, right: 22, bottom: 36, top: 26 },
          xAxis: { type: 'category', data: bridge.map((r) => r[0]) },
          yAxis: { type: 'value' },
          series: [
            {
              type: 'bar',
              stack: 'profit',
              silent: true,
              itemStyle: { color: 'transparent' },
              data: bridge.map((r) => r[1]),
            },
            {
              type: 'bar',
              stack: 'profit',
              barMaxWidth: 62,
              label: {
                show: true,
                position: 'top',
                formatter: ({ dataIndex: i }: { dataIndex: number }) => String(bridge[i][2]),
              },
              data: bridge.map((r, i) => ({
                value: Math.abs(r[2]),
                itemStyle: { color: i === 6 ? '#344154' : r[2] < 0 ? '#c85252' : '#fa7817' },
              })),
            },
          ],
        }}
      />
      <span>
        {bridge[index][0]} · {bridge[index][2]} 万元
      </span>
    </>
  );
}
export function SubjectPreview({ module }: { module: string }) {
  const list = topics[module];
  const [topic, setTopic] = useState(list[0]);
  const [demo, setDemo] = useState(true);
  const [filter, setFilter] = useState('');
  const [rank, setRank] = useState('收入');
  const { titles, rows } = grid(topic);
  const columns = titles.split(' ');
  const selected = rows.filter((row) => row.some((cell) => String(cell).includes(filter.trim())));
  if (topic === '主体排名')
    selected.sort((a, b) => Number(b[columns.indexOf(rank)]) - Number(a[columns.indexOf(rank)]));
  return (
    <section className="surface surface-body subject-preview-surface">
      <Space wrap>
        <Button
          onClick={() => {
            setDemo(!demo);
            setFilter('');
          }}
        >
          {demo ? '退出演示' : '查看演示数据'}
        </Button>
        {demo ? <Tag color="warning">合成样例 · 金额单位为万元</Tag> : <Tag>字段预览 · 暂无正式数据</Tag>}
        <AccountButton scope={module === 'impairment' ? 'impairment' : 'operating'} />
      </Space>
      <Tabs
        activeKey={topic}
        items={list.map((label) => ({ label, key: label }))}
        onChange={(v) => {
          setTopic(v);
          setFilter('');
        }}
      />
      {topic === '抵销核对' && (
        <p>按期间、币种和交易双方匹配内部收入与成本，差异留待复核。抵销范围及分录规则待确认。</p>
      )}
      {demo && (
        <TopicChart
          sortControls={
            topic === '主体排名' && (
              <Segmented
                options={['收入', '利润', '毛利率(%)', '费用率(%)', '税负(%)']}
                value={rank}
                onChange={setRank}
              />
            )
          }
          key={topic + rank}
          {...{ topic, rank, columns, rows: selected }}
        >
          {topic === '利润构成' ? <Waterfall /> : null}
        </TopicChart>
      )}
      {demo && (
        <Space wrap className="subject-preview-search">
          <Input
            allowClear
            placeholder="搜索表格"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </Space>
      )}
      <Table
        size="small"
        scroll={{ x: 'max-content' }}
        pagination={false}
        rowKey={(row) => JSON.stringify(row)}
        dataSource={demo ? selected : []}
        columns={columns.map((title, i) => ({
          title,
          key: title,
          render: (_: unknown, row: (string | number)[]) => row[i],
          align: typeof rows[0][i] === 'number' ? ('right' as const) : ('left' as const),
        }))}
        locale={{ emptyText: demo ? '没有匹配记录' : '待接入报表与核准规则' }}
      />
    </section>
  );
}
