import { Alert, Button, Modal, Select, Space, Tabs, Tag } from 'antd';
import { SubjectPreview } from './SubjectPreview';
import { FileSearchOutlined } from '@ant-design/icons';
import { useState } from 'react';
import { PageHeader } from '../../components/States';
import { useUser } from '../auth/session';
import { DateField } from '../../components/DateField';
import { ModuleImportActions } from '../imports/ModuleImportActions';
const definitions: Record<string, { title: string; description: string; inputs: string[] }> = {
  consolidation: {
    title: '集团合并核心经营数据',
    description: '合并范围、关联交易与抵销依据尚未确认，当前不计算合并结果。',
    inputs: ['合并范围与股权关系', '主体报表与关联交易明细', '抵销规则与调整凭据'],
  },
  entities: {
    title: '单体公司核心经营数据',
    description: '主体财务报表模板待提供，当前不生成主体经营指标。',
    inputs: ['主体资产负债表与利润表', '报表科目映射与期间口径', '公司范围与核准汇率政策'],
  },
  impairment: {
    title: '资产减值',
    description: '资产底表、估值依据与测算政策待确认，当前不生成减值金额。',
    inputs: ['资产与计价单元明细', '估值依据与可回收金额口径', '审批后的测算规则'],
  },
  tax: {
    title: '税务管理',
    description: '税务申报模板与税会差异规则待确认，当前不形成申报结果。',
    inputs: ['纳税主体与税种登记', '申报表及纳税调整明细', '税会差异与适用政策'],
  },
  risk: {
    title: 'AI 风险分析与闭环管理',
    description: '当前演示风险处理流程。风险规则和阈值待确认，不输出风险结论。',
    inputs: ['经确认的风险指标与阈值', '数据使用与模型服务配置', '人工复核与处理流程'],
  },
};
export function PrototypePage({ module }: { module: string }) {
  const user = useUser();
  const [company, setCompany] = useState<string>();
  const [period, setPeriod] = useState('');
  const [stage, setStage] = useState(0);
  const [requirements, setRequirements] = useState(false);
  const stages =
    module === 'risk'
      ? ['风险识别', '人工复核', '处理跟踪', '闭环归档']
      : ['范围与模板', '口径与依据', '测算与复核', '审核与归档'];
  const definition = definitions[module];
  if (['consolidation', 'entities', 'impairment'].includes(module))
    return (
      <>
        <PageHeader
          eyebrow="SUBJECT WORKSPACE"
          title={definition.title}
          extra={<Tag color="warning">演示数据 · 不参与正式报表</Tag>}
        />
        <SubjectPreview key={module} module={module} />
        <details className="surface surface-body" style={{ marginTop: 14 }}>
          <summary style={{ cursor: 'pointer' }}>业务流程与接入要求</summary>
          <p>{definition.description}</p>
          <Space wrap>
            {stages.map((label, i) => (
              <Button
                key={label}
                aria-label={'预览' + label}
                onClick={() => setStage(i)}
                type={stage === i ? 'primary' : 'default'}
              >
                {label}
              </Button>
            ))}
          </Space>
          <h3>{stages[stage]}流程预览</h3>
          <p>
            {
              [
                '按公司和期间核对报表清单，标记缺报与重复。',
                '确认科目映射、计量单位和规则版本。',
                '逐项核对金额与来源，记录差异原因。',
                '保留审批结论和版本记录，演示数据不发布。',
              ][stage]
            }
          </p>
          <Button onClick={() => setRequirements(true)}>查看本步骤输入要求</Button>
          <Modal
            title="输入模板与规则要求"
            open={requirements}
            onCancel={() => setRequirements(false)}
            footer={null}
          >
            {definition.inputs.map((t) => (
              <p key={t}>{t}</p>
            ))}
          </Modal>
        </details>
      </>
    );
  return (
    <>
      <PageHeader
        eyebrow="SUBJECT WORKSPACE"
        title={definition.title}
        description={definition.description}
        extra={
          <Space>
            <ModuleImportActions module={module} />
            <Tag color="warning">Demo · 后续阶段</Tag>
          </Space>
        }
      />
      <Alert
        type="warning"
        showIcon
        title="当前状态：待业务模板与规则确认"
        description="正式报表尚未接入，演示内容不会参与计算或发布。"
      />
      {
        <>
          <section className="surface" style={{ marginTop: 20 }}>
            <div className="filter-grid">
              <label className="filter-field">
                公司范围
                <Select
                  aria-label="原型公司范围"
                  allowClear
                  value={company}
                  placeholder="选择公司"
                  onChange={setCompany}
                  options={user.companyIds.map((value) => ({ value, label: value }))}
                />
              </label>
              <label className="filter-field">
                报告期间
                <DateField aria-label="报告期间" value={period} onChange={setPeriod} />
              </label>
              <Button disabled>待数据接入</Button>
            </div>
          </section>
          {['consolidation', 'entities', 'impairment'].includes(module) && (
            <SubjectPreview key={module} module={module} />
          )}
          <section className="surface" style={{ marginTop: 18 }}>
            <div className="surface-heading">
              <h2>业务流程预览</h2>
              <Tag>仅展示步骤</Tag>
            </div>
            <div className="prototype-stages">
              {stages.map((label, index) => (
                <Button
                  key={label}
                  type={stage === index ? 'primary' : 'default'}
                  onClick={() => setStage(index)}
                  aria-label={`预览${label}`}
                >
                  {index + 1}. {label}
                </Button>
              ))}
            </div>
            <div className="surface-body">
              <h3>{stages[stage]}流程预览</h3>
              <p className="muted">
                {module === 'risk'
                  ? [
                      '按经确认的指标和阈值生成待复核事项，当前没有实际风险记录。',
                      '人工核对数据来源与业务原因，保留复核意见。',
                      '明确责任人、处理措施和截止时间，持续跟踪事项。',
                      '复核整改效果并归档，保留处理历史与证据。',
                    ][stage]
                  : stage === 0
                    ? '先确认公司、期间、输入模板和来源证据，再确定导入边界。'
                    : stage === 1
                      ? '逐项确认业务映射、规则版本与支持依据，待确认项保持缺失状态。'
                      : stage === 2
                        ? '未来将展示经确认口径下的测算明细、差异与人工复核流程。当前尚无可运行的财务计算。'
                        : '未来将保留审批结论与不可变版本记录。原型不执行发布或生成正式报表。'}
              </p>
              <p className="small">
                预览范围：{company || '公司未选择'} · {period || '期间未选择'}
              </p>
              <Button onClick={() => setRequirements(true)}>查看本步骤输入要求</Button>
            </div>
          </section>
          <Modal
            open={requirements}
            onCancel={() => setRequirements(false)}
            title="输入模板与规则要求"
            footer={<Button onClick={() => setRequirements(false)}>关闭要求</Button>}
          >
            <p>{stages[stage]}需要确认以下输入；当前均未接入正式计算。</p>
            {definition.inputs.map((input) => (
              <div className="manifest-row" key={input}>
                <span>{input}</span>
                <Tag>待确认</Tag>
              </div>
            ))}
          </Modal>
          {module === 'risk' && (
            <Tabs
              style={{ marginTop: 18 }}
              items={[
                {
                  key: 'overview',
                  label: '仪表盘',
                  children: (
                    <section className="surface prototype-content">
                      <FileSearchOutlined />
                      <h2>尚未形成可用的分析数据</h2>
                      <p>{definition.description}</p>
                    </section>
                  ),
                },
                {
                  key: 'data',
                  label: '数据明细',
                  children: (
                    <section className="surface prototype-content">
                      <FileSearchOutlined />
                      <h2>明细模板待提供</h2>
                      <p>确认字段、分区与来源后，通过固定版本模板接入。</p>
                    </section>
                  ),
                },
              ]}
            />
          )}
        </>
      }
      <section className="surface" style={{ marginTop: 18 }}>
        <div className="surface-heading">
          <h2>待确认输入</h2>
          <span className="section-note">不自动推断业务规则</span>
        </div>
        <div className="surface-body">
          {definition.inputs.map((input, index) => (
            <div className="manifest-row" key={input}>
              <span className="inline-code">0{index + 1}</span>
              <span>{input}</span>
              <Tag style={{ marginLeft: 'auto' }}>待确认</Tag>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
