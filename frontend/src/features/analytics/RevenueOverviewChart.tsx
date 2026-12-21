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
  const [pagination, setPagination] = useState({ rows, page: 1 });
  const current = useRef({ rows, onSelect });
  useLayoutEffect(() => {
    current.current = { rows, onSelect };
  }, [rows, onSelect]);
  useEffect(() => {
    const measure = () => {
      if (root.current?.clientWidth) setVisible(true);
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (root.current) observer.observe(root.current);
    return () => observer.disconnect();
  }, []);
  const identities = [...new Set(rows.map((row) => JSON.stringify(row.dimensionKey ?? row.dimension)))];
  const allData: Datum[] = rows.map((row, index) => ({
    key: String(identities.indexOf(JSON.stringify(row.dimensionKey ?? row.dimension))),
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
  const monthlyLayout = monthlyAxisLayout(
    identities.map((_, index) => allData.find((datum) => datum.key === String(index))?.row.dimension ?? null),
    80 + 72,
  );
  const paged = !monthlyLayout && identities.length > 10;
  const page = pagination.rows === rows ? pagination.page : 1;
  const keys = identities.map((_, index) => String(index));
  const visibleKeys = paged ? keys.slice((page - 1) * 10, page * 10) : keys;
  // Retain source row keys; changing display order or page must not change drilldown identity.
  const data = allData.filter((datum) => visibleKeys.includes(datum.key));
  const labelFor = (key: string) => data.find((datum) => datum.key === key)?.label ?? '';
  const bottomPadding = monthlyLayout
    ? 45
    : Math.max(45, ...visibleKeys.map((key) => wrapCategory(labelFor(key)).split('\n').length * 16 + 18));
  const height = 320 + bottomPadding - 45;
  const minWidth = monthlyLayout?.minWidth ?? visibleKeys.length * 112 + 80 + 72;
  const groupName = dimension === 'projectName' ? '产品' : dimension === 'mappedRegion' ? '区域' : '分组';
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
        labelFormatter: (key: string) => (monthlyLayout ? labelFor(key) : wrapCategory(labelFor(key))),
        labelFontSize: 12,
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
      {
        type: dimension === 'none' ? 'point' : 'line',
        data: data
          .filter((datum) => datum.row.metric === 'grossMargin')
          .sort((a, b) => Number(a.key) - Number(b.key)),
        yField: 'amount',
        colorField: 'metric',
        legend: { color: { position: 'top' } },
        scale: { y: { key: 'margin', independent: true, nice: true } },
        axis: { y: { ...axes, position: 'right', title: '毛利率（%）', grid: false } },
        style: dimension === 'none' ? { r: 5 } : { lineWidth: 2 },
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
          {visible && <DualAxes {...config} />}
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
            dimension={dimension}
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
