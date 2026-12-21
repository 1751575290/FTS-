import { expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderApp } from '../../test/render';
import { PrototypePage } from './PrototypePage';
it('previews the selected workflow stage and its input gaps without claiming financial results', async () => {
  renderApp(<PrototypePage module="impairment" />);
  await userEvent.click(screen.getByRole('button', { name: '预览测算与复核' }));
  expect(screen.getByText('测算与复核流程预览')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '查看本步骤输入要求' }));
  expect(await screen.findByText('输入模板与规则要求')).toBeInTheDocument();
  expect(screen.getAllByText('审批后的测算规则').length).toBeGreaterThan(0);
  expect(screen.queryByText('测算完成')).not.toBeInTheDocument();
});
it('previews the deferred AI risk closure stages without executing a risk analysis', async () => {
  renderApp(<PrototypePage module="risk" />);
  expect(screen.getByText('Demo · 后续阶段')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '预览处理跟踪' }));
  expect(screen.getByRole('heading', { name: '处理跟踪流程预览' })).toBeInTheDocument();
  expect(screen.getByText('明确责任人、处理措施和截止时间，持续跟踪事项。')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: '预览闭环归档' }));
  expect(screen.getByRole('heading', { name: '闭环归档流程预览' })).toBeInTheDocument();
  expect(screen.queryByText('风险分析完成')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '执行分析' })).not.toBeInTheDocument();
});
