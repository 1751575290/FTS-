import { plotTheme } from '../../styles/chartTheme';
import { useLayoutEffect, useRef } from 'react';
import { FinancialChart } from '../../components/FinancialChart';
import { Bar, Column, Pie, type ColumnConfig } from '@ant-design/plots';
import { Alert, theme } from 'antd';
import type { DataRow } from '../../api/types';
import { formatDecimal } from '../../components/format';
import { taxText } from './taxData';
import type { TaxReport } from './taxReports';
import { TaxPanel, type TaxPanelScope } from './TaxPanel';

const palette = ['#ec7618', '#555b65', '#a5a9b0', '#22252a', '#dcaa7e', '#d4d6da'];
function MetricPlot({
  rows,
  report,
  onSelect,
  composition = false,
}: {
  rows: DataRow[];
  report: TaxReport;
  onSelect: (row: DataRow) => void;
  composition?: boolean;
}) {
  const { token } = theme.useToken();
  const latest = useRef({ rows, onSelect });
  useLayoutEffect(() => {
    latest.current = { rows, onSelect };
  }, [rows, onSelect]);
  const horizontal = ['invoice', 'payments', 'loss', 'risk-details'].includes(report.key);
  const plottable = rows.filter(
    (row) =>
      row.values.value !== null &&
      row.values.value !== undefined &&
      taxText(row, 'value').trim() !== '' &&
      Number.isFinite(Number(row.values.value)),
  );
  const data = plottable.map((row) => {
    const metric = taxText(row, 'metric');
    const company = taxText(row, 'companyName') || taxText(row, 'companyId');
    const category = taxText(row, 'category');
    const label =
      (category === company ? company : `${company} · ${category}`) +
      (composition ? ' · ' + (report.fields.find((f) => f.key === metric)?.label || metric) : '');
    return {
      id: row.id,
      label,
      metric: report.fields.find((field) => field.key === metric)?.label || metric,
      value: Number(row.values.value) * (report.key === 'payments' && metric === 'outflow' ? -1 : 1),
      exact: `${formatDecimal(row.values.value as string)} ${taxText(row, 'currency')} ${taxText(row, 'unit')}`,
    };
  });
  if (!plottable.length) return <Alert type="info" title="当前图表没有可绘制的源值，空值未替换为零" />;
  if (
    new Set(
      plottable.map((row) => JSON.stringify([row.values.companyId, row.values.category, row.values.metric])),
    ).size !== plottable.length
  )
    return <Alert type="info" title="同一公司、分类存在多条源值，请查看明细确认合并规则" />;
  if (report.key === 'research' && taxText(plottable[0], 'unit') === '%') {
    const labels = [...new Set(data.map((d) => d.label))];
    const fields = report.fields.filter((f) => f.format === '百分比');
    const matrix = fields.map((f) =>
      labels.map((l) => data.find((d) => d.label === l && d.metric === f.label)),
    );
    return (
      <FinancialChart
        label="研发人员占比与研发费收入占比"
        onPoint={(s, i) => {
          const row = rows.find((r) => r.id === matrix[s]?.[i]?.id);
          if (row) onSelect(row);
        }}
        option={{
          legend: { type: 'scroll', top: 5 },
          tooltip: {
            trigger: 'axis',
            renderMode: 'richText',
            valueFormatter: (v: number) => formatDecimal(String(v)) + '%',
          },
          grid: { top: 60, left: 74, right: 78, bottom: 70 },
          xAxis: { type: 'category', data: labels, axisLabel: { width: 110, overflow: 'truncate' } },
          yAxis: fields.map((f, i) => ({
            type: 'value',
            name: i ? '研发费 / 收入' : '研发人员占比',
            axisLabel: { formatter: '{value}%' },
            splitLine: { show: i === 0 },
          })),
          dataZoom: labels.length > 8 ? [{ type: 'slider', endValue: 7 }] : [],
          series: fields.map((f, i) => ({
            name: f.label,
            type: 'bar',
            yAxisIndex: i,
            barMaxWidth: 40,
            color: i ? '#ed861d' : '#376fc4',
            data: matrix[i].map((d) =>
              d ? { value: d.value, itemStyle: d.value < 0 ? { color: '#cf4141' } : undefined } : null,
            ),
          })),
        }}
      />
    );
  }
  const config: ColumnConfig = {
    data,
    xField: 'label',
    yField: 'value',
    colorField: 'metric',
    height: horizontal ? Math.max(310, new Set(data.map((row) => row.label)).size * 62) : 340,
    autoFit: true,
    animate: false,
    ...(report.key === 'invoice' ? { stack: true } : { group: true }),
    scale: { color: { range: palette }, y: { zero: true, nice: true } },
    legend: { color: { position: 'top' } },
    axis: {
      x: { title: false, labelAutoEllipsis: true, labelAutoRotate: !horizontal },
      y: { title: false, grid: true },
    },
    paddingLeft: horizontal ? 150 : 60,
    style: { maxWidth: 32, cursor: 'pointer' },
    tooltip: {
      title: 'label',
      items: [(datum: (typeof data)[number]) => ({ name: datum.metric, value: datum.exact })],
    },
    interaction: {
      tooltip: {
        render: (_: unknown, info: { title: string; items: { name: string; value: string }[] }) => (
          <div style={{ padding: 12, background: token.colorBgElevated, color: token.colorText }}>
            {info.title}
            {info.items.map((item, i) => (
              <div key={i}>
                {item.name}：{item.value}
              </div>
            ))}
          </div>
        ),
      },
    },
    onReady: ({ chart }) => {
      chart.on('element:click', (event: { data?: { data?: { id?: string } } }) => {
        const row = latest.current.rows.find((item) => item.id === event.data?.data?.id);
        if (row) latest.current.onSelect(row);
      });
    },
  };
  return (
    <div
      role="img"
      style={horizontal && !composition ? { maxHeight: 520, overflowY: 'auto' } : undefined}
      aria-label={`税务图表 · ${report.label}${composition ? '构成' : '对比'}，精确数值及键盘下钻见下方明细`}
    >
      {composition ? (
        <Pie
          theme={plotTheme}
          data={data}
          height={340}
          autoFit
          animate={false}
          scale={{ color: { range: palette } }}
          tooltip={config.tooltip}
          interaction={config.interaction}
          onReady={config.onReady}
          angleField="value"
          colorField="label"
          innerRadius={0.62}
          radius={0.8}
          legend={{ color: { position: 'bottom', maxRows: 3 } }}
          label={false}
        />
      ) : horizontal ? (
        <Bar theme={plotTheme} {...config} />
      ) : (
        <Column theme={plotTheme} {...config} />
      )}
    </div>
  );
}

