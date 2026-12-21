export function formatDecimal(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  const match = String(value).match(/^(-?)(\d+)(?:\.(\d+))?$/);
  if (!match) return String(value);
  const [, sign, integer, decimal = ''] = match;
  return `${sign}${integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${decimal.padEnd(2, '0')}`;
}
export function formatPercentage(value: string | null | undefined): string {
  if (value == null || value === '') return '—';
  const match = value.match(/^(-?)(\d+)(?:\.(\d+))?$/);
  if (!match) return value;
  const [, sign, integer, fraction = ''] = match;
  // Round the displayed decimal string without converting financial values to binary floats.
  const decimals = fraction.padEnd(3, '0');
  const hundredths = BigInt(integer + decimals.slice(0, 2)) + (decimals[2] >= '5' ? 1n : 0n);
  return formatDecimal(
    `${hundredths === 0n ? '' : sign}${hundredths / 100n}.${String(hundredths % 100n).padStart(2, '0')}`,
  );
}
export function formatTime(value?: string) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { hour12: false });
}
export function isDecimalType(type: string) {
  return ['decimal', 'money', 'amount', 'numeric', 'DECIMAL'].includes(type);
}
