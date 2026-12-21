import { Button, Space, Tag, Tooltip } from 'antd';
import type { Field } from '../../api/types';
import type { AnalyticsQuery } from './analyticsTypes';

export function RevenueControls({
  draft,
  fields,
  onChange,
  compact = false,
}: {
  draft: AnalyticsQuery;
  fields: Field[];
  onChange: (query: AnalyticsQuery) => void;
  compact?: boolean;
}) {
  const has = (key: string) => fields.some((field) => field.key === key);
  const year = draft.periodTo?.slice(0, 4);
  const choices = [
    ['period', '期间'],
    ['counterpartyName', '客户'],
    ['projectName', '分产品'],
    ['projectRegion', '游戏分区域'],
    ['mappedRegion', '分区域'],
    ['operationMode', '自主／联合运营'],
    ['channelMode', '渠道方式'],
    ['accountName', '业务／成本结构'],
  ];
  const margin = draft.metricIds.includes('grossProfit') || draft.metricIds.includes('grossMargin');
  return (
    <section
      className={`revenue-controls${compact ? ' compact-controls' : ''}`}
      aria-label="收入成本分析维度"
    >
      <div className="revenue-control-row">
        {!compact && <span className="small muted">快捷维度</span>}
        <Space wrap>
          {choices
            .filter(([key]) => !compact || ['projectName', 'mappedRegion'].includes(key))
            .map(([key, label]) => (
              <Tooltip
                key={key}
                title={
                  key === 'projectName'
                    ? '按游戏项目对比，合并同项目的区域'
                    : key === 'mappedRegion'
                      ? '按原表映射区域对比'
                      : '点击立即切换分析维度'
                }
              >
                <Button
                  size="small"
                  disabled={key === 'projectRegion' ? !has('projectName') || !has('mappedRegion') : !has(key)}
                  type={draft.dimension === key ? 'primary' : 'default'}
                  aria-pressed={draft.dimension === key}
                  onClick={() => onChange({ ...draft, dimension: key, page: 1 })}
                >
                  {label}
                </Button>
              </Tooltip>
            ))}
        </Space>
        <Tooltip
          title={
            draft.releaseId || draft.versionIds !== undefined
              ? '固定版本范围内不切换全年，请先退出固定范围'
              : year
                ? `查看 ${year} 全年与上年同期；缺月按数据完整性状态展示`
                : '先选择结束期间'
          }
        >
          <Button
            size="small"
            disabled={!year || !!draft.releaseId || draft.versionIds !== undefined || !has('accountName')}
            onClick={() =>
              onChange({
                ...draft,
                metricIds: ['cost'],
                dimension: 'accountName',
                periodFrom: `${year}-01`,
                periodTo: `${year}-12`,
                comparison: 'previous-year',
                page: 1,
              })
            }
          >
            成本结构年度同比
          </Button>
        </Tooltip>
      </div>
      {!compact && (
        <div className="small muted revenue-rule-note">
          <Tag>原始归属</Tag>未归属项目成本单独保留，待确认规则后启用收入占比分摊。
          {margin && (
            <>
              <Tag>阈值待配置</Tag>显示毛利为负的项目及毛利率变动；不自动判定异常或归因。
            </>
          )}
        </div>
      )}
    </section>
  );
}
