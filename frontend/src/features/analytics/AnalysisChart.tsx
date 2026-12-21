import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, theme } from 'antd';
import { Bar, Column, Line, type ColumnConfig } from '@ant-design/plots';
import type { AnalysisRecord } from './analyticsTypes';
import { formatDecimal } from '../../components/format';
import { EmptyState } from '../../components/States';
import { monthlyAxisLayout } from './monthlyAxisLayout';
interface ChartDatum {
  key: string;
  label: string;
  amount: number;
  row: AnalysisRecord;
  previous?: boolean;
  series?: string;
}
function ChartGroup({
  rows,
  label,
  trend,
  onSelect,
  horizontal = false,
  compare = false,
}: {
  rows: AnalysisRecord[];
  label: string;
  trend: boolean;
  onSelect: (row: AnalysisRecord, previous?: boolean) => void;
  horizontal?: boolean;
  compare?: boolean;
}) {
  const { token } = theme.useToken();
  const root = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const selection = useRef({ rows, onSelect });
  // onReady registers once; drilldown must use the latest query and version scope.
  useLayoutEffect(() => {
    selection.current = { rows, onSelect };
  }, [rows, onSelect]);
  useEffect(() => {
    if (!root.current) return;
    const measure = () => {
      if (root.current?.clientWidth) setVisible(true);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root.current);
    return () => observer.disconnect();
  }, []);
  const data: ChartDatum[] = rows.flatMap((row, index) => {
    const datum = {
      // Distinct category identities preserve null versus the literal label “空值”.
      key: String(index),
      label: row.dimension ?? '空值',
      // Numeric conversion is for coordinates only; never totals or displayed amounts.
      amount: Number(row.value),
      row,
      series: '本期',
    };
    return compare &&
      row.comparison?.status === 'READY' &&
      row.comparison.value !== null &&
      row.comparison.value !== undefined
      ? [datum, { ...datum, amount: Number(row.comparison.value), previous: true, series: '基期' }]
      : [datum];
  });
  const chartHeight = horizontal ? Math.max(290, rows.length * (compare ? 44 : 28)) : 290;
  const monthlyLayout = horizontal
    ? undefined
    : monthlyAxisLayout(
        rows.map((row) => row.dimension),
        80 + 25,
      );
  // Official Column/Line and event APIs:
  // https://ant-design-charts.antgroup.com/en/components/plots/column/
  // https://ant-design-charts.antgroup.com/en/components/plots/line/
  // https://ant-design-charts.antgroup.com/en/options/plots/event/
  const config: ColumnConfig = {
    data,
    xField: 'key',
    yField: 'amount',
    height: chartHeight,
    autoFit: true,
    animate: false,
    paddingTop: 20,
    paddingLeft: horizontal ? 145 : 80,
    paddingRight: 25,
    paddingBottom: 70,
    scale: {
      x: { type: trend ? 'point' : 'band', domain: rows.map((_, index) => String(index)) },
      y: { zero: true, nice: true },
      ...(compare && { color: { domain: ['本期', '基期'], range: [token.colorPrimary, '#8b9098'] } }),
    },
    axis: {
      x: {
        title: false,
        labelFormatter: (key: string) => rows[Number(key)]?.dimension ?? '空值',
        labelFill: token.colorTextSecondary,
        labelOpacity: 1,
        labelAutoRotate: false,
        transform:
          !horizontal && rows.length > 6 ? [{ type: 'rotate', optionalAngles: [30] }, { type: 'hide' }] : [],
        labelAutoEllipsis: true,
        labelAutoWrap: false,
        ...monthlyLayout?.axis,
        labelSpacing: 8,
        line: true,
        lineStroke: token.colorBorder,
      },
      y: {
        title: false,
        labelFormatter: (value: number) => Number(value).toLocaleString('zh-CN', { notation: 'compact' }),
        labelFill: token.colorTextSecondary,
        labelOpacity: 1,
        gridStroke: token.colorBorderSecondary,
      },
    },
    legend: compare ? { color: { position: 'top' } } : false,
    ...(compare && { colorField: 'series', group: true }),
    tooltip: {
      title: 'label',
      items: [
        (datum: ChartDatum) => ({
          name: '数值',
          rowKey: datum.key,
          previous: datum.previous,
          value: `${compare ? datum.series + ' ' : ''}${formatDecimal(datum.previous ? datum.row.comparison?.value : datum.row.value)} ${datum.row.currency || ''} ${datum.row.unit || ''}${!datum.previous && datum.row.shareStatus === 'READY' ? ` · 占比 ${formatDecimal(datum.row.share)}%` : ''}`,
        }),
      ],
    },
    interaction: {
      // Text content prevents financial dimension names from being interpreted as HTML.
      // https://ant-design-charts.antgroup.com/en/options/plots/tooltip/
      tooltip: {
        enterable: true,
        render: (
          _event: unknown,
          {
            title,
            items,
          }: { title: string; items: { value: string; rowKey?: string; previous?: boolean }[] },
        ) => (
          <div
            style={{
              whiteSpace: 'pre-line',
              padding: '8px 12px',
              color: token.colorText,
              background: token.colorBgContainer,
            }}
          >
            {`${title}\n`}
            {items.map((item, index) => (
              <div key={index}>
                {item.value}
                {item.rowKey !== undefined && (
                  <div>
                    <Button
                      type="link"
                      size="small"
                      style={{ color: token.colorLink, paddingInline: 0 }}
                      onClick={() => {
                        const row = selection.current.rows[Number(item.rowKey)];
                        if (row)
                          item.previous
                            ? selection.current.onSelect(row, true)
                            : selection.current.onSelect(row);
                      }}
                    >
                      查看来源明细
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        ),
      },
    },
    onReady: ({ chart }) => {
      chart.on('element:click', (event: { type?: string; data?: { data?: ChartDatum } }) => {
        const key = event.data?.data?.key;
        if (key === undefined) return;
        const row = selection.current.rows[Number(key)];
        if (row)
          event.data?.data?.previous
            ? selection.current.onSelect(row, true)
            : selection.current.onSelect(row);
      });
    },
  };
  return (
    <div className="analysis-chart-group">
      <h3>{label}</h3>
      <div className="analysis-chart-scroll" tabIndex={monthlyLayout ? 0 : undefined}>
        <div
          ref={root}
          role="img"
          aria-label={`${label}，精确数值和键盘下钻请使用等价表格`}
          style={{ height: chartHeight, minWidth: monthlyLayout?.minWidth }}
        >
          {visible &&
            (trend ? (
              <Line
                {...config}
                style={{ stroke: token.colorPrimary, lineWidth: 2 }}
                point={{
                  sizeField: 3,
                  shapeField: 'point',
                  style: { fill: token.colorPrimary, stroke: token.colorPrimary },
                }}
              />
            ) : horizontal ? (
              <Bar
                {...config}
                style={{ ...(compare ? {} : { fill: token.colorPrimary }), maxWidth: 28, cursor: 'pointer' }}
              />
            ) : (
              <Column
                {...config}
                style={{ ...(compare ? {} : { fill: token.colorPrimary }), maxWidth: 48, cursor: 'pointer' }}
              />
            ))}
        </div>
      </div>
    </div>
  );
}
export function AnalysisChart({
  rows,
  names,
  trend,
  onSelect,
  horizontal = false,
  compare = false,
}: {
  rows: AnalysisRecord[];
  names: Record<string, string>;
  trend: boolean;
  onSelect: (row: AnalysisRecord, previous?: boolean) => void;
  horizontal?: boolean;
  compare?: boolean;
}) {
  const groups = new Map<string, AnalysisRecord[]>();
  rows
    .filter((row) => row.value !== null && row.status === 'READY')
    .forEach((row) => {
      const key = JSON.stringify([row.metric, row.currency, row.unit, row.sourceUnit]);
      groups.set(key, [...(groups.get(key) || []), row]);
    });
  return groups.size ? (
    <div className="analysis-charts">
      {[...groups.entries()].map(([key, values]) => (
        <ChartGroup
          key={key}
          rows={values}
          trend={trend}
          label={`${names[values[0].metric] || values[0].metric} · ${values[0].currency || '币种待确认'} · ${values[0].unit || '单位待确认'}${values[0].sourceUnit !== undefined && values[0].sourceUnit !== values[0].unit ? ` · 来源${values[0].sourceUnit || '单位待确认'}` : ''}`}
          onSelect={onSelect}
          horizontal={horizontal && !trend}
          compare={compare && !trend}
        />
      ))}
    </div>
  ) : (
    <EmptyState description="当前条件没有可绘制的数据，请查看指标状态与口径说明" />
  );
}
