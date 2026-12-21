import { expect, it } from 'vitest';
import type { AnalysisRecord } from './analyticsTypes';
import { projectLossMarker } from './projectLoss';

const profit: AnalysisRecord = {
  metric: 'grossProfit',
  dimension: '同名项目',
  dimensionKey: '["20018"]',
  projectGroup: '20018',
  currency: 'CNY',
  unit: '元',
  sourceUnit: '元',
  value: '-1000.00',
  status: 'READY',
};
it('marks the inclusive loss boundary, not smaller losses, zero, profit or unavailable values', () => {
  for (const [value, marked] of [
    ['-1000', true],
    ['-1000.01', true],
    ['-999.99', false],
    ['0', false],
    ['1000', false],
    [null, false],
  ] as const) {
    const row = { ...profit, value };
    expect(!!projectLossMarker([row], '1000')(row)).toBe(marked);
  }
  expect(projectLossMarker([{ ...profit, status: 'PENDING' }], '1000')(profit)).toBeUndefined();
  expect(projectLossMarker([{ ...profit, value: '0' }], '0')(profit)).toBeUndefined();
});
it('compares exact decimal amounts and converts monetary units without floating point rounding', () => {
  const huge = { ...profit, value: '-9007199254740993.01' };
  expect(projectLossMarker([huge], '9007199254740993.02')(huge)).toBeUndefined();
  expect(projectLossMarker([huge], '9007199254740993.01')(huge)).toContain('亏损达阈值');
  for (const [unit, value] of [
    ['万元', '-0.1'],
    ['亿元', '-0.00001'],
  ]) {
    const row = { ...profit, unit, sourceUnit: unit, value };
    expect(projectLossMarker([row], '1000')(row)).toContain('亏损达阈值');
    expect(projectLossMarker([row], '1000.01')(row)).toBeUndefined();
  }
});
it('matches project identifiers, currency and source units for all metrics including regional children', () => {
  const child = { ...profit, projectId: '2001804', dimensionKey: '["2001804","韩国"]', value: '-2000' };
  const parent = { ...profit, value: '500' };
  const marker = projectLossMarker([parent, child], '1000');
  for (const metric of ['revenue', 'cost', 'grossProfit', 'grossMargin']) {
    const row = { ...child, metric, unit: metric === 'grossMargin' ? '%' : '元', value: '10' };
    expect(marker(row)).toContain('本期毛利 -2,000.00 CNY 元');
    expect(marker({ ...row, currency: 'USD' })).toBeUndefined();
    expect(marker({ ...row, sourceUnit: '万元' })).toBeUndefined();
    expect(marker({ ...row, dimensionKey: '["90000"]' })).toBeUndefined();
  }
  expect(marker(parent)).toBeUndefined();
  expect(projectLossMarker([{ ...profit, unit: null, sourceUnit: null }], '1000')(profit)).toBeUndefined();
  expect(projectLossMarker([profit], '-1')(profit)).toBeUndefined();
  expect(projectLossMarker([profit], '')(profit)).toBeUndefined();
});
