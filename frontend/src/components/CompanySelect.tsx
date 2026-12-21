import { Select, Tag, Tooltip } from 'antd';
import type { User } from '../api/types';
import { useUser } from '../features/auth/session';

function companyName(user: User, id: string) {
  return user.companies?.find((company) => company.id === id)?.name?.trim() || `名称未维护（${id}）`;
}

export function CompanySelect({
  value,
  onChange,
  disabled,
  'aria-label': ariaLabel,
}: {
  value: string[];
  onChange: (companyIds: string[]) => void;
  disabled?: boolean;
  'aria-label': string;
}) {
  const user = useUser();
  // Always derive options from grants, not from the display directory.
  const options = user.companyIds.map((id) => ({ value: id, label: companyName(user, id) }));
  return (
    <Select<string[]>
      aria-label={ariaLabel}
      className="company-select"
      mode="multiple"
      value={value}
      onChange={onChange}
      disabled={disabled}
      allowClear={{ label: '清空公司选择' }}
      showSearch
      placeholder="全部公司（可多选）"
      maxTagCount="responsive"
      maxTagPlaceholder={(omitted) => (
        <Tooltip title={omitted.map((option) => option.label).join('、')} trigger={['hover', 'focus']}>
          <span tabIndex={0}>+{omitted.length} 家</span>
        </Tooltip>
      )}
      popupMatchSelectWidth={420}
      styles={{ popup: { root: { maxWidth: 'calc(100vw - 32px)' } } }}
      options={options}
      filterOption={(input, option) =>
        `${option?.label} ${option?.value}`.toLocaleLowerCase().includes(input.trim().toLocaleLowerCase())
      }
      optionRender={(option) => (
        <div className="company-option">
          <span className="company-option-name">{option.label}</span>
          <span className="company-option-code">公司编码：{option.value}</span>
        </div>
      )}
      notFoundContent="没有匹配的公司"
    />
  );
}

export function CompanyScopeTag({ ids }: { ids: string[] }) {
  const user = useUser();
  const names = ids.map((id) => companyName(user, id));
  const full = names.join('、') || '全部授权公司';
  return (
    <Tooltip title={full} trigger={['hover', 'focus']}>
      <Tag className="company-scope-tag" tabIndex={0}>
        {names.length > 2 ? `${names.slice(0, 2).join('、')} 等 ${names.length} 家公司` : full}
      </Tag>
    </Tooltip>
  );
}