export function TaxCharts({
  rows,
  report,
  onSelect,
  demo = false,
  scope,
}: {
  rows: DataRow[];
  report: TaxReport;
  onSelect: (row: DataRow) => void;
  demo?: boolean;
  scope?: TaxPanelScope;
}) {
  // Only plot comparable source units together. Conversion below is for coordinates only.
  const groups = new Map<string, DataRow[]>();
  let unconfirmed = false;
  for (const row of rows) {
    if (row.values.value == null || !Number.isFinite(Number(row.values.value))) continue;
    const metric = taxText(row, 'metric');
    const format = report.fields.find((field) => field.key === metric)?.format;
    const unit = taxText(row, 'unit');
    const currency = taxText(row, 'currency').trim();
    const comparable =
      (format === '金额' &&
        ['元', '万元', '百万元'].includes(unit) &&
        !['', '未确认', '待确认'].includes(currency)) ||
      (format === '百分比' && unit === '%') ||
      (format === '项数' && unit === '项');
    if (taxText(row, 'report') !== report.key || !comparable) {
      unconfirmed = true;
      continue;
    }
    if (report.key === 'invoice' && !['used', 'remaining'].includes(metric)) continue;
    if (report.key === 'payments' && metric === 'accrued') continue;
    if (report.key === 'loss' && metric === 'lossByYear') continue;
    const key = `${taxText(row, 'period')} · ${taxText(row, 'currency')} · ${taxText(row, 'unit')} · ${taxText(row, 'sourcePeriod')} · ${taxText(row, 'basis')}`;
    const group = groups.get(key) || [];
    group.push(row);
    groups.set(key, group);
  }
  if (!groups.size)
    return (
      <Alert
        type="info"
        title={
          unconfirmed
            ? '源值单位或币种尚未确认，请先查看明细，确认后再绘图'
            : '当前记录没有可绘制的源值，空值未替换为零'
        }
      />
    );
  return (
    <>
      {unconfirmed && (
        <Alert type="info" title="部分记录单位或币种未确认，仅保留在明细中，未与其他数据混合绘图" />
      )}
      {[...groups].map(([unit, values]) => {
        const payable = report.key === 'adjustments';
        const slices = payable ? values.filter((row) => taxText(row, 'metric') === 'taxPayable') : values;
        const composable =
          (demo || values.every((row) => !!taxText(row, 'basis'))) &&
          ['regions', 'tax-types', 'adjustments'].includes(report.key) &&
          slices.every((row) => Number(row.values.value) >= 0) &&
          slices.some((row) => Number(row.values.value) > 0);
        // Duplicate source categories cannot be assumed additive; show distinct row identities.
        const unique =
          new Set(
            values.map(
              (row) => `${taxText(row, 'companyId')}|${taxText(row, 'category')}|${taxText(row, 'metric')}`,
            ),
          ).size === values.length;
        if (!unique)
          return (
            <Alert
              key={unit}
              type="info"
              title="同一公司、分类存在多条源值，请筛选分类或查看明细，确认合并规则后再汇总绘图"
            />
          );
        if (!scope)
          return (
            <section key={unit} className="surface tax-content">
              <h2>{report.label}</h2>
              <p className="muted small">{unit}</p>
              <MetricPlot rows={values} report={report} onSelect={onSelect} />
              {composable && <MetricPlot rows={slices} report={report} onSelect={onSelect} composition />}
            </section>
          );
        const metrics = [...new Set(values.map((row) => taxText(row, 'metric')))];
        const query = {
          ...scope.query,
          page: 1,
          filters: [
            ...scope.query.filters,
            ...['period', 'currency', 'unit', 'sourcePeriod', 'basis'].map((field) => ({
              field,
              operator: 'eq' as const,
              value: values[0].values[field] ?? null,
            })),
            { field: 'metric', operator: 'in' as const, value: metrics },
          ],
        };
        const initial = {
          items: values,
          chartRows: values,
          total: values.length,
          page: 1,
          pageSize: scope.query.pageSize,
          chartTruncated: false,
          versionIds: scope.versionIds,
        };
        return (
          <div key={unit} className={composable ? 'tax-chart-pair' : undefined}>
            {[false, ...(composable ? [true] : [])].map((composition) => (
              <TaxPanel
                key={String(composition)}
                title={
                  composition && payable
                    ? '应纳税额 · 构成'
                    : `${report.label} · ${composition ? '构成' : '对比'}`
                }
                scope={{
                  ...scope,
                  query:
                    composition && payable
                      ? {
                          ...query,
                          filters: [
                            ...query.filters,
                            { field: 'metric', operator: 'eq', value: 'taxPayable' },
                          ],
                        }
                      : query,
                }}
                initial={
                  composition && payable
                    ? { ...initial, items: slices, chartRows: slices, total: slices.length }
                    : initial
                }
                metrics={
                  composition && payable
                    ? []
                    : metrics.map((value) => ({
                        value,
                        label: report.fields.find((field) => field.key === value)?.label || value,
                      }))
                }
              >
                {(result) => (
                  <>
                    <p className="muted small">{unit}</p>
                    {!result.chartTruncated && (
                      <MetricPlot
                        rows={result.chartRows}
                        report={report}
                        onSelect={onSelect}
                        composition={composition}
                      />
                    )}
                    <p className="muted small">{report.presentation} 点击图形查看来源。</p>
                  </>
                )}
              </TaxPanel>
            ))}
          </div>
        );
      })}
    </>
  );
}
