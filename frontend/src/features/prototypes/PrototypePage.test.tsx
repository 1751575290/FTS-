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
it('keeps AI risk as an entry without an execution workflow', () => {
  renderApp(<PrototypePage module="risk" />);
  expect(screen.queryByRole('button', { name: /预览/ })).not.toBeInTheDocument();
  expect(screen.getByText('功能入口')).toBeInTheDocument();
});
