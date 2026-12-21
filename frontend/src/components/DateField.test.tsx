import { useState } from 'react';
import { expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Button } from 'antd';
import { renderApp } from '../test/render';
import { DateField } from './DateField';

it('submits typed month strings and permits clearing optional periods', async () => {
  const submitted = vi.fn();
  function Form() {
    const [period, setPeriod] = useState('');
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submitted(period);
        }}
      >
        <DateField aria-label="期间" value={period} onChange={setPeriod} />
        <Button htmlType="submit">应用期间</Button>
      </form>
    );
  }
  renderApp(<Form />);
  await userEvent.type(screen.getByLabelText('期间'), '2026-12');
  await userEvent.tab();
  await userEvent.click(screen.getByRole('button', { name: '应用期间' }));
  expect(submitted).toHaveBeenLastCalledWith('2026-12');
  await userEvent.clear(screen.getByLabelText('期间'));
  await userEvent.tab();
  await userEvent.click(screen.getByRole('button', { name: '应用期间' }));
  expect(submitted).toHaveBeenLastCalledWith('');
});

it('preserves native required validation for release periods', () => {
  renderApp(<DateField aria-label="发布期间" value="" required onChange={() => {}} />);
  expect(screen.getByLabelText('发布期间')).toBeRequired();
  expect((screen.getByLabelText('发布期间') as HTMLInputElement).checkValidity()).toBe(false);
});

it('blocks submitting an inverted month range and clears the constraint after correction', async () => {
  const submitted = vi.fn();
  function Form() {
    const [start, setStart] = useState('2026-11');
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submitted();
        }}
      >
        <DateField aria-label="结束期间" value="2026-10" min={start} onChange={() => {}} />
        <Button onClick={() => setStart('2026-09')}>修正开始期间</Button>
        <Button htmlType="submit">查询范围</Button>
      </form>
    );
  }
  renderApp(<Form />);
  const end = screen.getByLabelText('结束期间') as HTMLInputElement;
  expect(end.checkValidity()).toBe(false);
  await userEvent.click(screen.getByRole('button', { name: '查询范围' }));
  expect(submitted).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: '修正开始期间' }));
  expect(end.checkValidity()).toBe(true);
  await userEvent.click(screen.getByRole('button', { name: '查询范围' }));
  expect(submitted).toHaveBeenCalledOnce();
});

it('commits a full snapshot date without timezone conversion and honors disabled snapshots', async () => {
  const changed = vi.fn();
  function Fields() {
    const [date, setDate] = useState('');
    return (
      <>
        <DateField
          aria-label="截止日"
          picker="date"
          value={date}
          onChange={(value) => {
            setDate(value);
            changed(value);
          }}
        />
        <DateField aria-label="快照期间" value="2026-12" disabled onChange={changed} />
      </>
    );
  }
  renderApp(<Fields />);
  await userEvent.click(screen.getByLabelText('截止日'));
  fireEvent.change(screen.getByLabelText('截止日'), { target: { value: '2026-12-18' } });
  await userEvent.tab();
  expect(changed).toHaveBeenLastCalledWith('2026-12-18');
  expect(screen.getByLabelText('快照期间')).toBeDisabled();
});
