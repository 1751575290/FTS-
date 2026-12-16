export function formatDecimal(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  const match = String(value).match(/^(-?)(\d+)(?:\.(\d+))?$/);
  if (!match) return String(value);
  const [, sign, integer, decimal = ''] = match;
  return `${sign}${integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${decimal.padEnd(2, '0')}`;
}
export function formatTime(value?: string) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { hour12: false });
}
export function isDecimalType(type: string) {
  return ['decimal', 'money', 'amount', 'numeric', 'DECIMAL'].includes(type);
}
