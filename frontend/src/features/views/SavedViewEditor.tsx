import { Form, Input, Modal } from 'antd';
import { ErrorState } from '../../components/States';

export function SavedViewEditor({
  mode,
  initialName,
  saving,
  error,
  onClose,
  onSave,
}: {
  mode: 'new' | 'update';
  initialName: string;
  saving: boolean;
  error: Error | null;
  onClose: () => void;
  onSave: (values: { name: string }) => void;
}) {
  const [form] = Form.useForm<{ name: string }>();
  return (
    <Modal
      open
      title={mode === 'new' ? '另存为个人视图' : '更新个人视图'}
      onCancel={onClose}
      onOk={() => form.submit()}
      okText="保存个人视图"
      okButtonProps={{ loading: saving }}
    >
      <p className="small muted">
        保存当前已应用的筛选、显示列和分析选项；视图仅本人可见，使用时重新校验权限。
      </p>
      <Form form={form} initialValues={{ name: initialName }} layout="vertical" onFinish={onSave}>
        <Form.Item
          name="name"
          label="视图名称"
          rules={[{ required: true, whitespace: true, message: '请填写视图名称' }, { max: 120 }]}
        >
          <Input autoFocus />
        </Form.Item>
      </Form>
      {error && <ErrorState error={error} />}
    </Modal>
  );
}
