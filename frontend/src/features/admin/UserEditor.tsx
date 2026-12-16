import { Alert, Button, Form, Input, Modal, Select, Switch } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import { ErrorState } from '../../components/States';
import { useUser } from '../auth/session';
import { moduleNames, roleNames, type AccountSummary } from './adminTypes';
interface Values {
  username: string;
  displayName: string;
  enabled: boolean;
  roles: string[];
  companyIds: string[];
  modules: string[];
  password?: string;
}
export function UserEditor({
  account,
  onClose,
  onSaved,
}: {
  account?: AccountSummary;
  onClose: () => void;
  onSaved: () => void;
}) {
  const user = useUser();
  const client = useQueryClient();
  const [form] = Form.useForm<Values>();
  const save = useMutation({
    mutationFn: (values: Values) => {
      const { password, username, ...rest } = values;
      return api<AccountSummary>(`/admin/users${account ? `/${encodeURIComponent(account.id)}` : ''}`, {
        method: account ? 'PUT' : 'POST',
        body: JSON.stringify({ ...rest, ...(!account && { username }), ...(password && { password }) }),
      });
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ['admin-users'] });
      onSaved();
      onClose();
    },
  });
  return (
    <Modal
      open
      width={710}
      title={account ? `编辑用户 · ${account.username}` : '新增用户'}
      onCancel={onClose}
      footer={
        <>
          <Button onClick={onClose}>取消</Button>
          <Button type="primary" onClick={() => form.submit()} loading={save.isPending}>
            保存用户与授权
          </Button>
        </>
      }
    >
      <Alert
        type="info"
        showIcon
        title="只可授予本人可管理的公司和模块。修改权限或密码后，该用户现有会话将失效。"
        style={{ marginBottom: 18 }}
      />
      <Form
        form={form}
        layout="vertical"
        onFinish={(values) => save.mutate(values)}
        initialValues={account || { enabled: true, roles: ['VIEWER'], companyIds: [], modules: [] }}
      >
        <div className="detail-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <Form.Item
            name="username"
            label="登录账号"
            rules={[
              { required: true },
              { pattern: /^[A-Za-z0-9][A-Za-z0-9._@-]{2,79}$/, message: '使用 3～80 位字母、数字或 . _ @ -' },
            ]}
          >
            <Input disabled={!!account} autoComplete="off" />
          </Form.Item>
          <Form.Item name="displayName" label="显示名称" rules={[{ required: true, whitespace: true }]}>
            <Input maxLength={100} />
          </Form.Item>
        </div>
        <Form.Item name="roles" label="角色" rules={[{ required: true, type: 'array', min: 1 }]}>
          <Select
            mode="multiple"
            options={Object.entries(roleNames).map(([value, label]) => ({ value, label }))}
          />
        </Form.Item>
        <Form.Item name="companyIds" label="公司授权">
          <Select
            mode="multiple"
            options={user.companyIds.map((value) => ({ value, label: value }))}
            placeholder="未授权公司时无法读取业务数据"
          />
        </Form.Item>
        <Form.Item name="modules" label="模块授权">
          <Select
            mode="multiple"
            options={user.modules.map((value) => ({ value, label: moduleNames[value] || value }))}
          />
        </Form.Item>
        <Form.Item name="enabled" label="账号启用" valuePropName="checked">
          <Switch checkedChildren="启用" unCheckedChildren="停用" />
        </Form.Item>
        <Form.Item
          name="password"
          label={account ? '重置密码（留空则保留）' : '初始密码'}
          rules={[
            { required: !account, message: '请设置初始密码' },
            {
              validator: async (_, value?: string) => {
                if (value && (value.length < 12 || new TextEncoder().encode(value).length > 72))
                  throw new Error('密码至少 12 个字符，UTF-8 编码不超过 72 字节');
              },
            },
          ]}
        >
          <Input.Password autoComplete="new-password" />
        </Form.Item>
      </Form>
      {save.error && <ErrorState error={save.error} />}
    </Modal>
  );
}
