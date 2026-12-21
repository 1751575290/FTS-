import type { Field } from '../../api/types';

// Business groupings only. Source identifiers and bookkeeping attributes stay in details.
const choices = [
  ['projectName', '游戏项目（合并地区）'],
  ['projectRegion', '游戏项目（分地区）'],
  ['mappedRegion', '区域'],
  ['originalGameClassification', '游戏分类'],
  ['period', '会计期间'],
  ['companyName', '公司'],
  ['counterpartyName', '客户'],
  ['accountName', '会计科目'],
  ['operationMode', '运营渠道'],
  ['channelMode', '渠道平台'],
  ['mappedGameType', '游戏类型'],
  ['mappedRelationship', '关联关系'],
];

export function revenueDimensions(fields: Field[], metric = 'all'): Field[] {
  if (!fields.length) return [];
  const allowed =
    metric === 'revenue'
      ? ['projectName', 'projectRegion', 'mappedRegion', 'counterpartyName', 'operationMode', 'period']
      : metric === 'cost'
        ? ['projectName', 'projectRegion', 'mappedRegion', 'counterpartyName', 'accountName', 'period']
        : undefined;
  const dimensions = choices
    .filter(([key]) => !allowed || allowed.includes(key))
    .flatMap(([key, originalLabel]) => {
      const label = metric === 'cost' && key === 'accountName' ? '成本结构（会计科目）' : originalLabel;
      const field = fields.find((candidate) => candidate.key === key);
      if (field) return [{ ...field, label }];
      if (
        key === 'projectRegion' &&
        ['projectName', 'mappedRegion'].every((key) => fields.some((field) => field.key === key))
      )
        return [{ key, label, type: 'string' }];
      return [];
    });
  return [...dimensions, { key: 'none', label: '不聚合', type: 'string' }];
}
