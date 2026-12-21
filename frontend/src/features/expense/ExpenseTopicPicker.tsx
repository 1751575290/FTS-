import { Cascader } from 'antd';
import { compositionSummary, expenseSpecialties, type ExpenseView } from './expenseTypes';

const period = '期间费用';
const special = '成本费用专项';
const behavior = '固定与变动';
const depreciation = '折旧摊销';
const detail = '按月明细构成';
const department = '按月部门分布';
const supplier = '按月供应商分布';
const dimensions: Record<string, string> = {
  [detail]: 'expenseAccountLevel3',
  [department]: 'departmentName',
  [supplier]: 'counterpartyName',
};
const breakdowns: Record<string, string[]> = {
  职工薪酬: [detail, department],
  外包服务费: [detail, supplier],
  中介服务费: [supplier, department],
  业务招待费: [department],
  差旅费: [detail, department, supplier],
  交通费: [detail, department],
  办公费: [department],
  物业租赁费: [detail, supplier],
  AI工具费用: [department],
};
const assets: Record<string, string> = {
  折旧摊销: 'expenseAccountLevel2',
  固定资产折旧费: 'expenseAccountLevel3',
  无形资产摊销费: 'expenseAccountLevel3',
  游戏项目摊销: 'projectName',
  使用权资产折旧: 'counterpartyName',
};
const costTypes: Record<string, string> = { 固定成本: '固定费用月度构成', 变动成本: '变动费用月度构成' };
type Option = { value: string; label: string; children?: Option[]; disabled?: boolean };
function option(label: string, children?: Option[]): Option {
  return { value: label, label, children };
}
function pending(label: string) {
  return { ...option(label), disabled: true };
}
const options = [
  option(period, [
    option('费用总览'),
    option(
      '费用构成',
      ['销售费用', '研发费用', '管理费用', '财务费用'].map((name) => option(name)),
    ),
  ]),
  option(special, [
    ...expenseSpecialties
      .filter((name) => name === depreciation || !assets[name])
      .map((name) => {
        if (name === depreciation)
          return option(
            name,
            Object.keys(assets).map((key) => option(key === depreciation ? '折旧摊销合计' : key)),
          );
        const choices = breakdowns[name];
        if (!choices || choices.length === 1) return option(name);
        const children = choices.map((choice) => option(choice));
        if (name === '职工薪酬') children.push(pending('每月人数（待接入）'));
        return option(name, children);
      }),
  ]),
  option(behavior, [
    option('成本性态分布'),
    ...Object.values(costTypes).map((name) => option(name)),
    pending('可控成本（待定规则）'),
    pending('费用异常提示（待定规则）'),
  ]),
];

type Selection = {
  view: ExpenseView;
  category?: string;
  specialty: string;
  dimension: string;
  monthly?: boolean;
  behavior?: string;
};
function pathFor(s: Selection) {
  if (s.view === 'overview' && s.category === compositionSummary) return [period, '费用构成'];
  if (s.view === 'overview') return s.category ? [period, '费用构成', s.category] : [period, '费用总览'];
  if (s.view === 'behavior') {
    const cost = s.behavior && costTypes[s.behavior];
    if (cost && s.monthly && s.dimension === 'expenseAccountLevel2') return [behavior, cost];
    return s.dimension === 'costBehavior' && !s.behavior ? [behavior, '成本性态分布'] : [behavior];
  }
  if (assets[s.specialty])
    return [special, depreciation, s.specialty === depreciation ? '折旧摊销合计' : s.specialty];
  const choices = breakdowns[s.specialty];
  const dim = s.dimension.startsWith('departmentLevel') ? 'departmentName' : s.dimension;
  const choice = s.monthly && choices?.find((key) => dimensions[key] === dim);
  return choice && choices.length > 1 ? [special, s.specialty, choice] : [special, s.specialty];
}

export function ExpenseTopicPicker({
  selection,
  onPick,
}: {
  selection: Selection;
  onPick: (next: Selection) => void;
}) {
  return (
    <Cascader
      aria-label="分析主题"
      className="expense-topic"
      options={options}
      allowClear={false}
      changeOnSelect
      value={pathFor(selection)}
      displayRender={(labels) => (labels.length === 1 ? labels[0] : labels.slice(1).join(' / '))}
      onChange={(path) => {
        const [group, topic, child] = path.map(String);
        if (
          !topic ||
          (group === special && !child && (topic === depreciation || breakdowns[topic]?.length > 1))
        )
          return;
        if (group === period)
          return onPick({
            ...selection,
            view: 'overview',
            category: topic === '费用构成' ? (child ?? compositionSummary) : undefined,
          });
        if (group === behavior) {
          const cost = Object.keys(costTypes).find((key) => costTypes[key] === topic);
          return onPick({
            ...selection,
            view: 'behavior',
            dimension: cost ? 'expenseAccountLevel2' : 'costBehavior',
            monthly: !!cost,
            behavior: cost,
          });
        }
        const specialty = topic === depreciation && child !== '折旧摊销合计' ? child : topic;
        const dim = assets[specialty] ?? dimensions[child ?? breakdowns[topic]?.[0]];
        onPick({ view: 'special', specialty, dimension: dim ?? 'expenseAccountLevel2', monthly: !!dim });
      }}
    />
  );
}
