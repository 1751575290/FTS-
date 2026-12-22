export function isSingleMonth(scope?: { periodFrom?: string; periodTo?: string }) {
  return !!scope?.periodFrom && scope.periodFrom === scope.periodTo;
}

export function revenuePeriodLabel(scope?: { periodFrom?: string; periodTo?: string }) {
  const from = scope?.periodFrom;
  const to = scope?.periodTo;
  if (!from || !to) return '';
  if (from === to) return `${from.slice(0, 4)}年${Number(from.slice(5))}月`;
  if (from.slice(0, 4) === to.slice(0, 4) && from.endsWith('-01') && to.endsWith('-12'))
    return `${from.slice(0, 4)}年度`;
  return `${from} ～ ${to}`;
}
