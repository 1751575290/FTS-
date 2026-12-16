import { Avatar, Button, Dropdown, Tooltip } from 'antd';
import {
  ApartmentOutlined,
  AuditOutlined,
  BankOutlined,
  BarChartOutlined,
  BookOutlined,
  CalendarOutlined,
  DatabaseOutlined,
  FileProtectOutlined,
  FundOutlined,
  ImportOutlined,
  LogoutOutlined,
  SafetyOutlined,
  SettingOutlined,
  TableOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, clearCsrf } from '../api/client';
import { ErrorState } from '../components/States';
import { canManageUsers, canReadAudit } from '../features/admin/adminTypes';
import { hasModule, useUser } from '../features/auth/session';

const groups = [
  {
    label: '财务工作区',
    items: [
      { path: '/revenue', module: 'revenue', label: '收入与成本', icon: <BarChartOutlined /> },
      { path: '/expense', module: 'expense', label: '费用分析', icon: <TableOutlined /> },
      { path: '/investment', module: 'investment', label: '投资与基金', icon: <FundOutlined /> },
      { path: '/releases', module: 'releases', label: '月度发布', icon: <CalendarOutlined /> },
    ],
  },
  {
    label: '数据管理',
    items: [
      { path: '/imports', module: 'imports', label: '导入中心', icon: <ImportOutlined /> },
      { path: '/templates', module: 'imports', label: '标准模板库', icon: <BookOutlined /> },
      { path: '/master', module: 'master', label: '主数据管理', icon: <DatabaseOutlined /> },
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
      { path: '/tax', module: 'tax', label: '税务管理', icon: <FileProtectOutlined />, prototype: true },
      { path: '/risk', module: 'risk', label: 'AI 风险预警', icon: <SafetyOutlined />, prototype: true },
    ],
  },
  {
    label: '系统',
    items: [
      { path: '/admin', module: 'admin', label: '用户与权限', icon: <TeamOutlined /> },
      { path: '/audit', module: 'admin', label: '操作审计', icon: <SettingOutlined /> },
    ],
  },
];
const roleNames: Record<string, string> = {
  ADMIN: '系统管理员',
  MAINTAINER: '数据维护员',
  REVIEWER: '审核发布员',
  VIEWER: '只读查看员',
};
export function AppShell() {
  const user = useUser();
  const client = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const selected = groups
    .flatMap((group) => group.items)
    .find((item) => location.pathname.startsWith(item.path));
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
          {groups.map((group) => (
            <div key={group.label}>
              <div className="nav-section">{group.label}</div>
              {group.items.map((item) =>
                (
                  item.path === '/admin'
                    ? canManageUsers(user)
                    : item.path === '/audit'
                      ? canReadAudit(user)
                      : hasModule(user, item.module)
                ) ? (
                  <NavLink
                    key={item.path}
                    to={item.path}
                    className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                    {'prototype' in item && item.prototype && <span className="nav-prototype">原型</span>}
                  </NavLink>
                ) : (
                  <Tooltip key={item.path} title="当前账号未取得此模块权限" placement="right">
                    <span className="nav-link disabled" aria-disabled="true">
                      {item.icon}
                      <span>{item.label}</span>
                    </span>
                  </Tooltip>
                ),
              )}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <span>内部财务工作台</span>
          <span>FTS / 01</span>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="topbar-location">
            <span>工作台</span>
            <span>/</span>
            <strong>{selected?.label || '财务数据'}</strong>
          </div>
          <div className="topbar-user">
            <span className="muted small">公司范围 {user.companyIds.length}</span>
            <span className="topbar-separator" />
            <Avatar size={29} style={{ background: '#edf0fa', color: '#6a7ac9', fontSize: 12 }}>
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
                    onClick: () => logout.mutate(),
                  },
                ],
              }}
              trigger={['click']}
            >
              <Button type="text" size="small" aria-label="账号菜单">
                ⌄
              </Button>
            </Dropdown>
          </div>
        </header>
        <main className="workspace-content">
          {logout.error && <ErrorState error={logout.error} />}
          <Outlet />
        </main>
      </div>
    </div>
  );
}
