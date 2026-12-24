import { ReleaseInbox } from './ReleaseInbox';
import { Avatar, Breadcrumb, Button, Dropdown, Menu, Tag, Tooltip } from 'antd';
import { lazy, Suspense, useEffect, useState } from 'react';
import {
  ApartmentOutlined,
  AuditOutlined,
  BankOutlined,
  BarChartOutlined,
  BookOutlined,
  DatabaseOutlined,
  DownOutlined,
  FileProtectOutlined,
  FileSearchOutlined,
  FileSyncOutlined,
  FundOutlined,
  LogoutOutlined,
  SafetyOutlined,
  SettingOutlined,
  TableOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, clearCsrf } from '../api/client';
import { ErrorState, LoadingState } from '../components/States';
import { hasModule, useUser } from '../features/auth/session';
import { firstSettingsPath, matchSettingsPage, settingsPages } from './settingsNavigation';
import { WorkspacePageState, useWorkspacePageState } from './WorkspacePageState';
import { taxReports, taxSections } from '../features/prototypes/taxReports';

const TransferDialog = lazy(() =>
  import('../features/transfers/TransferDialog').then((module) => ({ default: module.TransferDialog })),
);

const groups = [
  {
    label: '财务工作区',
    items: [
      { path: '/revenue', module: 'revenue', label: '收入、成本、毛利', icon: <BarChartOutlined /> },
      { path: '/expense', module: 'expense', label: '费用管理', icon: <TableOutlined /> },
      { path: '/investment', module: 'investment', label: '投资管理', icon: <FundOutlined /> },
      { path: '/tax', module: 'tax', label: '税务管理', icon: <FileProtectOutlined /> },
    ],
  },
  {
    label: '专题工作区',
    items: [
      {
        path: '/consolidation',
        module: 'consolidation',
        label: '合并经营',
        icon: <ApartmentOutlined />,
        prototype: true,
      },
      { path: '/entities', module: 'entities', label: '主体经营', icon: <BankOutlined />, prototype: true },
      {
        path: '/impairment',
        module: 'impairment',
        label: '减值测算',
        icon: <AuditOutlined />,
        prototype: true,
      },
      { path: '/risk', module: 'risk', label: 'AI 风险预警', icon: <SafetyOutlined />, prototype: true },
    ],
  },
];
const navigationItems = groups.flatMap((group) =>
  group.items.map((item) => ({ ...item, key: `${group.label}:${item.path}` })),
);
const roleNames: Record<string, string> = {
  ADMIN: '系统管理员',
  MAINTAINER: '数据维护员',
  REVIEWER: '审核发布员',
  VIEWER: '只读查看员',
};
const settingsIcons: Record<string, React.ReactNode> = {
  '/data-management': <DatabaseOutlined />,
  '/templates': <BookOutlined />,
  '/master': <DatabaseOutlined />,
  '/admin': <TeamOutlined />,
  '/audit': <FileSearchOutlined />,
};
export function AppShell() {
  const user = useUser();
  return (
    <WorkspacePageState key={user.id} userId={user.id}>
      <WorkspaceShell />
    </WorkspacePageState>
  );
}
function WorkspaceShell() {
  const { recall } = useWorkspacePageState();
  const user = useUser();
  const client = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const [transferOpen, setTransferOpen] = useState(false);
  const settingsPage = matchSettingsPage(location.pathname);
  const inSettings = !!settingsPage || location.pathname === '/settings';
  const settingsAllowed = !!firstSettingsPath(user);
  const [openKeys, setOpenKeys] = useState<string[]>(inSettings ? ['/settings'] : []);
  useEffect(() => {
    if (inSettings) setOpenKeys((keys) => (keys.includes('/settings') ? keys : [...keys, '/settings']));
  }, [inSettings, location.pathname]);
  const selectedItems = navigationItems.filter((item) => location.pathname.startsWith(item.path));
  const selected = selectedItems[0];
  const pages = [
    ...navigationItems
      .filter((item) => hasModule(user, item.module))
      .map(({ path, label }) => ({ path, label })),
    ...settingsPages.filter((page) => page.allowed(user)).map(({ path, label }) => ({ path, label })),
  ];
  const params = new URLSearchParams(location.search);
  const view = params.get('tab');
  const financial = ['revenue', 'expense', 'investment'].includes(selected?.module || '');
  const tax = selected?.module === 'tax';
  const taxCheck = tax && params.has('query');
  const taxPage = location.pathname + location.search;
  const home = pages[0]?.path || location.pathname;
  const taxSection =
    taxSections.find((item) => item.key === params.get('section')) ||
    taxSections.find(
      (item) => item.key === taxReports.find((report) => report.key === params.get('report'))?.section,
    ) ||
    taxSections[1];
  const logout = useMutation({
    mutationFn: () => api<void>('/auth/logout', { method: 'POST' }),
    onSuccess: () => {
      clearCsrf();
      client.clear();
      navigate('/login', { replace: true });
    },
  });
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">FTS</span>
          <div>
            <strong>游族财税</strong>
            <small>FINANCIAL WORKSPACE</small>
          </div>
        </div>
        <nav className="nav-scroll" aria-label="主导航">
          <Menu
            mode="inline"
            theme="dark"
            selectedKeys={settingsPage ? [settingsPage.path] : selectedItems.map((item) => item.key)}
            openKeys={openKeys}
            onOpenChange={setOpenKeys}
            inlineIndent={14}
            onClick={({ key, domEvent }) => {
              // Links own pointer/new-tab navigation; Menu owns keyboard activation.
              if (!(domEvent.target instanceof Element && domEvent.target.closest('a'))) {
                const path = navigationItems.find((item) => item.key === key)?.path || key;
                const snapshot = recall(path);
                navigate(snapshot?.href || path, { state: snapshot?.state });
              }
            }}
            items={[
              ...groups.map((group) => ({
                key: group.label,
                type: 'group' as const,
                label: group.label,
                children: group.items.map((item) => {
                  const authorized = hasModule(user, item.module);
                  return {
                    key: `${group.label}:${item.path}`,
                    icon: item.icon,
                    disabled: !authorized,
                    label: authorized ? (
                      <NavLink
                        to={recall(item.path)?.href || item.path}
                        state={recall(item.path)?.state}
                        className="nav-item-label"
                      >
                        <span>{item.label}</span>
                        {'prototype' in item && item.prototype && <Tag className="nav-prototype">Demo</Tag>}
                      </NavLink>
                    ) : (
                      <Tooltip title="当前账号未取得此模块权限" placement="right">
                        <span aria-disabled="true">{item.label}</span>
                      </Tooltip>
                    ),
                  };
                }),
              })),
              {
                key: '/settings',
                icon: <SettingOutlined />,
                disabled: !settingsAllowed,
                label: '系统设置',
                children: settingsPages.map((page) => ({
                  key: page.path,
                  icon: settingsIcons[page.path],
                  disabled: !page.allowed(user),
                  label: page.allowed(user) ? (
                    <NavLink
                      to={recall(page.path)?.href || page.path}
                      state={recall(page.path)?.state}
                      className="nav-item-label"
                    >
                      {page.label}
                    </NavLink>
                  ) : (
                    <Tooltip title="当前账号未取得此功能权限" placement="right">
                      <span aria-disabled="true">{page.label}</span>
                    </Tooltip>
                  ),
                })),
              },
            ]}
          />
        </nav>
        <div className="sidebar-bottom">
          <span>内部财务工作台</span>
          <span>FTS / 01</span>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar" aria-label="工作台顶部">
          <nav aria-label="当前位置">
            <Breadcrumb
              className="topbar-location"
              items={[
                {
                  title: (
                    <Link
                      to={home === '/tax' ? (tax ? taxPage : recall(home)?.href || home) : home}
                      state={home === '/tax' ? recall(home)?.state : undefined}
                    >
                      工作台
                    </Link>
                  ),
                },
                ...(inSettings
                  ? [{ title: '系统设置' }, ...(settingsPage ? [{ title: settingsPage.label }] : [])]
                  : [
                      {
                        title: selected ? (
                          <Link to={tax ? taxPage : selected.path} state={tax ? location.state : undefined}>
                            {selected.label}
                          </Link>
                        ) : location.pathname.startsWith('/releases') ? (
                          '月度发布'
                        ) : location.pathname.startsWith('/imports') ? (
                          '导入记录'
                        ) : location.pathname.startsWith('/exports') ? (
                          '导出记录'
                        ) : (
                          '财务数据'
                        ),
                      },
                    ]),
                ...(financial || tax
                  ? [
                      {
                        title: view === 'data' ? '数据明细' : view === 'timeline' ? '事项时间线' : '仪表盘',
                      },
                    ]
                  : []),
                ...(tax ? [{ title: taxCheck ? '月结核对' : taxSection.label }] : []),
              ]}
            />
          </nav>
          <div className="topbar-user">
            <ReleaseInbox key={user.id} userId={user.id} />
            <Tooltip title="导入导出记录">
              <Button
                type="text"
                onClick={() => setTransferOpen(true)}
                aria-label="导入导出"
                icon={<FileSyncOutlined aria-hidden />}
              />
            </Tooltip>
            <span className="topbar-separator" />
            <span className="muted small">公司范围 {user.companyIds.length}</span>
            <span className="topbar-separator" />
            <Avatar size={29} className="user-avatar">
              {user.displayName.slice(0, 1)}
            </Avatar>
            <div>
              {user.displayName}
              <span className="role-label">
                {user.roles.map((role) => roleNames[role] || role).join(' / ')}
              </span>
            </div>
            <Dropdown
              menu={{
                items: [
                  {
                    key: 'logout',
                    label: '退出登录',
                    icon: <LogoutOutlined />,
                    disabled: logout.isPending,
                    onClick: () => logout.mutate(),
                  },
                ],
              }}
              trigger={['click']}
            >
              <Button type="text" size="small" aria-label="账号菜单">
                <DownOutlined aria-hidden />
              </Button>
            </Dropdown>
          </div>
        </header>
        <main className="workspace-content">
          {logout.error && <ErrorState error={logout.error} />}
          <Outlet />
        </main>
      </div>
      <Suspense fallback={<LoadingState />}>
        {transferOpen && <TransferDialog onClose={() => setTransferOpen(false)} />}
      </Suspense>
    </div>
  );
}
