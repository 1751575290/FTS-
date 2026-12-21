import { Button, Form, Input, Modal } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import { ErrorState } from '../../components/States';
import type { Release, ReleaseChecklist } from './releaseTypes';

export function ReleaseAction({
  checklist,
  reopen,
  onClose,
}: {
  checklist: ReleaseChecklist;
  reopen?: Release;
  onClose: () => void;
}) {
  const [form] = Form.useForm<{ note: string }>();
  const client = useQueryClient();
  const action = useMutation({
    mutationFn: ({ note }: { note: string }) =>
      reopen
        ? api(`/releases/${encodeURIComponent(reopen.id)}/reopen`, {
            method: 'POST',
            body: JSON.stringify({ reason: note }),
          })
        : api('/releases', {
            method: 'POST',
            body: JSON.stringify({
              companyId: checklist.companyId,
              period: checklist.period,
              note,
              expectedVersions: checklist.expectedVersions,
            }),
          }),
    onSuccess: async () => {
      await Promise.all(
        ['releases', 'release-checklist', 'release', 'analytics', 'rows'].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
      onClose();
    },
  });
  return (
    <Modal
      title={reopen ? '重开已发布月份' : '发布并锁定本月'}
      open
      onCancel={onClose}
      footer={
        <>
          <Button onClick={onClose}>取消</Button>
          <Button type="primary" onClick={() => form.submit()} loading={action.isPending}>
            {reopen ? '确认重开' : '确认发布'}
          </Button>
        </>
      }
    >
      <p>
        {checklist.companyId} · {checklist.period}
      </p>
      <p className="small muted">
        {reopen
          ? '重开针对该公司整月，允许提交修订导入；原有发布快照与其数据、规则版本继续保留。'
          : '发布会固定本次已核对的数据与规则版本，并锁定该公司整月。请核对清单中的所有月结数据；若检查结果已变化，服务器将拒绝发布。'}
      </p>
      <Form form={form} layout="vertical" onFinish={(values) => action.mutate(values)}>
        <Form.Item
          name="note"
          label={reopen ? '重开原因' : '发布说明'}
          rules={[
            { required: true, whitespace: true, message: reopen ? '请填写重开原因' : '请填写发布说明' },
          ]}
        >
          <Input.TextArea rows={4} maxLength={2000} />
        </Form.Item>
      </Form>
      {action.error && <ErrorState error={action.error} />}
    </Modal>
  );
}
