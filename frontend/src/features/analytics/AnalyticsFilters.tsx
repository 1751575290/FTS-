import { Button, Checkbox, Select, Tag } from 'antd';
import { CloseCircleOutlined } from '@ant-design/icons';
import type { Field } from '../../api/types';
import { CompanySelect, CompanyScopeTag } from '../../components/CompanySelect';
import { DateField } from '../../components/DateField';
import { MonthRangeField } from '../../components/MonthRangeField';
import { metricOptions, type AnalyticsQuery } from './analyticsTypes';
const comparisonLabels: Record<string, string> = {
  none: '不比较',
  'previous-period': '环比 · 上一等长期间',
  'previous-year': '同比 · 上年同期',
};
export function AnalyticsFilters({
  module,
  draft,
  applied,
  dimensions,
  onChange,
  onApply,
  onReset,
  metricPeriod,
}: {
  module: string;
  draft: AnalyticsQuery;
  applied: AnalyticsQuery;
  dimensions: Field[];
  onChange: (query: AnalyticsQuery) => void;
  onApply: () => void;
  onReset: () => void;
  metricPeriod?: string;
}) {
  const labels: Record<string, string> = {
    ...comparisonLabels,
    ...(module === 'revenue' && { 'previous-period': '环比 · 月环比' }),
  };
  const patch = (value: Partial<AnalyticsQuery>) => onChange({ ...draft, ...value });
  return (
    <section className="surface analysis-filter-strip">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onApply();
        }}
      >
        <div className="filter-strip">
          <label className="filter-field wide company-scope-field">
            公司范围
            <CompanySelect
              aria-label="分析公司范围"
              value={draft.companyIds}
              onChange={(companyIds) => patch({ companyIds })}
              disabled={!!draft.releaseId}
            />
          </label>
          <div className="filter-field" role="group" aria-label="分析期间范围">
            <span>期间范围</span>
            <MonthRangeField
              labels={['分析开始期间', '分析结束期间']}
              value={[draft.periodFrom || '', draft.periodTo || '']}
              onChange={([periodFrom, periodTo]) =>
                patch({ periodFrom: periodFrom || undefined, periodTo: periodTo || undefined })
              }
              disabled={!!draft.releaseId}
            />
          </div>
          {module !== 'revenue' && (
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
          )}
          <label className="filter-field">
            {module === 'revenue' ? '聚合维度' : '分析维度'}
            <Select
              aria-label={module === 'revenue' ? '聚合维度' : '分析维度'}
              value={module === 'revenue' && draft.dimension === 'none' ? undefined : draft.dimension}
              placeholder={module === 'revenue' ? '不聚合' : undefined}
              allowClear={
                module === 'revenue'
                  ? { clearIcon: <CloseCircleOutlined aria-label="取消聚合维度" /> }
                  : false
              }
              options={dimensions.map((field) => ({ value: field.key, label: field.label }))}
              onChange={(dimension) =>
                patch({ dimension: dimension ?? (module === 'revenue' ? 'none' : '') })
              }
              onSelect={(dimension) => {
                if (module === 'revenue' && dimension === draft.dimension) patch({ dimension: 'none' });
              }}
            />
          </label>
          {module !== 'revenue' && (
            <label className="filter-field wide">
              比较基准
              <Select
                aria-label="比较基准"
                value={draft.comparison}
                options={[
                  { value: 'none', label: '不比较' },
                  { value: 'previous-period', label: labels['previous-period'] },
                  { value: 'previous-year', label: labels['previous-year'] },
                ]}
                onChange={(comparison) => patch({ comparison })}
              />
            </label>
          )}
          {module === 'investment' && (
            <label className="filter-field">
              快照截止日
              <DateField
                aria-label="快照截止日"
                picker="date"
                value={draft.asOfDate || ''}
                onChange={(asOfDate) => patch({ asOfDate: asOfDate || undefined })}
                disabled={!!draft.releaseId}
              />
            </label>
          )}
          <div className="filter-strip-actions">
            <Button onClick={onReset} title="恢复默认筛选并立即应用">
              重置
            </Button>
            <Button
              type="primary"
              aria-label="应用分析条件"
              htmlType="submit"
              disabled={!draft.metricIds.length || !draft.dimension}
            >
              确定
            </Button>
          </div>
        </div>
        {module !== 'revenue' && (
          <div className="metric-selector">
            <span className="small muted">显示指标</span>
            <Checkbox.Group
              value={draft.metricIds}
              options={metricOptions[module].map((metric) => ({ value: metric.key, label: metric.label }))}
              onChange={(metricIds) => patch({ metricIds: metricIds as string[] })}
            />
          </div>
        )}
      </form>
      <div className="applied-bar">
        <span>已应用</span>
        <CompanyScopeTag ids={applied.companyIds} />
        <Tag>
          {applied.periodFrom || '起始不限'} ～ {applied.periodTo || '截止不限'}
        </Tag>
        {(module !== 'revenue' || applied.currency) && <Tag>{applied.currency || '分别列示各币种'}</Tag>}
        <Tag>
          {applied.dimension === 'none'
            ? '不聚合'
            : dimensions.find((field) => field.key === applied.dimension)?.label || applied.dimension}
        </Tag>
        {(module !== 'revenue' || applied.comparison !== 'none') && (
          <Tag>{labels[applied.comparison] || applied.comparison}</Tag>
        )}
        {JSON.stringify(draft) !== JSON.stringify(applied) && (
          <span className="draft-indicator">条件已修改，请应用</span>
        )}
        {module === 'revenue' && applied.versionIds !== undefined && (
          <Tag>已固定 {applied.versionIds.length} 个来源版本</Tag>
        )}
        {metricPeriod && (
          <span className="revenue-scope">
            {applied.periodMode === 'latest-year' ? '最新月指标' : '所选期间指标'}{' '}
            <strong>{metricPeriod}</strong>
          </span>
        )}
      </div>
    </section>
  );
}

