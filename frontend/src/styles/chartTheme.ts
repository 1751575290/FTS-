// Both chart engines render text outside the workspace's normal CSS cascade.
export const chartFontSize = 13;
const axisColor = '#545b65';
const legendColor = '#414852';

export const plotTheme = {
  axis: {
    labelFontSize: chartFontSize,
    labelFill: axisColor,
    labelOpacity: 1,
    titleFontSize: chartFontSize,
    titleFill: legendColor,
  },
  legendCategory: {
    itemLabelFontSize: chartFontSize,
    itemLabelFill: legendColor,
    itemLabelFillOpacity: 1,
  },
  label: { fontSize: chartFontSize },
};

const axis = {
  axisLabel: { fontSize: chartFontSize, color: axisColor },
  nameTextStyle: { fontSize: chartFontSize, color: legendColor },
};

export const financialChartTheme = {
  textStyle: { fontSize: chartFontSize },
  categoryAxis: axis,
  valueAxis: axis,
  legend: { textStyle: { fontSize: chartFontSize, color: legendColor } },
};
