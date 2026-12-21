import { useEffect, useId, useRef } from 'react';
import { DatePicker, type GetRef } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import dayjs, { type Dayjs } from 'dayjs';
import 'dayjs/locale/zh-cn';

// The combined control only edits the two existing YYYY-MM query fields.
export function MonthRangeField({
  value,
  onChange,
  disabled,
  labels = ['开始期间', '结束期间'],
}: {
  value: [string, string];
  onChange: (value: [string, string]) => void;
  disabled?: boolean;
  labels?: [string, string];
}) {
  const id = useId();
  const ref = useRef<GetRef<typeof DatePicker.RangePicker>>(null);
  const change = (dates: (Dayjs | null)[] | null) =>
    onChange([dates?.[0]?.format('YYYY-MM') || '', dates?.[1]?.format('YYYY-MM') || '']);
  useEffect(() => {
    const end = ref.current?.nativeElement.querySelectorAll('input')[1];
    end?.setCustomValidity(value[0] && value[1] && value[1] < value[0] ? '结束期间不能早于开始期间' : '');
  }, [value[0], value[1]]);
  return (
    <>
      <label className="visually-hidden" htmlFor={`${id}-start`}>
        {labels[0]}
      </label>
      <label className="visually-hidden" htmlFor={`${id}-end`}>
        {labels[1]}
      </label>
      <DatePicker.RangePicker
        ref={ref}
        id={{ start: `${id}-start`, end: `${id}-end` }}
        picker="month"
        locale={zhCN.DatePicker}
        format="YYYY-MM"
        value={[
          value[0] ? dayjs(value[0]).locale('zh-cn') : null,
          value[1] ? dayjs(value[1]).locale('zh-cn') : null,
        ]}
        onChange={change}
        // Parent state is the unapplied filter draft. Keep it current even when only
        // one endpoint is edited, before the user presses the separate Apply button.
        onCalendarChange={change}
        onBlur={(event, { range }) => {
          if (event.target instanceof HTMLInputElement && event.target.value === '') {
            const next: [string, string] = [...value];
            next[range === 'start' ? 0 : 1] = '';
            onChange(next);
          }
        }}
        allowEmpty={[true, true]}
        allowClear={{ label: '清空期间范围' }}
        disabled={disabled}
        placeholder={['开始月份', '结束月份']}
        separator="至"
      />
    </>
  );
}
