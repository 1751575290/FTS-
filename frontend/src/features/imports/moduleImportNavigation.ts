const moduleTitles: Record<string, string> = {
  revenue: '收入与成本',
  expense: '费用分析',
  investment: '投资与基金',
  tax: '税务管理',
};

export function moduleDetailDestination(module: string, dataset: string, batchId?: string) {
  if (!Object.hasOwn(moduleTitles, module) || !dataset) return undefined;
  const params = new URLSearchParams({ tab: 'data', dataset, scope: 'active' });
  if (module === 'tax') {
    params.set('dataMode', 'actual');
    params.set('period', 'all');
    params.set('report', 'all');
    if (batchId) params.set('batch', batchId);
    if (dataset === 'tax_case') params.set('section', 'risk');
  }
  return { path: `/${module}?${params}`, title: moduleTitles[module] };
}

export function isFinancialModule(module: string) {
  return Object.hasOwn(moduleTitles, module);
}
