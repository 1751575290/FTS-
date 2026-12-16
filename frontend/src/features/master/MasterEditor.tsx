import { Button, Form, Input, Modal, Select } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { MasterRecord } from '../../api/types';
import { ErrorState } from '../../components/States';
import { useUser } from '../auth/session';

interface Attribute {
  key: string;
  value: string;
  kind: string;
}
interface EditValues {
  id: string;
  companyId: string;
  name: string;
  reason: string;
  attributes: Attribute[];
}
const labels: Record<string, string> = {
  parentId: '上级编码',
  alias: '核准别名',
  externalCode: '外部编码',
  sourceCode: '来源编码',
  field: '映射字段',
  sourceValue: '来源值',
  targetId: '目标编码',
  targetType: '目标主数据类型',
  targetCode: '目标编码',
  status: '状态',
  currency: '币种',
  unit: '金额单位',
};
export function MasterEditor({
  type,
  record,
  companyId,
  onClose,
}: {
  type: string;
  record?: MasterRecord;
  companyId: string;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const user = useUser();
  const [form] = Form.useForm<EditValues>();
  const entries =
    record?.data ||
    (type === 'accounts'
      ? { parentId: '' }
      : type === 'rules'
        ? { status: 'PENDING' }
        : type === 'mappings'
          ? { field: '', sourceValue: '', targetId: '', targetType: 'counterparties', status: 'PENDING' }
          : {});
  const save = useMutation({
    mutationFn: (values: EditValues) => {
      const data: Record<string, unknown> = {};
      for (const attribute of values.attributes || []) {
        if (!attribute.key.trim()) continue;
        if (Object.hasOwn(data, attribute.key)) throw new Error(`重复属性：${attribute.key}`);
        data[attribute.key] =
          attribute.kind === 'preserved'
            ? record?.data[attribute.key]
            : attribute.kind === 'boolean'
              ? attribute.value === 'true'
              : attribute.kind === 'number'
                ? record?.data[attribute.key]
                : attribute.kind === 'null'
                  ? null
                  : attribute.value;
      }
      const scope = type === 'companies' ? record?.companyId || values.id : values.companyId;
      return api<MasterRecord>(`/master/${type}${record ? `/${encodeURIComponent(record.id)}` : ''}`, {
        method: record ? 'PUT' : 'POST',
        body: JSON.stringify({
          ...(!record && { id: values.id }),
          companyId: scope,
          name: values.name,
          data,
          reason: values.reason,
          ...(record && { expectedVersion: record.version }),
        }),
      });
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['master'] });
      if (type === 'companies') await client.invalidateQueries({ queryKey: ['session'] });
      onClose();
    },
  });
  return (
    <Modal
      title={record ? `修订版本 · ${record.id}` : '新增主数据'}
      open
      onCancel={onClose}
      footer={
        <>
          <Button onClick={onClose}>取消</Button>
          <Button type="primary" onClick={() => form.submit()} loading={save.isPending}>
            保存新版本
          </Button>
        </>
      }
      width={650}
    >
      <p className="small muted">保存将形成新的有效版本，历史记录保持可追溯。</p>
      <Form
        form={form}
        layout="vertical"
        onFinish={(values) => save.mutate(values)}
        requiredMark={false}
        initialValues={{
          id: record?.id || '',
          companyId: record?.companyId || companyId || user.companyIds[0],
          name: record?.name || '',
          reason: '',
          attributes: Object.entries(entries).map(([key, value]) => ({
            key,
            value:
              typeof value === 'object' && value !== null
                ? JSON.stringify(value)
                : value === null
                  ? ''
                  : String(value),
            kind: value === null ? 'null' : typeof value === 'object' ? 'preserved' : typeof value,
          })),
        }}
      >
        <div className="detail-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <Form.Item name="id" label="唯一编码" rules={[{ required: true, message: '请输入稳定编码' }]}>
            <Input disabled={!!record} placeholder="保留前导零，不按名称推断" />
          </Form.Item>
          <Form.Item name="name" label="名称" rules={[{ required: true, message: '请输入名称' }]}>
            <Input />
          </Form.Item>
        </div>
        {type !== 'companies' && (
          <Form.Item name="companyId" label="所属公司" rules={[{ required: true, message: '请选择公司' }]}>
            <Select disabled={!!record} options={user.companyIds.map((value) => ({ value, label: value }))} />
          </Form.Item>
        )}
        <div className="surface-heading" style={{ paddingLeft: 0, paddingRight: 0 }}>
          <h3>业务属性</h3>
          <span className="small muted">既有属性全部保留</span>
        </div>
        <Form.List name="attributes">
          {(fields, { add, remove }) => (
            <div style={{ margin: '15px 0' }}>
              {fields.map((field) => {
                const attribute = form.getFieldValue(['attributes', field.name]) as Attribute;
                return (
                  <div
                    key={field.key}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '140px 1fr 40px',
                      gap: 8,
                      alignItems: 'start',
                    }}
                  >
                    <Form.Item
                      name={[field.name, 'key']}
                      rules={[{ required: true, message: '输入属性编码' }]}
                    >
                      <Input
                        aria-label={`属性编码 ${field.name + 1}`}
                        disabled={!!record && Object.hasOwn(record.data, attribute?.key || '')}
                        placeholder="属性编码"
                      />
                    </Form.Item>
                    <Form.Item name={[field.name, 'value']} label={labels[attribute?.key] || undefined}>
                      {attribute?.kind === 'boolean' ? (
                        <Select
                          options={[
                            { value: 'true', label: '是' },
                            { value: 'false', label: '否' },
                          ]}
                        />
                      ) : attribute?.key === 'status' ? (
                        <Select
                          options={['PENDING', 'ACTIVE', 'DISABLED'].map((value) => ({
                            value,
                            label: (
                              { PENDING: '待确认', ACTIVE: '已确认', DISABLED: '已停用' } as Record<
                                string,
                                string
                              >
                            )[value],
                          }))}
                        />
                      ) : (
                        <Input
                          aria-label={labels[attribute?.key] || `属性值 ${field.name + 1}`}
                          disabled={
                            attribute?.kind === 'preserved' ||
                            attribute?.kind === 'null' ||
                            attribute?.kind === 'number'
                          }
                          placeholder={attribute?.kind === 'preserved' ? '结构化属性原样保留' : '输入属性值'}
                        />
                      )}
                    </Form.Item>
                    <Button
                      type="text"
                      danger
                      aria-label={`移除属性 ${field.name + 1}`}
                      onClick={() => remove(field.name)}
                      disabled={!!record && Object.hasOwn(record.data, attribute?.key || '')}
                    >
                      ×
                    </Button>
                  </div>
                );
              })}
              <Button type="dashed" onClick={() => add({ key: '', value: '', kind: 'string' })} block>
                添加业务属性
              </Button>
            </div>
          )}
        </Form.List>
        <Form.Item
          name="reason"
          label="变更原因"
          rules={[{ required: true, whitespace: true, message: '请填写可审计的变更原因' }]}
        >
          <Input.TextArea rows={3} placeholder="说明依据与调整内容" />
        </Form.Item>
        {save.error && <ErrorState error={save.error} />}
      </Form>
    </Modal>
  );
}
