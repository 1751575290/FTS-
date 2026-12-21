import { useState } from 'react';
import { Segmented } from 'antd';
import type { DataQuery } from '../../api/types';
import type { AnalysisRecord, AnalyticsQuery, AnalyticsResult } from './analyticsTypes';
import { CostStructureAnnual } from './CostStructureAnnual';
import { CostStructureTrend } from './CostStructureTrend';

export function CostStructureAnalysis({
  data,
  applied,
  onDrill,
  onSource,
}: {
  data: AnalyticsResult;
  applied: AnalyticsQuery;
  onDrill: (row: AnalysisRecord, field?: string) => void;
  onSource: (query: DataQuery) => void;
}) {
  const [mode, setMode] = useState('annual');
  return (
    <section className="cost-structure-analysis" aria-label="成本结构分析">
      <div className="table-toolbar">
        <h3>成本结构分析</h3>
        <Segmented
          aria-label="成本结构分析期间"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'annual', label: '年度对比' },
            { value: 'monthly', label: '月度趋势' },
          ]}
        />
      </div>
      {mode === 'annual' ? (
        <CostStructureAnnual data={data} applied={applied} onSource={onSource} />
      ) : (
        <CostStructureTrend data={data} applied={applied} onDrill={onDrill} />
      )}
    </section>
  );
}
