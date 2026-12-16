import { expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import { renderApp } from '../../test/render';
import { AnalysisMetrics } from './AnalysisMetrics';
import { AnalysisResults } from './AnalysisResults';
import type { AnalyticsResult } from './analyticsTypes';
it('labels server-calculated comparison percentages without multiplying or treating them as ratios', () => {
  const data: AnalyticsResult = {
    version: 'synthetic',
    scope: { companyIds: ['C001'] },
    readiness: { status: 'READY', reasons: [], groupsTruncated: false },
    metrics: [
      {
        key: 'revenue',
        label: '营业收入',
        value: '300.00',
        currency: 'CNY',
        unit: '元',
        status: 'READY',
        definition: '合成口径',
        sourceDatasets: [],
        groups: [],
        reasons: [],
        comparison: { status: 'READY', value: '150.00', change: '150.00', changeRate: '100.0000' },
      },
    ],
    series: [],
    table: [],
    breakdowns: [],
    sourceVersions: [],
    ruleVersions: [],
  };
  renderApp(<AnalysisMetrics data={data} datasets={[]} busy={false} onSource={() => {}} />);
  expect(screen.getByText(/变动率（%）100.0000/)).toBeInTheDocument();
});

it('distinguishes the largest investee KPI from the grouped exposure share', () => {
  const data: AnalyticsResult = {
    version: 'synthetic-investment',
    scope: { companyIds: ['C001'] },
    readiness: { status: 'READY', reasons: [], groupsTruncated: false },
    metrics: [
      {
        key: 'topConcentration',
        label: '最大持仓集中度',
        value: '75.0000',
        currency: 'CNY',
        unit: '%',
        status: 'READY',
        definition: '最大单一被投方账面价值除以全部投资持仓',
        sourceDatasets: [],
        groups: [],
        reasons: [],
        comparison: { status: 'NOT_REQUESTED', value: null, change: null, changeRate: null },
      },
    ],
    table: [
      {
        metric: 'topConcentration',
        dimension: '合成股权',
        currency: 'CNY',
        unit: '%',
        value: '100.0000',
        status: 'READY',
      },
    ],
    series: [],
    breakdowns: [],
    sourceVersions: [],
    ruleVersions: [],
  };
  renderApp(
    <>
      <AnalysisMetrics data={data} datasets={[]} busy={false} onSource={() => {}} />
      <AnalysisResults
        data={data}
        datasets={[]}
        module="investment"
        busy={false}
        applied={{
          companyIds: ['C001'],
          metricIds: ['topConcentration'],
          dimension: 'category',
          comparison: 'none',
          filters: [],
          sort: [],
          page: 1,
          pageSize: 100,
        }}
        mode="table"
        chartMode="breakdown"
        setMode={() => {}}
        setChartMode={() => {}}
        onDrill={() => {}}
      />
    </>,
  );
  expect(screen.getByText('最大单一被投方占比 ⓘ')).toBeInTheDocument();
  const table = screen.getByRole('table', { name: '分析等价表格' });
  expect(within(table).getByText('维度敞口占比')).toBeInTheDocument();
  expect(within(table).getByText('100.0000')).toBeInTheDocument();
  expect(screen.getByText(/各维度账面价值÷同币种全部投资持仓/)).toBeInTheDocument();
});
