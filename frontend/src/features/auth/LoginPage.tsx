import { Alert, Button, Form, Input } from 'antd';
import { LockOutlined, UserOutlined } from '@ant-design/icons';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { api, clearCsrf } from '../../api/client';
import type { User } from '../../api/types';

export function LoginPage() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const login = useMutation({
    mutationFn: (values: { username: string; password: string }) =>
      api<User>('/auth/login', { method: 'POST', body: JSON.stringify(values) }),
    onSuccess: async (user) => {
      clearCsrf();
      client.clear();
      client.setQueryData(['session'], user);
      navigate('/', { replace: true });
    },
  });
  return (
    <main className="login-layout">
      <section className="login-brand">
        <div className="brand">
          <span className="brand-mark">FTS</span>
          <div>
            <strong>游族财税</strong>
            <small>FINANCE & TAX SYSTEM</small>
          </div>
        </div>
        <div className="login-brand-main">
          <div className="login-kicker">财务数据工作台</div>
          <h1>
            财务数据
            <br />
            统一工作台
          </h1>
          <div className="login-rule" />
          <p>
            从原始凭据到月度发布，
            <br />
            在统一口径下查询、核对与追溯。
          </p>
        </div>
        <div className="login-foot">YOUZU · INTERNAL FINANCIAL WORKSPACE</div>
      </section>
      <section className="login-form-wrap">
        <div className="login-form">
          <div className="eyebrow">WORKSPACE ACCESS</div>
          <h2>登录工作台</h2>
          <p>使用管理员分配的内部账号继续</p>
          {login.error && (
            <Alert type="error" showIcon title={login.error.message} style={{ marginBottom: 20 }} />
          )}
          <Form layout="vertical" onFinish={(values) => login.mutate(values)} requiredMark={false}>
            <Form.Item name="username" label="账号" rules={[{ required: true, message: '请输入账号' }]}>
              <Input autoComplete="username" prefix={<UserOutlined />} placeholder="输入内部账号" />
            </Form.Item>
            <Form.Item name="password" label="密码" rules={[{ required: true, message: '请输入密码' }]}>
              <Input.Password
                autoComplete="current-password"
                prefix={<LockOutlined />}
                placeholder="输入密码"
              />
            </Form.Item>
            <Button type="primary" htmlType="submit" block loading={login.isPending}>
              登录工作台
            </Button>
          </Form>
          <div className="login-note">
            数据访问范围由账号权限决定
            <br />
            账号或权限问题请联系系统管理员
          </div>
        </div>
      </section>
    </main>
  );
}
