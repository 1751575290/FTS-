import { plotTheme } from '../../styles/chartTheme';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, Pagination, theme } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { DualAxes, type DualAxesConfig } from '@ant-design/plots';
import { formatDecimal } from '../../components/format';
import { AnalysisChart } from './AnalysisChart';
import { metricNames, type AnalysisRecord } from './analyticsTypes';
import { monthlyAxisLayout } from './monthlyAxisLayout';

interface Datum {
  key: string;
  rowKey: string;
  label: string;
  metric: string;
  amount: number;
  row: AnalysisRecord;
}
function wrapCategory(label: string) {
  const characters = Array.from(label);
  return Array.from({ length: Math.ceil(characters.length / 8) }, (_, index) =>
    characters.slice(index * 8, (index + 1) * 8).join(''),
  ).join('\n');
}
// Fill the band scale, never the facts. Missing months have no tooltip or drilldown row.
function monthRange(periods: string[]) {
  const ordinals = periods.map((period) => Number(period.slice(0, 4)) * 12 + Number(period.slice(5)) - 1);
  const first = Math.min(...ordinals);
  return Array.from({ length: Math.max(...ordinals) - first + 1 }, (_, index) => {
    const month = first + index;
    return `${String(Math.floor(month / 12)).padStart(4, '0')}-${String((month % 12) + 1).padStart(2, '0')}`;
  });
}
function Combined({
  rows,
  onSelect,
  dimension,
  periodLabel = '',
}: {
  rows: AnalysisRecord[];
  onSelect: (row: AnalysisRecord) => void;
  dimension?: string;
  periodLabel?: string;
}) {
  const { token } = theme.useToken();
  const root = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [plotHeight, setPlotHeight] = useState(320);
  const [pagination, setPagination] = useState({ rows, page: 1 });
  const current = useRef({ rows, onSelect });
  useLayoutEffect(() => {
    current.current = { rows, onSelect };
  }, [rows, onSelect]);
  useEffect(() => {
    const measure = () => {
      if (root.current?.clientWidth) setVisible(true);
      setPlotHeight(Math.max(222, Math.min(320, window.innerHeight - 543)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (root.current) observer.observe(root.current);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);
  const labels = rows.map((row) => row.dimension);
  const monthlyLayout = dimension === 'period' ? monthlyAxisLayout(labels, 80 + 72) : undefined;
  const months = monthlyLayout ? monthRange(labels as string[]) : undefined;
  const identities = months ?? [
    ...new Set(rows.map((row) => JSON.stringify(row.dimensionKey ?? row.dimension))),
  ];
  const allData: Datum[] = rows.map((row, index) => ({
    key: String(
      identities.indexOf(months ? row.dimension! : JSON.stringify(row.dimensionKey ?? row.dimension)),
    ),
    rowKey: String(index),
    label: row.dimension ?? '未归属',
    metric: metricNames[row.metric],
    amount: Number(row.value),
    row,
  }));
  const axes = {
    title: false,
    labelFill: token.colorTextSecondary,
    labelOpacity: 1,
    gridStroke: token.colorBorderSecondary,
  };
  const paged = !monthlyLayout && identities.length > 10;
  const page = pagination.rows === rows ? pagination.page : 1;
  const keys = identities.map((_, index) => String(index));
  const visibleKeys = paged ? keys.slice((page - 1) * 10, page * 10) : keys;
  // Retain source row keys; changing display order or page must not change drilldown identity.
  const data = allData.filter((datum) => visibleKeys.includes(datum.key));
  const labelFor = (key: string) =>
    months?.[Number(key)] ?? data.find((datum) => datum.key === key)?.label ?? '';
  const compactMonths = months && months.length > 9;
  const bottomPadding = monthlyLayout
    ? compactMonths
      ? 58
      : 45
    : Math.max(45, ...visibleKeys.map((key) => wrapCategory(labelFor(key)).split('\n').length * 16 + 18));
  const height = (monthlyLayout ? plotHeight : 320) + bottomPadding - 45;
  const minWidth = visibleKeys.length * (monthlyLayout ? (compactMonths ? 52 : 72) : 112) + 80 + 72;
  const groupName = dimension === 'projectName' ? '产品' : dimension === 'mappedRegion' ? '区域' : '分组';
  const margins = data
    .filter((datum) => datum.row.metric === 'grossMargin')
    .sort((a, b) => Number(a.key) - Number(b.key));
  // Group only adjacent observations into one G2 line series. A missing rate
  // breaks the line even when one or both amount bars exist for that month.
  let segment = 0;
  const segments = margins.map((datum, index) => {
    if (index && Number(datum.key) !== Number(margins[index - 1].key) + 1) segment++;
    return { ...datum, segment: String(segment) };
  });
  const marginMark = {
    yField: 'amount',
    colorField: 'metric',
    legend: { color: { position: 'top' as const } },
    scale: { y: { key: 'margin', independent: !months, nice: true } },
    axis: { y: { ...axes, position: 'right' as const, title: '毛利率（%）', grid: false } },
  };
  const config: DualAxesConfig = {
    data,
    xField: 'key',
    height,
    animate: false,
    autoFit: true,
    paddingLeft: 80,
    paddingRight: 72,
    paddingTop: 35,
    paddingBottom: bottomPadding,
    scale: {
      x: { domain: visibleKeys },
      color: {
        domain: ['营业收入', '营业成本', '毛利率'],
        range: [token.colorPrimary, '#8b9098', '#262626'],
      },
    },
    axis: {
      x: {
        ...axes,
        labelFormatter: (key: string) =>
          compactMonths
            ? labelFor(key).replace('-', '\n') + '月'
            : monthlyLayout
              ? labelFor(key)
              : wrapCategory(labelFor(key)),
        labelAutoEllipsis: false,
        labelAutoHide: false,
        labelAutoRotate: false,
        labelAutoWrap: false,
        transform: [],
        ...monthlyLayout?.axis,
      },
    },
    tooltip: {
      title: 'label',
      items: [
        (datum: Datum) => ({
          name: datum.metric,
          rowKey: datum.rowKey,
          value: `${formatDecimal(datum.row.value)} ${datum.row.unit}`,
        }),
      ],
    },
    children: [
      {
        type: 'interval',
        data: data
          .filter((datum) => datum.row.metric !== 'grossMargin')
          .sort((a, b) => Number(a.key) - Number(b.key)),
        yField: 'amount',
        colorField: 'metric',
        // Keep legends on marks: a root legend makes the DualAxes adaptor overwrite
        // color encoding when StrictMode reuses the already-adapted children.
        legend: { color: { position: 'top' } },
        transform: [{ type: 'dodgeX' }],
        scale: { y: { key: 'amount', zero: true, nice: true } },
        axis: {
          y: {
            ...axes,
            labelFormatter: (value: number) => Number(value).toLocaleString('zh-CN', { notation: 'compact' }),
            title: `金额（${rows[0].currency} · ${rows.find((row) => row.metric !== 'grossMargin')?.unit}）`,
          },
        },
        style: { maxWidth: 34 },
      },
      ...(months && margins.length > 1
        ? [
            {
              ...marginMark,
              type: 'line' as const,
              seriesField: 'segment',
              data: segments,
              tooltip: false as const,
              style: { lineWidth: 2, pointerEvents: 'none' },
            },
          ]
        : []),
      {
        ...marginMark,
        type: months || dimension === 'none' ? 'point' : 'line',
        data: margins,
        style: months
          ? { r: 4.5, fill: '#262626', stroke: token.colorBgContainer, lineWidth: 1.5 }
          : dimension === 'none'
            ? { r: 5 }
            : { lineWidth: 2 },
      },
    ],
    interaction: {
      tooltip: {
        enterable: true,
        render: (
          _event: unknown,
          { title, items }: { title: string; items: { name: string; value: string; rowKey?: string }[] },
        ) => (
          <div className="revenue-chart-tooltip">
            <strong>{title}</strong>
            {items.map((item, index) => (
              <div key={index}>
                {item.name}：{item.value}
                {item.rowKey !== undefined && (
                  <Button
                    type="link"
                    size="small"
                    onClick={() => {
                      const row = current.current.rows[Number(item.rowKey)];
                      if (row) current.current.onSelect(row);
                    }}
                  >
                    查看来源明细
                  </Button>
                )}
              </div>
            ))}
          </div>
        ),
      },
    },
    onReady: ({ chart }) => {
      chart.on('element:click', (event: { data?: { data?: Datum } }) => {
        const key = event.data?.data?.rowKey;
        if (key !== undefined) {
          const row = current.current.rows[Number(key)];
          if (row) current.current.onSelect(row);
        }
      });
    },
  };
  const label = `${periodLabel}收入／成本与毛利率 · ${rows[0].currency} · ${rows.find((row) => row.metric !== 'grossMargin')?.unit}`;
  return (
    <div className="analysis-chart-group revenue-combined-chart">
      <h3>{label}</h3>
      {!monthlyLayout && (
        <div className="small muted revenue-group-caption">
          {dimension === 'none' ? '所选范围整体指标' : `按${groupName}汇总 · 共 ${identities.length} 项`}
        </div>
      )}
      <div className="analysis-chart-scroll" tabIndex={0}>
        <div
          ref={root}
          role="img"
          aria-label={`${label}，左轴金额、右轴毛利率；精确数值和键盘下钻请使用等价表格`}
          style={{ height, minWidth }}
        >
          {visible && <DualAxes theme={plotTheme} {...config} />}
        </div>
      </div>
      {paged && (
        <Pagination
          className="revenue-group-pagination"
          size="small"
          current={page}
          pageSize={10}
          total={identities.length}
          showSizeChanger={false}
          locale={zhCN.Pagination}
          showTotal={(total, range) => `${range[0]}—${range[1]} / ${total} 项`}
          onChange={(page) => setPagination({ rows, page })}
        />
      )}
    </div>
  );
}

export function RevenueOverviewChart({
  rows,
  trend,
  onSelect,
  dimension,
  periodLabel,
}: {
  rows: AnalysisRecord[];
  trend: boolean;
  onSelect: (row: AnalysisRecord) => void;
  dimension?: string;
  periodLabel?: string;
}) {
  const groups = new Map<string, AnalysisRecord[]>();
  rows
    .filter(
      (row) =>
        row.status === 'READY' &&
        row.value !== null &&
        ['revenue', 'cost', 'grossMargin'].includes(row.metric),
    )
    .forEach((row) => {
      const key = JSON.stringify([row.currency, row.sourceUnit ?? row.unit]);
      groups.set(key, [...(groups.get(key) || []), row]);
    });
  const combined = [...groups.entries()].filter(([, values]) =>
    ['revenue', 'cost', 'grossMargin'].every((metric) => values.some((row) => row.metric === metric)),
  );
  const used = new Set(combined.flatMap(([, values]) => values));
  const remaining = rows.filter((row) => !used.has(row));
  if (!combined.length)
    return <AnalysisChart rows={rows} names={metricNames} trend={trend} onSelect={onSelect} />;
  return (
    <>
      <div className="revenue-overview-charts">
        {combined.map(([key, values]) => (
          <Combined
            key={key}
            rows={values}
            onSelect={onSelect}
            dimension={dimension ?? (trend ? 'period' : undefined)}
            periodLabel={periodLabel}
          />
        ))}
      </div>
      {remaining.length > 0 && (
        <AnalysisChart rows={remaining} names={metricNames} trend={trend} onSelect={onSelect} />
      )}
    </>
  );
}
