import { Alert, Button, Form, Input, Modal, Select } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { Dataset, MasterRecord } from '../../api/types';
import { ErrorState } from '../../components/States';
import { useUser } from '../auth/session';

const presets: Record<
  string,
  { name: string; fields: string[]; initial: Record<string, unknown>; description: string }
> = {
  'revenue-classification': {
    name: '收入与成本分类',
    fields: ['revenueCategories', 'costCategories', 'revenueSign', 'costSign'],
    initial: { revenueCategories: [], costCategories: [], revenueSign: 1, costSign: 1 },
    description: '填写源数据中的精确分类。收入与成本分类必须互斥；未知分类不会自动归入其他项。',
  },
  'cost-source': {
    name: '成本来源口径',
    fields: ['dataset'],
    initial: { dataset: 'revenue_cost' },
    description: '当前可确认的成本来源为收入成本明细；费用数据不自动并入营业成本。',
  },
  'investment-pnl': {
    name: '投资损益口径',
    fields: ['accountCodes', 'sign'],
    initial: { accountCodes: [], sign: 1 },
    description: '使用精确科目编码。父级与子级范围不得重叠，不按名称模糊匹配。',
  },
  'monthly-requirements': {
    name: '月度发布完整性',
    fields: ['requiredDatasets', 'requiredRules'],
    initial: { requiredDatasets: [], requiredRules: [] },
    description: '逐项指定本公司每月必须具备的数据集与规则，不会按已有文件猜测发布范围。',
  },
};
interface Values {
  id: string;
  companyId: string;
  name: string;
  reason: string;
  status: string;
  extra: string;
  revenueCategories?: string[];
  costCategories?: string[];
  revenueSign?: number;
  costSign?: number;
  dataset?: string;
  accountCodes?: string[];
  sign?: number;
  requiredDatasets?: string[];
  requiredRules?: string[];
}
function parseExtra(text: string, reserved: string[]): Record<string, unknown> {
  const source = text || '{}';
  // Inspect unquoted numeric lexemes before JSON.parse can round or underflow them.
  // JSON string contents (including escapes) must never be treated as numeric tokens.
  const tokens = source.matchAll(/"(?:\\.|[^"\\])*"|(-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/gs);
  for (const token of tokens) {
    const number = token[1];
    if (number === undefined) continue;
    if (
      !/^-?(?:0|[1-9]\d*)$/.test(number) ||
      BigInt(number) > 9007199254740991n ||
      BigInt(number) < -9007199254740991n
    )
      throw new Error('小数与超大整数必须使用字符串，例如 "0.125"');
  }
  const value = JSON.parse(source) as unknown;
  if (!value || Array.isArray(value) || typeof value !== 'object')
    throw new Error('补充配置必须是 JSON 对象');
  const conflicting = Object.keys(value).find((key) => reserved.includes(key));
  if (conflicting) throw new Error(`请在上方业务字段编辑 ${conflicting}，避免重复配置`);
  return value as Record<string, unknown>;
}
export function RuleEditor({
  record,
  companyId,
  onClose,
}: {
  record?: MasterRecord;
  companyId: string;
  onClose: () => void;
}) {
  const user = useUser();
  const client = useQueryClient();
  const [form] = Form.useForm<Values>();
  const code = Form.useWatch('id', form) || record?.id || 'monthly-requirements';
  const preset = presets[code];
  const status = Form.useWatch('status', form);
  const revenue: string[] = Form.useWatch('revenueCategories', form) ?? [];
  const cost: string[] = Form.useWatch('costCategories', form) ?? [];
  const overlap =
    code === 'revenue-classification' && Array.isArray(revenue) && Array.isArray(cost)
      ? revenue.filter((category) => cost.includes(category))
      : [];
  const cannotActivate = status === 'ACTIVE' && overlap.length > 0;
  const reserved = ['status', ...(preset?.fields || [])];
  const starting = record?.data || { status: 'PENDING', ...presets['monthly-requirements'].initial };
  const catalog = useQuery({
    queryKey: ['datasets'],
    queryFn: ({ signal }) => api<Dataset[]>('/datasets', { signal }),
  });
  const save = useMutation({
    mutationFn: (values: Values) => {
      const selected = presets[values.id];
      const data: Record<string, unknown> = {
        ...parseExtra(values.extra, ['status', ...(selected?.fields || [])]),
        status: values.status,
      };
      for (const field of selected?.fields || []) data[field] = values[field as keyof Values];
      return api<MasterRecord>(`/master/rules${record ? `/${encodeURIComponent(record.id)}` : ''}`, {
        method: record ? 'PUT' : 'POST',
        body: JSON.stringify({
          ...(!record && { id: values.id }),
          companyId: values.companyId,
          name: values.name,
          reason: values.reason,
          data,
          ...(record && { expectedVersion: record.version }),
        }),
      });
    },
    onSuccess: async () => {
      await Promise.all(
        ['master', 'analytics', 'release-checklist'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
      onClose();
    },
  });
  const arrayField = (name: keyof Values, label: string, options?: { value: string; label: string }[]) => (
    <Form.Item
      name={name}
      label={label}
      rules={
        name === 'requiredRules' ? [] : [{ required: true, type: 'array', min: 1, message: `请填写${label}` }]
      }
    >
      <Select
        aria-label={label}
        mode="tags"
        tokenSeparators={[',', '，']}
        options={options}
        placeholder="输入精确值后按 Enter，可添加多项"
      />
    </Form.Item>
  );
  const signField = (name: keyof Values, label: string) => (
    <Form.Item name={name} label={label} rules={[{ required: true }]}>
      <Select
        options={[
          { value: 1, label: '保持源金额方向（× 1）' },
          { value: -1, label: '反转源金额方向（× -1）' },
        ]}
      />
    </Form.Item>
  );
  return (
    <Modal
      open
      width={780}
      title={record ? `修订财务规则 · ${record.id}` : '新增财务规则'}
      onCancel={onClose}
      footer={
        <>
          <Button onClick={onClose}>取消</Button>
          <Button
            type="primary"
            disabled={cannotActivate}
            onClick={() => form.submit()}
            loading={save.isPending}
          >
            保存规则新版本
          </Button>
        </>
      }
    >
      <p className="small muted">规则变更形成新版本；已发布月份继续使用发布时的固定规则。</p>
      {!record && (
        <label className="filter-field" style={{ marginBottom: 16 }}>
          规则模板
          <Select
            aria-label="规则模板"
            value={presets[code] ? code : undefined}
            options={Object.entries(presets).map(([value, item]) => ({ value, label: item.name }))}
            onChange={(value) =>
              form.setFieldsValue({
                id: value,
                name: presets[value].name,
                status: 'PENDING',
                ...presets[value].initial,
                extra: '{}',
              })
            }
          />
        </label>
      )}
      <Form
        form={form}
        layout="vertical"
        onFinish={(values) => {
          if (!cannotActivate) save.mutate(values);
        }}
        initialValues={{
          id: record?.id || 'monthly-requirements',
          name: record?.name || presets['monthly-requirements'].name,
          companyId: record?.companyId || companyId,
          reason: '',
          ...starting,
          extra: JSON.stringify(
            Object.fromEntries(Object.entries(starting).filter(([key]) => !reserved.includes(key))),
            null,
            2,
          ),
        }}
      >
        <div className="detail-grid">
          <Form.Item name="id" label="规则编码" rules={[{ required: true }]}>
            <Input disabled={!!record} />
          </Form.Item>
          <Form.Item name="name" label="规则名称" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="companyId" label="适用公司" rules={[{ required: true }]}>
            <Select disabled={!!record} options={user.companyIds.map((value) => ({ value, label: value }))} />
          </Form.Item>
        </div>
        <Form.Item name="status" label="规则状态" rules={[{ required: true }]}>
          <Select
            options={[
              { value: 'PENDING', label: '待确认' },
              { value: 'ACTIVE', label: '已确认启用' },
              { value: 'DISABLED', label: '已停用' },
            ]}
          />
        </Form.Item>
        {preset && <Alert type="info" showIcon title={preset.description} style={{ marginBottom: 16 }} />}
        {code === 'revenue-classification' && (
          <>
            {overlap.length > 0 && (
              <Alert
                showIcon
                type={cannotActivate ? 'error' : 'warning'}
                title={`收入与成本分类重复，请核对「${overlap.join('」、「')}」`}
                description={
                  cannotActivate
                    ? '请从一侧移除重复分类后再启用。'
                    : '待确认版本会暂停关联指标计算，请在启用前修正。'
                }
                style={{ marginBottom: 16 }}
              />
            )}
            <div className="detail-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
              {arrayField('revenueCategories', '收入分类')}
              {arrayField('costCategories', '成本分类')}
              {signField('revenueSign', '收入方向')}
              {signField('costSign', '成本方向')}
            </div>
          </>
        )}
        {code === 'cost-source' && (
          <Form.Item name="dataset" label="成本来源数据集" rules={[{ required: true }]}>
            <Select options={[{ value: 'revenue_cost', label: '收入与成本明细' }]} />
          </Form.Item>
        )}
        {code === 'investment-pnl' && (
          <>
            {arrayField('accountCodes', '损益科目编码')}
            {signField('sign', '损益方向')}
          </>
        )}
        {code === 'monthly-requirements' && (
          <>
            {arrayField(
              'requiredDatasets',
              '必需数据集',
              catalog.data?.map((dataset) => ({ value: dataset.id, label: dataset.name })),
            )}
            {arrayField(
              'requiredRules',
              '必需规则编码',
              Object.entries(presets)
                .filter(([value]) => value !== 'monthly-requirements')
                .map(([value, item]) => ({ value, label: item.name })),
            )}
          </>
        )}
        <Form.Item
          name="extra"
          label="补充规则配置"
          extra="保留并编辑嵌套对象或数组。金额与比率使用带引号的小数字符串；不会执行计算表达式。"
          rules={[
            {
              validator: async (_, value: string) => {
                try {
                  parseExtra(value, reserved);
                } catch (error) {
                  throw new Error(
                    error instanceof SyntaxError ? '请输入有效的 JSON 配置' : (error as Error).message,
                  );
                }
              },
            },
          ]}
        >
          <Input.TextArea aria-label="补充规则配置" rows={7} className="numeric" spellCheck={false} />
        </Form.Item>
        <Form.Item
          name="reason"
          label="变更原因"
          rules={[{ required: true, whitespace: true, message: '请填写规则变更原因' }]}
        >
          <Input.TextArea rows={2} />
        </Form.Item>
      </Form>
      {catalog.error && <ErrorState error={catalog.error} />}
      {save.error && <ErrorState error={save.error} />}
    </Modal>
  );
}
