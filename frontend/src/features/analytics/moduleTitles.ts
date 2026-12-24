export const financialModuleTitles: Record<string, string> = {
  revenue: '收入、成本、毛利管理',
  expense: '费用管理',
  investment: '投资管理',
};

export function financialModuleTitle(module: string, fallback = '财务分析') {
  return financialModuleTitles[module] || fallback;
}
