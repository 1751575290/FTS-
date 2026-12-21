import { Button, Input, Select, Tag } from 'antd';
import { SearchOutlined } from '@ant-design/icons';
import type { FilterDraft } from './queryState';
import type { Field } from '../../api/types';
import { CompanySelect, CompanyScopeTag } from '../../components/CompanySelect';
import { MonthRangeField } from '../../components/MonthRangeField';
export function FilterBar({
  draft,
  applied,
  onChange,
  onApply,
  onReset,
  busy,
  searchFields,
}: {
  draft: FilterDraft;
  applied: FilterDraft;
  onChange: (draft: FilterDraft) => void;
  onApply: () => void;
  onReset: () => void;
  busy: boolean;
  searchFields: Field[];
}) {
  const changed = JSON.stringify(draft) !== JSON.stringify(applied);
  const patch = (value: Partial<FilterDraft>) => onChange({ ...draft, ...value });
  return (
    <section className="surface">
      <form
        className="filter-strip"
        onSubmit={(event) => {
          event.preventDefault();
          onApply();
        }}
      >
        <label className="filter-field wide company-scope-field">
          公司范围
          <CompanySelect
            aria-label="公司范围"
            value={draft.companyIds}
            onChange={(companyIds) => patch({ companyIds })}
          />
        </label>
        <div className="filter-field" role="group" aria-label="期间范围">
          <span>期间范围</span>
          <MonthRangeField
            value={[draft.periodFrom, draft.periodTo]}
            onChange={([periodFrom, periodTo]) => patch({ periodFrom, periodTo })}
          />
        </div>
        <label className="filter-field">
          报表币种
          <Select
            aria-label="报表币种"
            value={draft.currency || undefined}
            allowClear
            placeholder="全部币种"
            onChange={(currency) => patch({ currency: currency || '' })}
            options={['CNY', 'USD', 'HKD', 'EUR', 'JPY', 'SGD'].map((value) => ({ value, label: value }))}
          />
        </label>
        <label className="filter-field">
          检索字段
          <Select
            aria-label="检索字段"
            value={draft.searchField || undefined}
            disabled={!searchFields.length}
            placeholder="暂无文本检索字段"
            onChange={(searchField) => patch({ searchField })}
            options={searchFields.map((field) => ({ value: field.key, label: field.label }))}
          />
        </label>
        <label className="filter-field wide">
          关键词
          <Input
            aria-label="关键词"
            placeholder="输入完整或部分名称"
            allowClear
            disabled={!searchFields.length}
            value={draft.search}
            onChange={(event) => patch({ search: event.target.value })}
          />
        </label>
        <div className="filter-actions">
          <Button
            type="primary"
            htmlType="submit"
            aria-label="查询"
            icon={<SearchOutlined aria-hidden />}
            loading={busy}
          >
            查询
          </Button>
          <Button onClick={onReset}>重置</Button>
        </div>
      </form>
      <div className="applied-bar">
        <span>已应用范围</span>
        <CompanyScopeTag ids={applied.companyIds} />
        <Tag>
          {applied.periodFrom || '不限起期'} — {applied.periodTo || '不限止期'}
        </Tag>
        <Tag>{applied.currency || '报表金额 · 按币种区分'}</Tag>
        {applied.search && <Tag>关键词：{applied.search}</Tag>}
        {changed && <span className="draft-indicator">筛选已修改，点击查询后生效</span>}
      </div>
    </section>
  );
}
