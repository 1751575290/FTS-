import { plotTheme } from '../../styles/chartTheme';
import { useLayoutEffect, useRef } from 'react';
import { Alert, Button, theme } from 'antd';
import { Line, Pie } from '@ant-design/plots';
import { formatDecimal, formatPercentage } from '../../components/format';
import type { AnalysisRecord } from './analyticsTypes';
import { costGroup, type AnnualCostResult } from './costStructureData';

const category = (row: AnalysisRecord) => JSON.stringify(row.dimension);
const name = (row: AnalysisRecord) => row.dimension ?? '未归属科目';
interface Point {
  year: number;
  category: string;
  amount: number | null;
  row?: AnalysisRecord;
  annual: AnnualCostResult;
}
export function CostStructureCharts({
  results,
  selected,
  onYear,
  onSource,
  kind,
}: {
  results: AnnualCostResult[];
  selected: AnnualCostResult;
  onYear: (year: number) => void;
  onSource: (annual: AnnualCostResult, row: AnalysisRecord) => void;
  kind: 'pie' | 'line';
}) {
  const { token } = theme.useToken();
  const callbacks = useRef({ onYear, onSource, selected, results });
  useLayoutEffect(() => {
    callbacks.current = { onYear, onSource, selected, results };
  }, [onYear, onSource, selected, results]);
  const palette = [
    token.colorPrimary,
    '#5c626b',
    '#ffb36a',
    '#969da7',
    '#c96b1c',
    '#c4c8ce',
    '#30343b',
    '#f2d4b8',
  ];
  const groups = new Map<string, AnalysisRecord[]>();
  for (const result of results)
    for (const row of result.data.breakdowns.filter((r) => r.metric === 'cost')) {
      const key = costGroup(row);
      groups.set(key, [...(groups.get(key) || []), row]);
    }
  if (!groups.size) return <Alert type="info" title="所选年度暂无成本结构数据" />;
  return (
    <div className="cost-annual-charts">
      {[...groups].map(([key, allRows]) => {
        const categories = [...new Set(allRows.map(category))];
        const labels = new Map(allRows.map((row) => [category(row), name(row)]));
        const rows = selected.data.breakdowns.filter((r) => r.metric === 'cost' && costGroup(r) === key);
        const color = { domain: categories, range: palette };
        const unitLabel = `${allRows[0].currency || '币种待确认'} · ${allRows[0].sourceUnit || allRows[0].unit || '单位待确认'}`;
        if (kind === 'pie') {
          const unsuitable =
            selected.data.readiness.groupsTruncated ||
            !rows.length ||
            rows.some(
              (r) =>
                r.status !== 'READY' ||
                r.shareStatus !== 'READY' ||
                r.value == null ||
                r.share == null ||
                r.value.startsWith('-'),
            );
          return (
            <section key={key}>
              <div className="small muted">{unitLabel}</div>
              {unsuitable ? (
                <Alert
                  type="info"
                  showIcon
                  title="该年度暂无完整可用的构成占比"
                  description="负值、零分母、缺失或截断时保留趋势和明细，不绘制误导性的饼图。"
                />
              ) : (
                <div role="img" aria-label={`${selected.year}年成本结构构成图 · ${unitLabel}`}>
                  <Pie
                    theme={plotTheme}
                    data={rows.map((row) => ({ row, category: category(row), amount: Number(row.value) }))}
                    angleField="amount"
                    colorField="category"
                    height={300}
                    animate={false}
                    radius={0.76}
                    legend={false}
                    scale={{ color }}
                    label={{
                      text: (d: { row: AnalysisRecord }) =>
                        `${name(d.row)}\n${formatDecimal(d.row.value)}（${formatPercentage(d.row.share)}%）`,
                      position: 'outside',
                      transform: [{ type: 'overlapHide' }],
                    }}
                    tooltip={{
                      title: (d: { row: AnalysisRecord }) => name(d.row),
                      items: [
                        (d: { row: AnalysisRecord }) => ({
                          name: `${selected.year}年`,
                          value: `${formatDecimal(d.row.value)} ${d.row.unit} · ${formatPercentage(d.row.share)}%`,
                        }),
                      ],
                    }}
                    onReady={({ chart }) =>
                      chart.on('element:click', (event: { data?: { data?: { row?: AnalysisRecord } } }) => {
                        const row = event.data?.data?.row;
                        if (row) callbacks.current.onSource(callbacks.current.selected, row);
                      })
                    }
                  />
                </div>
              )}
            </section>
          );
        }
        const points: Point[] = results.flatMap((annual) =>
          categories.map((cat) => {
            const row = annual.data.breakdowns.find(
              (r) => r.metric === 'cost' && costGroup(r) === key && category(r) === cat,
            );
            return {
              year: annual.year,
              category: cat,
              amount: row?.status === 'READY' && row.value !== null ? Number(row.value) : null,
              row,
              annual,
            };
          }),
        );
        const choose = (event: { data?: { data?: Point } }) => {
          const point = event.data?.data;
          if (point?.year) callbacks.current.onYear(point.year);
        };
        return (
          <section key={key}>
            <div className="small muted">{unitLabel}</div>
            <div role="img" aria-label={`成本结构年度趋势 · ${unitLabel}`}>
              <Line
                theme={plotTheme}
                data={points}
                xField="year"
                yField="amount"
                colorField="category"
                height={320}
                animate={false}
                connectNulls={false}
                paddingLeft={85}
                paddingRight={30}
                paddingBottom={70}
                scale={{ x: { type: 'point', domain: results.map((r) => r.year) }, color }}
                axis={{
                  x: {
                    title: false,
                    labelFormatter: (value: number) => `${value}年`,
                    labelAutoHide: false,
                    labelAutoRotate: false,
                  },
                  y: {
                    title: false,
                    grid: true,
                    tickCount: 6,
                    labelFormatter: (value: number) =>
                      Number(value).toLocaleString('zh-CN', { notation: 'compact' }),
                  },
                }}
                legend={{
                  color: {
                    position: 'bottom',
                    itemLabelText: (d: { label: string }) => labels.get(d.label) || d.label,
                  },
                }}
                point={{ sizeField: 4 }}
                tooltip={{
                  title: (d: Point) => `${d.year}年`,
                  items: [
                    (d: Point) => ({
                      name: labels.get(d.category),
                      value: d.row?.value == null ? '暂无数据' : formatDecimal(d.row.value),
                      point: d,
                    }),
                  ],
                }}
                interaction={{
                  tooltip: {
                    enterable: true,
                    render: (
                      _: unknown,
                      info: { title: string; items: { name: string; value: string; point?: Point }[] },
                    ) => (
                      <div className="cost-annual-tooltip">
                        <strong>{info.title}</strong>
                        {info.items.map((item, i) => (
                          <div key={i}>
                            {item.name}：{item.value}
                            {item.point?.row && (
                              <Button
                                type="link"
                                size="small"
                                onClick={() =>
                                  callbacks.current.onSource(item.point!.annual, item.point!.row!)
                                }
                              >
                                查看来源明细
                              </Button>
                            )}
                          </div>
                        ))}
                      </div>
                    ),
                  },
                }}
                onReady={({ chart }) => {
                  chart.on('element:pointerenter', choose);
                  chart.on('element:click', choose);
                  chart.on('tooltip:show', (event: { data?: { data?: { x?: number; year?: number } } }) => {
                    const year = Number(event.data?.data?.year ?? event.data?.data?.x);
                    if (callbacks.current.results.some((result) => result.year === year))
                      callbacks.current.onYear(year);
                  });
                }}
              />
            </div>
          </section>
        );
      })}
    </div>
  );
}
