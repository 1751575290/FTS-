import { useEffect, useState } from 'react';
import { Button, ConfigProvider, Tabs, Tooltip, type ThemeConfig } from 'antd';
import { CloseOutlined, ReloadOutlined } from '@ant-design/icons';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useWorkspacePageState } from './WorkspacePageState';

type Page = { path: string; label: string };
type OpenPage = Page & { href: string; state?: unknown };
const pageTabsTheme: ThemeConfig = {
  components: {
    Tabs: {
      cardHeightSM: 28,
      cardPaddingSM: '1px 10px',
      cardGutter: 4,
      titleFontSizeSM: 12,
      horizontalMargin: '0',
    },
  },
};
export function WorkspaceTabs({ pages, userId }: { pages: Page[]; userId: string }) {
  const location = useLocation();
  const navigate = useNavigate();
  const client = useQueryClient();
  const { recall } = useWorkspacePageState();
  const storageKey = `fts:open-pages:${userId}`;
  const [opened, setOpened] = useState<OpenPage[]>(() => {
    try {
      const stored: unknown = JSON.parse(sessionStorage.getItem(storageKey) || '[]');
      return Array.isArray(stored)
        ? stored
            .filter(
              (item): item is OpenPage =>
                item &&
                typeof item.href === 'string' &&
                item.href.split('?')[0] === item.path &&
                pages.some((page) => page.path === item.path),
            )
            .slice(-12)
        : [];
    } catch {
      return [];
    }
  });
  const current = pages.find((page) => page.path === location.pathname);
  const currentPath = current?.path;
  const currentLabel = current?.label;
  useEffect(() => {
    if (!currentPath || !currentLabel) return;
    setOpened((previous) => {
      const entry = {
        path: currentPath,
        label: currentLabel,
        href: `${location.pathname}${location.search}`,
        state: location.state,
      };
      const next = previous.some((page) => page.path === currentPath)
        ? previous.map((page) => (page.path === currentPath ? entry : page))
        : [...previous, entry].slice(-12);
      try {
        sessionStorage.setItem(
          storageKey,
          JSON.stringify(
            next.map((page) => (page.path === currentPath ? page : { ...page, ...recall(page.path) })),
          ),
        );
      } catch {
        /* Navigation remains available. */
      }
      return next;
    });
  }, [currentPath, currentLabel, location.pathname, location.search, location.state, storageKey, recall]);
  const visible = opened.filter((entry) => pages.some((page) => page.path === entry.path));
  const close = (path: string) => {
    if (visible.length < 2) return;
    const index = visible.findIndex((page) => page.path === path);
    const next = visible.filter((page) => page.path !== path);
    setOpened(next);
    try {
      sessionStorage.setItem(
        storageKey,
        JSON.stringify(next.map((page) => ({ ...page, ...recall(page.path) }))),
      );
    } catch {
      /* In-memory tabs remain usable. */
    }
    if (path === currentPath) {
      const neighbour = next[Math.max(0, index - 1)];
      const snapshot = recall(neighbour.path) || neighbour;
      navigate(snapshot.href, { state: snapshot.state });
    }
  };
  return (
    <nav className="workspace-page-tabs" aria-label="已打开页面">
      <ConfigProvider theme={pageTabsTheme}>
        <Tabs
          type="card"
          size="small"
          activeKey={currentPath}
          onChange={(path) => {
            const entry = visible.find((page) => page.path === path);
            if (entry) {
              const snapshot = recall(path) || entry;
              navigate(snapshot.href, { state: snapshot.state });
            }
          }}
          items={visible.map((page) => ({
            key: page.path,
            label: (
              <span className="workspace-page-label">
                <span className="workspace-page-title" title={page.label}>
                  {page.label}
                </span>
                {visible.length > 1 && (
                  <Button
                    type="text"
                    size="small"
                    aria-label={`关闭${page.label}`}
                    icon={<CloseOutlined aria-hidden />}
                    onKeyDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      close(page.path);
                    }}
                  />
                )}
              </span>
            ),
          }))}
          tabBarExtraContent={
            <Tooltip title="刷新当前页面数据">
              <Button
                type="text"
                size="small"
                aria-label="刷新当前页面数据"
                icon={<ReloadOutlined aria-hidden />}
                onClick={() => void client.invalidateQueries({ refetchType: 'active' })}
              />
            </Tooltip>
          }
        />
      </ConfigProvider>
    </nav>
  );
}
