import { plotTheme } from '../../styles/chartTheme';
import { Alert, theme } from 'antd';
import { useLayoutEffect, useRef } from 'react';
import { Pie } from '@ant-design/plots';
import { analysisDimensionLabel, type AnalysisRecord } from './analyticsTypes';
import { formatDecimal } from '../../components/format';

/** Coordinates use numbers; labels and percentages retain server decimal strings. */
export function RevenueComposition({
  rows,
  truncated,
  onSelect,
}: {
  rows: AnalysisRecord[];
  truncated: boolean;
  onSelect: (row: AnalysisRecord) => void;
}) {
  const { token } = theme.useToken();
  const selectRef = useRef(onSelect);
  useLayoutEffect(() => {
    selectRef.current = onSelect;
  }, [onSelect]);
  const groups = new Map<string, AnalysisRecord[]>();
  for (const row of rows) {
    const key = JSON.stringify([row.metric, row.currency, row.sourceUnit]);
    groups.set(key, [...(groups.get(key) || []), row]);
  }
  if (
    truncated ||
    !rows.length ||
    rows.some(
      (row) =>
        row.status !== 'READY' ||
        row.shareStatus !== 'READY' ||
        row.share == null ||
        row.value == null ||
        row.value.startsWith('-'),
    )
  )
    return (
      <div className="analysis-composition-note">
        <Alert
          type="info"
          title="当前范围不适合展示构成占比：需要完整、非负且分母非零的金额数据。条形图仍保留全部可用值。"
        />
      </div>
    );
  return (
    <div className="revenue-composition">
      {[...groups].map(([key, values]) => (
        <section key={key} aria-label="本期构成占比">
          <h3>
            本期构成占比 · {values[0].currency} · {values[0].sourceUnit || values[0].unit}
          </h3>
          <div role="img" aria-label="本期金额构成环图">
            <Pie
              theme={plotTheme}
              data={values.map((row, index) => ({ key: String(index), amount: Number(row.value), row }))}
              angleField="amount"
              colorField="key"
              innerRadius={0.62}
              height={320}
              animate={false}
              scale={{
                color: { range: [token.colorPrimary, '#ffc28a', '#5c626b', '#858b94', '#b5bac2', '#dedfe2'] },
              }}
              legend={false}
              label={{
                text: (datum: { row: AnalysisRecord }) => `${formatDecimal(datum.row.share)}%`,
                position: 'outside',
                transform: [{ type: 'overlapHide' }],
              }}
              tooltip={{
                title: (datum: { row: AnalysisRecord }) => analysisDimensionLabel(datum.row),
                items: [
                  (datum: { row: AnalysisRecord }) => ({
                    name: '本期',
                    value: `${formatDecimal(datum.row.value)} ${datum.row.unit} · ${formatDecimal(datum.row.share)}%`,
                  }),
                ],
              }}
              onReady={({ chart }) =>
                chart.on('element:click', (event: { data?: { data?: { row?: AnalysisRecord } } }) => {
                  const row = event.data?.data?.row;
                  if (row) selectRef.current(row);
                })
              }
            />
          </div>
          <div className="composition-legend">
            {values.map((row, index) => (
              <button
                type="button"
                key={row.dimensionKey || `${row.dimension}:${index}`}
                onClick={() => onSelect(row)}
              >
                <span
                  style={{
                    background: [token.colorPrimary, '#ffc28a', '#5c626b', '#858b94', '#b5bac2', '#dedfe2'][
                      index % 6
                    ],
                  }}
                />
                {analysisDimensionLabel(row)}：{formatDecimal(row.share)}%
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
