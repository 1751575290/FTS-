import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button, theme } from 'antd';
import { MinusOutlined, PlusOutlined } from '@ant-design/icons';
import { Bar, Column, Line, type ColumnConfig } from '@ant-design/plots';
import { analysisDimensionLabel, statusLabels, type AnalysisRecord } from './analyticsTypes';
import { formatDecimal, formatPercentage } from '../../components/format';
import { EmptyState } from '../../components/States';
import { monthlyAxisLayout } from './monthlyAxisLayout';
import type { ProjectLossMarker } from './projectLoss';
interface ChartDatum {
  key: string;
  label: string;
  amount: number;
  row: AnalysisRecord;
  previous?: boolean;
  series?: string;
}
interface ProjectExpansion {
  expanded: string[];
  onToggle: (row: AnalysisRecord) => void;
  busy: boolean;
}
function ChartGroup({
  rows,
  label,
  trend,
  onSelect,
  horizontal = false,
  compare = false,
  comparisonLabel = '基期',
  showValues = false,
  projectExpansion,
  lossMarker,
}: {
  rows: AnalysisRecord[];
  label: string;
  trend: boolean;
  onSelect: (row: AnalysisRecord, previous?: boolean) => void;
  horizontal?: boolean;
  compare?: boolean;
  comparisonLabel?: string;
  showValues?: boolean;
  projectExpansion?: ProjectExpansion;
  lossMarker?: ProjectLossMarker;
}) {
  const { token } = theme.useToken();
  const root = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const selection = useRef({ rows, onSelect, projectExpansion });
  const [projectPositions, setProjectPositions] = useState<{ left: number; centers: number[] }>();
  // onReady registers once; drilldown must use the latest query and version scope.
  useLayoutEffect(() => {
    selection.current = { rows, onSelect, projectExpansion };
  }, [rows, onSelect, projectExpansion]);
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
      label: analysisDimensionLabel(row),
      // Numeric conversion is for coordinates only; never totals or displayed amounts.
      amount: Number(row.value),
      row,
      series: '本期',
    };
    const current = row.status === 'READY' && row.value !== null ? [datum] : [];
    return compare &&
      row.comparison?.status === 'READY' &&
      row.comparison.value !== null &&
      row.comparison.value !== undefined
      ? [
          ...current,
          { ...datum, amount: Number(row.comparison.value), previous: true, series: comparisonLabel },
        ]
      : current;
  });
  const percentage = rows[0]?.unit === '%';
  const formatChartValue = (datum: ChartDatum) => {
    const value = datum.previous ? datum.row.comparison?.value : datum.row.value;
    return percentage ? `${formatPercentage(value)}%` : formatDecimal(value);
  };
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
    paddingLeft: horizontal ? 260 : 80,
    paddingRight: horizontal && showValues ? 135 : 25,
    paddingBottom: 70,
    scale: {
      x: { type: trend ? 'point' : 'band', domain: rows.map((_, index) => String(index)) },
      y: { zero: true, nice: true },
      ...(compare && {
        color: { domain: ['本期', comparisonLabel], range: [token.colorPrimary, '#8b9098'] },
      }),
    },
    axis: {
      x: {
        title: false,
        labelFormatter: (key: string) => {
          const row = rows[Number(key)];
          return row
            ? `${projectExpansion && row.projectId ? '↳ ' : ''}${analysisDimensionLabel(row)}${lossMarker?.(row) ? ' · 亏损达阈值' : ''}${projectExpansion && row.status !== 'READY' ? ` · ${statusLabels[row.status] || row.status}` : ''}`
            : '空值';
        },
        labelFill: token.colorTextSecondary,
        labelOpacity: 1,
        labelAutoRotate: false,
        transform:
          !horizontal && rows.length > 6 ? [{ type: 'rotate', optionalAngles: [30] }, { type: 'hide' }] : [],
        labelAutoEllipsis: !horizontal,
        labelAutoWrap: horizontal,
        ...(horizontal && { labelWordWrap: true, labelWordWrapWidth: projectExpansion ? 207 : 235 }),
        ...monthlyLayout?.axis,
        // Keep category controls before the names, separate from negative bar-end values.
        labelSpacing: projectExpansion ? 220 : 8,
        ...(projectExpansion && { labelTextAlign: 'left' }),
        line: true,
        lineStroke: token.colorBorder,
      },
      y: {
        title: horizontal ? rows[0]?.unit || false : false,
        ...(horizontal && {
          position: 'bottom',
          line: true,
          tick: true,
          grid: true,
          tickCount: 6,
          labelAutoHide: false,
        }),
        labelFormatter: (value: number) =>
          percentage
            ? `${formatPercentage(String(value))}%`
            : Number(value).toLocaleString('zh-CN', { notation: 'compact' }),
        labelFill: token.colorTextSecondary,
        labelOpacity: 1,
        gridStroke: token.colorBorderSecondary,
      },
    },
    legend: compare ? { color: { position: 'bottom' } } : false,
    ...(showValues && {
      label: {
        text: formatChartValue,
        position: horizontal ? (datum: ChartDatum) => (datum.amount < 0 ? 'left' : 'right') : 'top',
        style: {
          fontSize: 12,
          fill: token.colorText,
          ...(horizontal && {
            textAlign: (datum: ChartDatum) => (datum.amount < 0 ? 'end' : 'start'),
            dx: (datum: ChartDatum) => (datum.amount < 0 ? -8 : 8),
          }),
        },
        transform: [{ type: 'overlapHide' }],
      },
    }),
    ...(compare && { colorField: 'series', group: true }),
    tooltip: {
      title: 'label',
      items: [
        (datum: ChartDatum) => ({
          name: '数值',
          rowKey: datum.key,
          previous: datum.previous,
          value: `${compare ? datum.series + ' ' : ''}${formatChartValue(datum)}${percentage ? '' : ` ${datum.row.currency || ''} ${datum.row.unit || ''}`}${!datum.previous && datum.row.shareStatus === 'READY' ? ` · 占比 ${formatPercentage(datum.row.share)}%` : ''}${!datum.previous && lossMarker?.(datum.row) ? `\n${lossMarker(datum.row)}` : ''}`,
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
      const alignProjectButtons = () => {
        if (!horizontal || !selection.current.projectExpansion) return;
        const coordinate = chart.getCoordinate();
        const view = chart.getView();
        const scale = chart.getScale()?.x as
          | { map: (key: string) => number; getBandWidth?: () => number }
          | undefined;
        if (!coordinate || !view || !scale) return;
        const { paddingLeft, marginLeft, paddingTop, marginTop } = view.layout;
        const next = {
          left: paddingLeft + marginLeft,
          centers: selection.current.rows.map(
            (_, index) =>
              coordinate.map([scale.map(String(index)) + (scale.getBandWidth?.() || 0) / 2, 0])[1] +
              paddingTop +
              marginTop,
          ),
        };
        setProjectPositions((current) =>
          current &&
          current.left === next.left &&
          current.centers.length === next.centers.length &&
          current.centers.every((center, index) => center === next.centers[index])
            ? current
            : next,
        );
      };
      chart.on('afterrender', alignProjectButtons);
      alignProjectButtons();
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
          className="analysis-chart-plot"
          style={{ height: chartHeight, minWidth: monthlyLayout?.minWidth }}
        >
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
                  style={{
                    fill: (datum: ChartDatum) =>
                      datum.previous
                        ? '#8b9098'
                        : lossMarker?.(datum.row)
                          ? token.colorError
                          : token.colorPrimary,
                    maxWidth: 28,
                    cursor: 'pointer',
                  }}
                />
              ) : (
                <Column
                  {...config}
                  style={{
                    fill: (datum: ChartDatum) =>
                      datum.previous
                        ? '#8b9098'
                        : lossMarker?.(datum.row)
                          ? token.colorError
                          : token.colorPrimary,
                    maxWidth: 48,
                    cursor: 'pointer',
                  }}
                />
              ))}
          </div>
          {horizontal &&
            projectExpansion &&
            rows.map((row, index) => {
              if (!row.projectGroup || row.projectId) return null;
              const expanded = projectExpansion.expanded.includes(row.projectGroup);
              const limitReached = !expanded && projectExpansion.expanded.length >= 20;
              return (
                <Button
                  key={JSON.stringify([row.projectGroup, row.dimensionKey])}
                  className="analysis-project-toggle"
                  type="text"
                  size="small"
                  aria-label={`${expanded ? '收起' : '展开'}${row.dimension}`}
                  aria-expanded={expanded}
                  title={
                    limitReached
                      ? '最多同时展开 20 个项目，请先收起其他项目'
                      : expanded
                        ? '收起地区明细'
                        : '展开地区明细'
                  }
                  disabled={projectExpansion.busy || limitReached}
                  icon={expanded ? <MinusOutlined /> : <PlusOutlined />}
                  style={{
                    left: (projectPositions?.left ?? 260) - 246,
                    top:
                      projectPositions?.centers[index] ??
                      20 + ((chartHeight - 90) * (index + 0.5)) / rows.length,
                  }}
                  onClick={() => projectExpansion.onToggle(row)}
                />
              );
            })}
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
  comparisonLabel = '基期',
  showValues = false,
  projectExpansion,
  lossMarker,
}: {
  rows: AnalysisRecord[];
  names: Record<string, string>;
  trend: boolean;
  onSelect: (row: AnalysisRecord, previous?: boolean) => void;
  horizontal?: boolean;
  compare?: boolean;
  comparisonLabel?: string;
  showValues?: boolean;
  projectExpansion?: ProjectExpansion;
  lossMarker?: ProjectLossMarker;
}) {
  const groups = new Map<string, AnalysisRecord[]>();
  rows
    .filter(
      (row) =>
        (row.value !== null && row.status === 'READY') ||
        (projectExpansion && row.projectGroup && !row.projectId),
    )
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
          comparisonLabel={comparisonLabel}
          showValues={showValues}
          projectExpansion={projectExpansion}
          lossMarker={lossMarker}
        />
      ))}
    </div>
  ) : (
    <EmptyState description="当前条件没有可绘制的数据，请查看指标状态与口径说明" />
  );
}
