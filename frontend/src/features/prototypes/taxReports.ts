export interface TaxField {
  key: string;
  label: string;
  format: string;
  source: string;
  summary: string;
}
const amount = (key: string, label: string, source: string): TaxField => ({
  key,
  label,
  format: '金额',
  source,
  summary: '统一币种、单位、期间后汇总；规则待确认',
});
const ratio = (key: string, label: string, source: string): TaxField => ({
  key,
  label,
  format: '百分比',
  source,
  summary: '按汇总分子、分母重算，不直接平均；规则待确认',
});

const count = (key: string, label: string): TaxField => ({
  key,
  label,
  format: '项数',
  source: '税务事项台账；来源与唯一事项编号待确认',
  summary: '按事项去重；跨公司事项及统计期间规则待确认',
});

export const taxSections = [
  { key: 'invoice', label: '发票额度监控' },
  { key: 'payments', label: '缴税分析' },
  { key: 'burden', label: '税负监控' },
  { key: 'risk', label: '税务风险' },
] as const;

export interface TaxReport {
  key: string;
  section: (typeof taxSections)[number]['key'];
  label: string;
  source: string;
  presentation: string;
  fields: TaxField[];
}

// Structural findings only. These definitions do not execute tax calculations.
export const taxReports: TaxReport[] = [
  {
    key: 'invoice',
    section: 'invoice',
    label: '额度使用情况',
    source: '发票额度 Excel；固定模板与来源待提供',
    presentation: '按公司展示已用额度与剩余额度的横向堆叠条形图，配合总额度、已用、剩余及使用率。',
    fields: [
      amount('quota', '当月总额度', '公司、月份对应的核定发票额度'),
      amount('used', '已用额度', '额度使用明细；红冲、作废口径待确认'),
      amount('remaining', '剩余额度', '核定额度与已用额度；调整规则待确认'),
      ratio('utilization', '额度使用率', '已用额度 / 总额度；零额度单独标识'),
    ],
  },
  {
    key: 'payments',
    section: 'payments',
    label: '流入 / 流出',
    source: '税务月报 / 税务统计',
    presentation: '以零轴两侧的横向条形图对比税金流入与流出；保留原始金额，展示方向不改变收支口径。',
    fields: [
      amount('inflow', '税金流入', '退税、返还等来源分类待确认'),
      amount('outflow', '税金流出', '实缴税金；公司、缴款期及税款所属期分别记录'),
      amount('accrued', '计提税金', '计提口径单独记录，不与实缴重复加总'),
    ],
  },
  {
    key: 'regions',
    section: 'payments',
    label: '分地区',
    source: '税务月报 / 税务统计；公司地区映射待确认',
    presentation: '地区柱状对比与构成图联动，按期间切换。境内上海按区、其他按省；境外按国别与地区。',
    fields: [
      amount('shanghai', '上海各区税金', '纳税地区为上海的区级记录'),
      amount('domestic', '境内其他省份税金', '境内省级记录，不重复计入上海'),
      amount('overseas', '境外国别与地区税金', '境外国别、地区及对应币种；汇率来源待确认'),
    ],
  },
  {
    key: 'tax-types',
    section: 'payments',
    label: '分税种',
    source: '税务月报 / 税务统计；税种映射待确认',
    presentation: '按税种展示柱状对比与构成图，支持期间切换和查看对应公司明细。',
    fields: ['企业所得税', '个人所得税', '增值税', '财产与行为税', '数字服务税', '其他税金'].map(
      (label, index) => amount(`tax-${index}`, label, '公司、税种、缴款期、所属期；计提与实缴分别记录'),
    ),
  },
  {
    key: 'research',
    section: 'burden',
    label: '研发优惠监控',
    source: '所得税及广宣费监测中的人员与研发相关页；关联取数待确认',
    presentation: '按公司对比研发人员占比与研发费 / 收入占比。适用政策、阈值及有效期确认后再显示参考线。',
    fields: [
      ratio('staffRatio', '研发人员占比', '研发人员、人员总数及对应统计期间'),
      ratio('expenseRatio', '研发费 / 收入占比', '研发费、营业收入；负收入、零分母分别标识'),
      amount('researchExpense', '研发费用', '研发相关科目与税务取数口径待确认'),
    ],
  },
  {
    key: 'adjustments',
    section: 'burden',
    label: '重点纳税调整事项监控',
    source: '企业所得税监测汇总及纳税调整明细',
    presentation: '按公司对比利润额、纳税调整、调整后所得、使用亏损及应纳税额，并联动税额构成与期间。',
    fields: [
      amount('profit', '利润额', '对应公司的期间利润；税会口径待核对'),
      amount('adjustment', '纳税调整额', '税务确认的调整事项及明细'),
      amount('adjustedIncome', '纳税调整后所得额', '利润与调整规则待确认'),
      amount('lossUsed', '使用亏损抵减额', '申报及经确认的亏损抵减规则'),
      amount('taxPayable', '应纳税额', '适用税率、优惠及计算规则待确认'),
    ],
  },
  {
    key: 'advertising',
    section: 'burden',
    label: '广告宣传费',
    source: '02.广告宣传费',
    presentation: '重点纳税调整的来源明细：核对广宣费、扣除限额与跨年结转。',
    fields: [
      amount('revenue', '营业收入', '主营业务收入、其他业务收入'),
      amount('advertising', '广宣费合计', '销售费用宣传费、主营业务成本广告费'),
      amount('remaining', '当年度剩余可放广宣费金额', '扣除率及取数规则待税务确认'),
      ratio('currentRatio', '广宣费占收入比（本期）', '广宣费、营业收入及对应期间'),
      ratio('previousRatio', '广宣费占收入比（上期）', '上期广宣费、营业收入及对应期间'),
      amount('carryforward', '累计结转以后年度扣除额', '以前年度结转、本年支出及扣除额'),
      amount('adjustment', '纳税调整金额', '税务侧确认的扣除与结转计算规则'),
    ],
  },
  {
    key: 'entertainment',
    section: 'burden',
    label: '业务招待费',
    source: '03.业务招待费',
    presentation: '重点纳税调整的来源明细：核对招待费支出、扣除限额与纳税调增。',
    fields: [
      amount('expense', '业务招待费合计', '主营业务成本、销售、管理及研发费用对应科目'),
      amount('revenue', '营业收入合计', '主营业务收入、其他业务收入'),
      amount('limit', '扣除限额', '税务侧确认的适用比例和限额规则'),
      amount('adjustment', '纳税调增', '支出和经确认的扣除限额'),
    ],
  },
  {
    key: 'loss',
    section: 'burden',
    label: '累计可用亏损监控',
    source: '04.可弥补亏损',
    presentation:
      '按公司展示可用亏损、当年到期部分与本年利润。到期额作为余额的组成部分，避免与余额重复堆叠。',
    fields: [
      amount('lossByYear', '分年度可弥补亏损', '纳税申报表；亏损所属年度与报表期间分开记录'),
      amount('available', '可使用亏损合计', '纳税申报表及税务侧确认的适用期限'),
      amount('expiring', '当年到期亏损', '亏损所属年度、适用有效期与当年使用情况'),
      amount('profit', '本年利润', '对应公司的本年利润；不能直接等同应纳税所得额'),
    ],
  },
  {
    key: 'risk-overview',
    section: 'risk',
    label: '风险事项总览',
    source: '税务风险 / 税务检查事项台账；来源待确认',
    presentation: '按年度展示风险事项数量柱状图，配合事项总数、已完成数量与完成率；没有数据不代表没有风险。',
    fields: [
      count('riskCount', '风险事项数量'),
      count('completed', '已完成事项数量'),
      ratio('completion', '事项完成率', '已完成事项 / 事项总数；零事项不自动显示 100%'),
    ],
  },
  {
    key: 'risk-details',
    section: 'risk',
    label: '风险事项细览',
    source: '税务风险事项说明、责任人与处理记录；来源待确认',
    presentation: '横向条形图展示风险分类数量；具体事项说明、责任人、里程碑与处理状态通过明细和时间线查看。',
    fields: [
      count('categoryCount', '分类型事项数量'),
      {
        key: 'description',
        label: '事项说明',
        format: '文本',
        source: '原始事项说明与来源凭据',
        summary: '逐项展示，不合并为计算结论',
      },
      {
        key: 'owner',
        label: '责任人及处理状态',
        format: '文本',
        source: '人工登记、复核与处理记录',
        summary: '按事项保留状态历史',
      },
      {
        key: 'milestone',
        label: '里程碑与截止时间',
        format: '日期',
        source: '事项实际发生日和经确认的截止日',
        summary: '按实际日期跟踪，不自动推断',
      },
    ],
  },
];
