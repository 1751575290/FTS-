import { assetHint, AccountButton, components } from '../AccountGuide';
import { useState } from 'react';
import { Button, Table, Tooltip, Alert } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { ExportAction } from '../datasets/ExportAction';
import type { DataQuery } from '../../api/types';
import { InvestmentChart } from './InvestmentChart';
import {
  amount,
  topics,
  sourceQuery,
  type Topic,
  type Point,
  type Portfolio,
  type Board,
} from './investmentData';

export function InvestmentGroup({
  board,
  group: g,
  topic,
  pct,
  select,
  drill,
}: {
  board: Board;
  group: Portfolio;
  topic: Topic;
  pct: boolean;
  select: (t: Topic) => void;
  drill: (q: DataQuery) => void;
}) {
  const [tab, setTab] = useState(1);
  const mix = topic === 'mix',
    loss = topic === 'losses',
    profit = topic === 'profits',
    risk = topic === 'risk';
  const fund = topic === 'funds',
    external = topic === 'holdings';
  const rows = mix ? g.assets : loss ? g.losses : profit ? g.profits : g.projects;
  const source = (p?: Point, inner = false) => sourceQuery(board.query, g, topic, p, inner);
  const open = (p: Point, inner = false) => drill(source(p, inner));
  const col = (title: string, key: keyof Point, ratio = false) => ({
    title,
    key,
    align: 'right' as const,
    render: (_: unknown, p: Point) => amount(p[key] as string | null, ratio),
  });
  const cols: ColumnsType<Point> = [
    ...(mix
      ? [
          {
            title: '报表科目',
            dataIndex: 'account',
            render: (v: string) => [v || '未分类', assetHint(v)].filter(Boolean).join(' · '),
          },
        ]
      : []),
    {
      title: mix ? '资产类别' : profit ? '报表科目' : fund ? '基金名称' : '投资项目',
      render: (_, p) => (
        <span>
          {p.label || p.id || '未分类'}
          {profit && <div className="small muted">{assetHint(p.account)}</div>}
          {p.missing ? <Tooltip title="该项目有未披露金额"> *</Tooltip> : null}
        </span>
      ),
    },
    ...(!mix && !profit
      ? [
          { title: '公司编码', dataIndex: 'company' },
          { title: '编码', dataIndex: 'id' },
        ]
      : []),
    col(loss ? '年度减值影响' : profit ? '年度利润影响' : external ? '所持股权价值' : '账面价值', 'value'),
    ...(!risk ? [col(profit ? '影响占比' : loss ? '减值占比' : '占比', 'share', true)] : []),
    ...(!risk && !loss && !mix && !profit ? [col('累计占比', 'cumulative', true)] : []),
    ...(profit ? components.map(([key, label]) => col(label, key)) : []),
    ...(fund ? [col('投资成本', 'cost'), col('年度利润影响', 'profit'), col('DPI（原值）', 'dpi')] : []),
    ...(risk
      ? ['现金流不足', '收入大幅下滑', '净资产为负'].map((title, i) => ({
          title,
          render: (_: unknown, p: Point) =>
            [p.cashRisk, p.revenueRisk, p.assetRisk][i]?.join('、') || '未提供',
        }))
      : []),
    {
      title: '操作',
      render: (_, p) => (
        <Button type="link" size="small" onClick={() => open(p)}>
          查看来源
        </Button>
      ),
    },
  ];
  const incompatible = g.dates[0]?.slice(0, 4) !== g.dates.at(-1)?.slice(0, 4);
  const cards: [string, string | null | undefined, Topic, boolean?][] =
    fund || external
      ? [
          [external ? '所持股权价值' : '基金账面价值', g.total, topic],
          ['最大持仓占比', g.projects[0]?.share, topic, true],
          ...(!external
            ? ([
                ['投资成本', g.cost, topic],
                ['年度利润影响', g.profit, topic],
              ] as [string, string | null, Topic][])
            : []),
        ]
      : [
          ['投资资产构成', g.total, 'mix'],
          ['项目集中度', g.projects[0]?.share, 'projects', true],
          ['利润影响', g.profit, 'profits'],
          ['减值影响前十', g.loss, 'losses'],
        ];
  return (
    <section className="investment-block">
      <div className="investment-meta">
        {g.dates.join('、')} · {g.currency} · {g.unit} · {g.count} 条持仓 · {board.query.versionIds?.length}{' '}
        个来源版本
      </div>
      <div className="investment-cards">
        {cards.map(([name, value, target, rate]) => (
          <button type="button" key={name} aria-pressed={target === topic} onClick={() => select(target)}>
            <span>{name}</span>
            <strong>{amount(value, rate)}</strong>
            <small>
              {rate
                ? '最大单一项目占比'
                : target === 'losses'
                  ? '年度减值合计'
                  : target === 'mix'
                    ? '账面价值合计'
                    : g.unit}
            </small>
          </button>
        ))}
      </div>
      {(g.missing > 0 ||
        (fund && g.missingCost > 0) ||
        (g.missingProfit > 0 && !external) ||
        (!fund && !external && g.missingLoss > 0)) && (
        <div className="investment-note">
          仅汇总已披露金额，空白不补零。
          {g.missing > 0 && '价值缺失 ' + g.missing + ' 条，占比仅按已披露金额计算。'}
          {fund && g.missingCost > 0 && '投资成本缺失 ' + g.missingCost + ' 条，显示已披露小计。'}
          {!external && g.missingProfit > 0 && '利润影响缺失 ' + g.missingProfit + ' 条。'}
          {!fund && !external && g.missingLoss > 0 && '减值缺失 ' + g.missingLoss + ' 条。'}
        </div>
      )}
      {incompatible && <Alert type="warning" title="快照跨年度，年度损益和减值不合并。" />}
      <div className="investment-body">
        <div className="investment-toolbar">
          <h3>{topics[topic]}</h3>
          {(mix || profit || loss) && <AccountButton scope="investment" />}
          <Button size="small" onClick={() => drill(source())}>
            数据明细
          </Button>
          <ExportAction
            compact
            options={[{ dataset: board.dataset, label: topics[topic], query: source() }]}
          />
        </div>
        <p className="small muted">
          {mix
            ? '内圈为报表科目，外圈为对应资产类别。点击扇区查看来源。'
            : loss
              ? '按年度资产减值损失绝对值排序，保留原符号。占比以全部非零项目的减值绝对值合计为分母。'
              : profit
                ? '按资产报表科目汇总，年度合计取自原表。长投减值损失参考 670104，减值准备余额 1525 不重复计入。占比以各科目利润影响绝对值之和为分母，保留正负方向。'
                : risk
                  ? '仅展示原表提供的预警标记。未提供财报或标记不代表无风险。'
                  : '按价值降序，右轴为累计占比。点击图形查看来源。'}
        </p>
        {!risk && <InvestmentChart group={g} topic={topic} rows={rows} pct={pct} open={open} />}
        <Table<Point>
          size="small"
          rowKey={(p) => JSON.stringify([p.company, p.id, p.account, p.label])}
          dataSource={rows}
          columns={cols}
          scroll={{ x: 'max-content' }}
          pagination={{
            current: Math.min(tab, Math.max(1, Math.ceil(rows.length / 12))),
            pageSize: 12,
            showSizeChanger: false,
            onChange: setTab,
            hideOnSinglePage: true,
          }}
        />
      </div>
    </section>
  );
}
