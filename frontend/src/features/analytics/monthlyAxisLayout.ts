// Reserve enough horizontal space for every full YYYY-MM label at 12px.
// Overflow stays inside the chart; dates are never shortened or skipped.
export function monthlyAxisLayout(labels: (string | null)[], horizontalPadding: number) {
  if (!labels.length || !labels.every((label) => label !== null && /^\d{4}-(0[1-9]|1[0-2])$/.test(label)))
    return undefined;
  return {
    minWidth: labels.length * 72 + horizontalPadding,
    axis: {
      labelFontSize: 12,
      labelAutoRotate: false,
      labelAutoHide: false,
      labelAutoEllipsis: false,
      labelAutoWrap: false,
      transform: [],
    },
  };
}
