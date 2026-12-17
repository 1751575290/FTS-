const moduleTitles: Record<string, string> = {
  revenue: '收入与成本',
  expense: '费用分析',
  investment: '投资与基金',
};

export function moduleDetailDestination(module: string, dataset: string) {
  if (!Object.hasOwn(moduleTitles, module) || !dataset) return undefined;
  const params = new URLSearchParams({ tab: 'data', dataset, scope: 'active' });
  return { path: `/${module}?${params}`, title: moduleTitles[module] };
}

export function isFinancialModule(module: string) {
  return Object.hasOwn(moduleTitles, module);
}
