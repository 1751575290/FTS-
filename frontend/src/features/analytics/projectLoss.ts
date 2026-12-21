import { formatDecimal } from '../../components/format';
import type { AnalysisRecord } from './analyticsTypes';

export type ProjectLossMarker = (row: AnalysisRecord) => string | undefined;
export const validLossThreshold = (value: string) => /^\d+(?:\.\d+)?$/.test(value);
const unitScale: Record<string, number> = { 元: 0, 万元: 4, 亿元: 8 };
const identity = (row: AnalysisRecord) =>
  JSON.stringify([
    row.dimensionKey ?? row.dimension,
    row.projectGroup,
    row.projectId,
    row.currency,
    row.sourceUnit ?? row.unit,
  ]);

// Compare already aggregated server decimals for display only. No browser totals,
// filtering or monetary floating point arithmetic; original source rows stay intact.
function reachesLossThreshold(value: string, threshold: string, scale: number) {
  const loss = /^-(\d+)(?:\.(\d+))?$/.exec(value);
  if (!loss || !validLossThreshold(threshold)) return false;
  const [, integer, fraction = ''] = loss;
  const [limitInteger, limitFraction = ''] = threshold.split('.');
  const digits = Math.max(fraction.length, limitFraction.length);
  const amount = BigInt(integer + fraction.padEnd(digits, '0')) * 10n ** BigInt(scale);
  const limit = BigInt(limitInteger + limitFraction.padEnd(digits, '0'));
  return amount > 0n && amount >= limit;
}

export function projectLossMarker(rows: AnalysisRecord[], threshold: string): ProjectLossMarker {
  const marked = new Map<string, string>();
  for (const row of rows) {
    const scale = row.unit ? unitScale[row.unit] : undefined;
    if (
      row.metric !== 'grossProfit' ||
      row.status !== 'READY' ||
      row.value == null ||
      !row.currency ||
      scale === undefined ||
      !reachesLossThreshold(row.value, threshold, scale)
    )
      continue;
    marked.set(
      identity(row),
      `亏损达阈值 · 本期毛利 ${formatDecimal(row.value)} ${row.currency} ${row.unit}`,
    );
  }
  return (row) => marked.get(identity(row));
}
