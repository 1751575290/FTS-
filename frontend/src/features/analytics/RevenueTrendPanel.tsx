import { useState, type ComponentProps } from 'react';
import { AnalysisResults } from './AnalysisResults';

export function RevenueTrendPanel(
  props: Omit<
    ComponentProps<typeof AnalysisResults>,
    'mode' | 'chartMode' | 'setMode' | 'setChartMode' | 'secondary'
  >,
) {
  const [mode, setMode] = useState('chart');
  return (
    <AnalysisResults
      {...props}
      secondary
      mode={mode}
      setMode={setMode}
      chartMode="trend"
      setChartMode={() => {}}
    />
  );
}
