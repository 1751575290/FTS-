import { useEffect, useRef } from 'react';
import { DatePicker, type GetRef } from 'antd';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';

// Keep API/query-state dates as strings; Dayjs is confined to the UI boundary.
export function DateField({
  value,
  onChange,
  min,
  picker = 'month',
  ...props
}: {
  value?: string;
  onChange: (value: string) => void;
  min?: string;
  picker?: 'month' | 'date';
  disabled?: boolean;
  required?: boolean;
  'aria-label': string;
}) {
  const format = picker === 'month' ? 'YYYY-MM' : 'YYYY-MM-DD';
  const ref = useRef<GetRef<typeof DatePicker>>(null);
  useEffect(() => {
    // DatePicker renders a text input, so retain the native month input's
    // form-submission constraint when changing the start past an existing end.
    ref.current?.nativeElement
      .querySelector('input')
      ?.setCustomValidity(value && min && value < min ? `请选择不早于 ${min} 的日期或期间` : '');
  }, [value, min]);
  return (
    <DatePicker
      ref={ref}
      {...props}
      picker={picker}
      format={format}
      value={value ? dayjs(value).locale('zh-cn') : null}
      minDate={min ? dayjs(min) : undefined}
      onChange={(date) => onChange(date ? date.format(format) : '')}
      onBlur={(event) => {
        // Match native date inputs: deleting the text clears the draft too.
        if (event.target instanceof HTMLInputElement && event.target.value === '') onChange('');
      }}
      placeholder={picker === 'month' ? '选择期间' : '选择日期'}
      allowClear
    />
  );
}
