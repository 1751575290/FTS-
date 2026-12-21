import { useState } from 'react';
import { Alert, Button, Form, Input, Space } from 'antd';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import type { ImportBatch } from '../../api/types';
import { ErrorState } from '../../components/States';
import { formatTime } from '../../components/format';
import { useUser } from '../auth/session';

export function ImportReview({ batch }: { batch: ImportBatch }) {
  const user = useUser();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const returned = useMutation({
    mutationFn: () =>
      api<ImportBatch>(`/imports/${batch.id}/return`, {
        method: 'POST',
        body: JSON.stringify({ reason: reason.trim() }),
      }),
    onSuccess: async (result) => {
      client.setQueryData(['import', batch.id], result);
      setOpen(false);
      setReason('');
      await client.invalidateQueries({ queryKey: ['imports'] });
    },
  });
  if (batch.status === 'RETURNED')
    return (
      <Alert
        className="state-alert"
        type="warning"
        showIcon
        title="已打回，请修改后上传修订版本"
        description={
          <>
            <p>{batch.returnReason}</p>
            <span className="small muted">打回时间：{formatTime(batch.returnedAt)}</span>
          </>
        }
      />
    );
  if (!batch.canReturn || !user.roles.some((role) => ['ADMIN', 'REVIEWER'].includes(role))) return null;
  return (
    <section className="import-review" aria-label="导入审核">
      {!open ? (
        <Button onClick={() => setOpen(true)}>打回修改</Button>
      ) : (
        <Form
          layout="vertical"
          onFinish={() => {
            if (reason.trim()) returned.mutate();
          }}
        >
          <Form.Item label="打回原因" required>
            <Input.TextArea
              aria-label="打回原因"
              value={reason}
              maxLength={1000}
              showCount
              rows={3}
              disabled={returned.isPending}
              onChange={(event) => setReason(event.target.value)}
              placeholder="说明需要补充或修正的内容"
            />
          </Form.Item>
          {returned.error && <ErrorState error={returned.error} />}
          <Space>
            <Button type="primary" htmlType="submit" disabled={!reason.trim()} loading={returned.isPending}>
              确认打回
            </Button>
            <Button
              disabled={returned.isPending}
              onClick={() => {
                setOpen(false);
                returned.reset();
              }}
            >
              取消
            </Button>
          </Space>
          <p className="small muted">
            打回后本批次不能生效；原文件与校验问题保留，修改后通过“上传修订版本”重新校验。
          </p>
        </Form>
      )}
    </section>
  );
}
