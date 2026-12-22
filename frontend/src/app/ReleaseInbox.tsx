import { BellOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, Badge, Button, Drawer, Empty, Pagination, Spin, Tag, Tooltip } from 'antd';
import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { formatTime } from '../components/format';

type Inbox = {
  unread: number;
  total: number;
  items: { id: number; version: string; body: string; publishedAt: string; read: boolean }[];
};

export function ReleaseInbox({ userId }: { userId: string }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(1);
  const client = useQueryClient();
  const key = ['announcements', userId];
  const inbox = useQuery({
    queryKey: [...key, page],
    queryFn: ({ signal }) => api<Inbox>(`/announcements?page=${page}`, { signal }),
    refetchOnWindowFocus: 'always',
    retry: false,
  });
  // Poll only on activity so an unattended tab cannot keep the session alive.
  const { refetch } = inbox;
  useEffect(() => {
    let next = Date.now() + 60000;
    const refresh = () => {
      if (Date.now() < next) return;
      next = Date.now() + 60000;
      void refetch({ cancelRefetch: false });
    };
    const events = ['pointerdown', 'keydown', 'wheel'];
    events.forEach((name) => window.addEventListener(name, refresh, { passive: true }));
    return () => events.forEach((name) => window.removeEventListener(name, refresh));
  }, [refetch]);
  const mark = useMutation({
    mutationFn: (id: number) => api<void>(`/announcements/${id}/read`, { method: 'POST' }),
    onSuccess: () => client.invalidateQueries({ queryKey: key }),
  });
  const count = inbox.data?.unread;
  return (
    <>
      <Tooltip title="站内信">
        <Button
          type="text"
          aria-label={count ? `站内信，${count} 条未读` : '站内信'}
          icon={
            <Badge count={count} size="small" color="#e85523" offset={[4, -2]}>
              <BellOutlined aria-hidden style={{ fontSize: 16 }} />
            </Badge>
          }
          onClick={() => {
            setOpen(true);
            void inbox.refetch();
          }}
        />
      </Tooltip>
      <Drawer
        title="站内信"
        width={440}
        open={open}
        onClose={() => {
          setOpen(false);
          setPage(1);
        }}
        extra={
          count != null &&
          !!inbox.data?.total &&
          (count ? <Tag color="orange">{count} 条未读</Tag> : <span className="muted">全部已读</span>)
        }
      >
        {inbox.isError && (
          <Alert
            type="warning"
            message="站内信暂时无法加载"
            action={
              <Button size="small" onClick={() => void inbox.refetch()}>
                重试
              </Button>
            }
          />
        )}
        {inbox.isPending && <Spin />}
        {inbox.data?.total === 0 && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无版本更新" />}
        {mark.isError && <Alert type="error" message="标记失败，请重试" />}
        {inbox.data?.items.map((item) => (
          <article
            key={item.id}
            style={{ padding: '16px 0', borderBottom: '1px solid #eee', overflowWrap: 'anywhere' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {!item.read && <Badge status="warning" />}
              <strong>测试服更新 · {item.version}</strong>
            </div>
            <p style={{ whiteSpace: 'pre-wrap', lineHeight: 1.8, margin: '10px 0' }}>{item.body}</p>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <time className="small muted" dateTime={item.publishedAt}>
                {formatTime(item.publishedAt)}
              </time>
              {item.read ? (
                <span className="small muted">已读</span>
              ) : (
                <Button
                  type="link"
                  size="small"
                  disabled={mark.isPending}
                  onClick={() => mark.mutate(item.id)}
                >
                  标为已读
                </Button>
              )}
            </div>
          </article>
        ))}
        <Pagination
          size="small"
          style={{ marginTop: 16 }}
          current={page}
          pageSize={10}
          total={inbox.data?.total}
          onChange={setPage}
          hideOnSinglePage
          showSizeChanger={false}
        />
      </Drawer>
    </>
  );
}
