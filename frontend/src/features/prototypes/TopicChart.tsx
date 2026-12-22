import { FinancialChart } from '../../components/FinancialChart';
import { Empty, Tag } from 'antd';
import type { ReactNode } from 'react';
import './subject.css';

const definitions: Record<string, [string, number[], string, string]> = {
  核心经营: [
    '本期与同期经营表现',
    [1, 2, 3, 6, 8],
    '收入和毛利同步增长，毛利率略有下降。',
    '将收入、成本和毛利与同期并排比较，再看归母净利润和经营现金流是否同向变动。',
  ],
  利润构成: [
    '从营业收入到净利润',
    [],
    '成本与费用是主要扣减项。',
    '各柱从上一步的余额起算，红色表示扣减。末柱为扣除减值和所得税后的净利润。',
  ],
  趋势对比: [
    '月度经营趋势',
    [1, 2, 4, 5],
    '二月毛利率回落，三月恢复。',
    '柱形对比月度收入和成本，两条折线展示本期和同期净利润。',
  ],
  抵销核对: [
    '内部交易配对',
    [1, 2],
    '样例甲与乙的申报金额相差 2 万元。',
    '同一交易的两根柱应等高。存在差额时，应回查双方入账期间和关联凭据。',
  ],
  主体排名: [
    '主体排名',
    [],
    '排序随指标切换。',
    '从高到低排列。负值在零轴以下，费用率和税负排名仅反映数值大小。',
  ],
  经营画像: [
    '经营成果分解',
    [1, 2, 3, 4],
    '主体乙的毛利较低，需结合费用查看亏损来源。',
    '对照毛利、投资收益、减值和所得税，各项单独列示，不能直接相加得到净利润。',
  ],
  减值总览: [
    '七类科目计提对比',
    [4, 5],
    '前三项为信用减值，后四项为资产减值。',
    '比较各科目本期与同期的计提金额。切换上方科目，可下钻至客商或项目。',
  ],
};
export function TopicChart({
  topic,
  columns,
  rows,
  rank,
  children,
  sortControls,
}: {
  topic: string;
  columns: string[];
  rows: (string | number)[][];
  rank: string;
  children: ReactNode;
  sortControls?: ReactNode;
}) {
  const quality = topic.includes('质量');
  const main = topic === '核心经营';
  const ranking = topic === '主体排名';
  const [heading, indices, insight, help] =
    definitions[topic] ??
    (quality
      ? ['核对进度', [], '先补齐缺失报表，再复核差异。', '逐项查看检查依据和处理状态。']
      : [
          topic + '计提对比',
          [4, 5],
          '按' + columns[0] + '拆分计提金额。',
          '期末余额和减值余额是时点数，计提是期间发生额，两者在明细表中分别展示。',
        ]);
  const fields = ranking ? [columns.indexOf(rank)] : indices;
  const unit = ranking && rank.includes('%') ? '%' : '万元';
  const series = main
    ? rows.map((r) => ({ name: r[0], type: 'bar', data: fields.map((i) => r[i]) }))
    : fields.map((k, i) => ({
        name: columns[k],
        type: topic === '趋势对比' && i > 1 ? 'line' : 'bar',
        data: rows.map((r) => (Number(r[k]) < 0 ? { value: r[k], itemStyle: { color: '#bf5151' } } : r[k])),
      }));
  const categories = main ? fields.map((i) => columns[i]) : rows.map((r) => r[topic === '减值总览' ? 1 : 0]);
  return (
    <div className="subject-chart">
      <div style={{ minWidth: 0 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <h3>
            {heading}
            {ranking ? ' · ' + rank : ''}
          </h3>
          {sortControls}
        </div>
        {!rows.length ? (
          <Empty description="没有匹配记录" />
        ) : quality ? (
          <div>
            {rows.map((r) => (
              <div key={String(r[0])} className="manifest-row">
                <b>{r[0]}</b>
                <span>{r[1]}</span>
                <Tag color={r[2] === '一致' ? 'success' : 'warning'}>{r[2]}</Tag>
              </div>
            ))}
          </div>
        ) : (
          children || (
            <FinancialChart
              label={topic + '演示图'}
              height={290}
              onPoint={() => {}}
              option={{
                color: ['#f67b20', '#9099a7', '#196d70', '#31467a'],
                tooltip: {
                  trigger: 'axis',
                  renderMode: 'richText',
                  valueFormatter: (v: number) => v + ' ' + unit,
                },
                legend: { type: 'scroll', top: 4, right: 5 },
                grid: { top: 57, left: 52, right: 22, bottom: 48 },
                xAxis: {
                  type: 'category',
                  data: categories,
                  axisLabel: { interval: 0, hideOverlap: true },
                  axisTick: { show: false },
                },
                yAxis: {
                  type: 'value',
                  name: unit,
                  splitLine: { lineStyle: { type: 'dashed', color: '#e8ebee' } },
                },
                series: series.map((s) => ({
                  ...s,
                  barMaxWidth: 50,
                  label: { show: s.type === 'bar' && series.length <= 2, position: 'top' },
                })),
              }}
            />
          )
        )}
      </div>
      <aside>
        <strong>读图说明</strong>
        <p>{help}</p>
        {rows.length > 0 && (
          <>
            <strong>样例解读</strong>
            <p>
              {ranking
                ? String(rows[0][0]) + ' 的' + rank + '最高，为 ' + rows[0][fields[0]] + ' ' + unit + '。'
                : insight}
            </p>
          </>
        )}
      </aside>
    </div>
  );
}
