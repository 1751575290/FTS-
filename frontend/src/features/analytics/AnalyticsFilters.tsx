import { Button, Checkbox, Select, Tag } from 'antd';
import type { Field } from '../../api/types';
import { useUser } from '../auth/session';
import { metricOptions, type AnalyticsQuery } from './analyticsTypes';
const comparisonLabels: Record<string, string> = {
  none: '不比较',
  'previous-period': '环比 · 上一等长期间',
  'previous-year': '同比 · 上年同期间',
};
export function AnalyticsFilters({
  module,
  draft,
  applied,
  dimensions,
  onChange,
  onApply,
}: {
  module: string;
  draft: AnalyticsQuery;
  applied: AnalyticsQuery;
  dimensions: Field[];
  onChange: (query: AnalyticsQuery) => void;
  onApply: () => void;
}) {
  const user = useUser();
  const patch = (value: Partial<AnalyticsQuery>) => onChange({ ...draft, ...value });
  return (
    <section className="surface">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onApply();
        }}
      >
        <div className="filter-grid">
          <label className="filter-field wide">
            公司范围
            <Select
              aria-label="分析公司范围"
              mode="multiple"
              value={draft.companyIds}
              placeholder="全部授权公司"
              options={user.companyIds.map((value) => ({ value, label: value }))}
              onChange={(companyIds) => patch({ companyIds })}
              disabled={!!draft.releaseId}
            />
          </label>
          <label className="filter-field">
            开始期间
            <input
              aria-label="分析开始期间"
              type="month"
              value={draft.periodFrom || ''}
              onChange={(event) => patch({ periodFrom: event.target.value || undefined })}
              disabled={!!draft.releaseId}
            />
          </label>
          <label className="filter-field">
            结束期间
            <input
              aria-label="分析结束期间"
              type="month"
              min={draft.periodFrom || undefined}
              value={draft.periodTo || ''}
              onChange={(event) => patch({ periodTo: event.target.value || undefined })}
              disabled={!!draft.releaseId}
            />
          </label>
          <label className="filter-field">
            报表币种
            <Select
              aria-label="分析报表币种"
              allowClear
              value={draft.currency}
              placeholder="全部币种"
              options={['CNY', 'USD', 'HKD', 'EUR', 'JPY'].map((value) => ({ value, label: value }))}
              onChange={(currency) => patch({ currency })}
            />
          </label>
          <label className="filter-field">
            分析维度
            <Select
              aria-label="分析维度"
              value={draft.dimension}
              options={dimensions.map((field) => ({ value: field.key, label: field.label }))}
              onChange={(dimension) => patch({ dimension })}
            />
          </label>
          <label className="filter-field wide">
            比较基准
            <Select
              aria-label="比较基准"
              value={draft.comparison}
              options={[
                { value: 'none', label: '不比较' },
                { value: 'previous-period', label: '环比 · 上一等长期间' },
                { value: 'previous-year', label: '同比 · 上年同期间' },
              ]}
              onChange={(comparison) => patch({ comparison })}
            />
          </label>
          {module === 'investment' && (
            <label className="filter-field">
              快照截止日
              <input
                aria-label="快照截止日"
                type="date"
                value={draft.asOfDate || ''}
                onChange={(event) => patch({ asOfDate: event.target.value || undefined })}
                disabled={!!draft.releaseId}
              />
            </label>
          )}
          <Button type="primary" htmlType="submit" disabled={!draft.metricIds.length || !draft.dimension}>
            应用分析条件
          </Button>
        </div>
        <div className="metric-selector">
          <span className="small muted">显示指标</span>
          <Checkbox.Group
            value={draft.metricIds}
            options={metricOptions[module].map((metric) => ({ value: metric.key, label: metric.label }))}
            onChange={(metricIds) => patch({ metricIds: metricIds as string[] })}
          />
        </div>
      </form>
      <div className="applied-bar">
        <span>已应用</span>
        <Tag>{applied.companyIds.join('、') || '全部授权公司'}</Tag>
        <Tag>
          {applied.periodFrom || '起始不限'} ～ {applied.periodTo || '截止不限'}
        </Tag>
        <Tag>{applied.currency || '分别列示各币种'}</Tag>
        <Tag>{dimensions.find((field) => field.key === applied.dimension)?.label || applied.dimension}</Tag>
        <Tag>{comparisonLabels[applied.comparison] || applied.comparison}</Tag>
        {JSON.stringify(draft) !== JSON.stringify(applied) && (
          <span className="draft-indicator">条件已修改，请应用</span>
        )}
      </div>
    </section>
  );
}