export function AnalyticsSort({
  query: draft,
  patch,
  combined,
  pendingDimension,
}: {
  query: AnalyticsQuery;
  patch: (value: Partial<AnalyticsQuery>) => void;
  combined: boolean;
  pendingDimension: boolean;
}) {
  const comparisonName = draft.comparison === 'previous-period' ? '环比' : '同比';
  const chronological = draft.dimension === 'period';
  const sortingCancelled = draft.dimensionSort === 'none';
  const metrics = combined ? metricOptions.revenue.filter((m) => draft.metricIds.includes(m.key)) : [];
  const basis =
    combined && (!draft.dimensionSort || draft.dimensionSort === 'value')
      ? (draft.dimensionSortMetric ?? 'revenue')
      : (draft.dimensionSort ?? 'value');
  const cancelSorting = () => patch({ dimensionSort: 'none', dimensionOrder: undefined });

  return (
    <div
      role="group"
      aria-label="图表排序"
      style={{ display: 'flex', gap: 6, flexWrap: 'wrap', maxWidth: '100%' }}
    >
      {pendingDimension && <span style={{ alignSelf: 'center' }}>确认维度后应用排序</span>}
      <label className="filter-field" style={{ margin: 0 }}>
        <Select
          style={{ width: 142 }}
          aria-label="排序依据"
          value={chronological || sortingCancelled ? undefined : basis}
          placeholder={chronological ? '会计期间' : '不排序'}
          allowClear={{ clearIcon: <CloseCircleOutlined aria-label="取消排序依据" /> }}
          disabled={draft.dimension === 'period' || draft.dimension === 'none'}
          options={[
            { value: 'none', label: '不排序' },
            ...(combined
              ? metrics.map((m) => ({ value: m.key, label: m.label }))
              : [
                  {
                    value: 'value',
                    label: draft.dimensionSortMetric === 'grossMargin' ? '本期毛利率' : '本期金额',
                  },
                ]),
            {
              value: 'change',
              disabled: draft.comparison === 'none',
              label:
                draft.dimensionSortMetric === 'grossMargin'
                  ? `${comparisonName}变动（百分点）`
                  : `${comparisonName}变动额`,
            },
            {
              value: 'changeRate',
              label: `${comparisonName}变动率`,
              disabled: draft.comparison === 'none',
            },
            { value: 'dimension', label: '名称' },
          ]}
          onChange={(selection) => {
            if (!selection || selection === 'none') return cancelSorting();
            const dimensionOrder = draft.dimensionOrder || 'desc';
            if (metrics.some((m) => m.key === selection)) {
              patch({ dimensionSort: 'value', dimensionSortMetric: selection, dimensionOrder });
            } else if (
              selection === 'dimension' ||
              selection === 'change' ||
              selection === 'changeRate' ||
              selection === 'value'
            ) {
              patch({ dimensionSort: selection, dimensionOrder });
            }
          }}
          onSelect={(selection) => {
            if (selection === basis) cancelSorting();
          }}
        />
      </label>

      <label className="filter-field" style={{ margin: 0 }}>
        <Select
          style={{ width: 142 }}
          aria-label="金额排序"
          value={chronological || sortingCancelled ? undefined : draft.dimensionOrder || 'desc'}
          placeholder={chronological ? '月份升序' : '不排序'}
          allowClear={{ clearIcon: <CloseCircleOutlined aria-label="取消排序方向" /> }}
          disabled={sortingCancelled || draft.dimension === 'period' || draft.dimension === 'none'}
          options={[
            {
              value: 'desc',
              label:
                draft.dimensionSort === 'dimension'
                  ? '名称降序'
                  : draft.dimensionSort === 'change' || draft.dimensionSort === 'changeRate'
                    ? '变动从大到小'
                    : draft.dimensionSortMetric === 'grossMargin'
                      ? '毛利率从大到小'
                      : '金额从大到小',
            },
            {
              value: 'asc',
              label:
                draft.dimensionSort === 'dimension'
                  ? '名称升序'
                  : draft.dimensionSort === 'change' || draft.dimensionSort === 'changeRate'
                    ? '变动从小到大'
                    : draft.dimensionSortMetric === 'grossMargin'
                      ? '毛利率从小到大'
                      : '金额从小到大',
            },
          ]}
          onChange={(dimensionOrder) => (dimensionOrder ? patch({ dimensionOrder }) : cancelSorting())}
          onSelect={(dimensionOrder) => {
            if (dimensionOrder === (draft.dimensionOrder || 'desc')) cancelSorting();
          }}
        />
      </label>
    </div>
  );
}
