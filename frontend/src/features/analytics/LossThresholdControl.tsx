import { useState } from 'react';
import { InputNumber, Tooltip, theme } from 'antd';
import { useUser } from '../auth/session';
import { validLossThreshold } from './projectLoss';

export function useLossThreshold() {
  const user = useUser();
  const key = `fts:loss-threshold:${user.id}:revenue`;
  const [stored, setStored] = useState(() => {
    let value = '1000';
    try {
      const saved = sessionStorage.getItem(key);
      if (saved && validLossThreshold(saved)) value = saved;
    } catch {
      /* Session storage is optional. */
    }
    return { key, value };
  });
  const threshold = stored.key === key ? stored.value : '1000';
  const setThreshold = (value: string) => {
    if (!validLossThreshold(value)) return;
    setStored({ key, value });
    try {
      sessionStorage.setItem(key, value);
    } catch {
      /* Keep the in-memory setting. */
    }
  };
  return [threshold, setThreshold] as const;
}

export function LossThresholdControl({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const { token } = theme.useToken();
  const [empty, setEmpty] = useState(false);
  return (
    <Tooltip title="本期毛利为负且亏损金额达到阈值时标红；各币种分别按原币元判断，万元／亿元换算为元。缺少毛利或单位时不标记。">
      <label className="loss-threshold-control">
        亏损阈值
        <InputNumber<string>
          aria-label="亏损阈值（元）"
          size="small"
          stringMode
          min="0"
          step="100"
          precision={2}
          value={empty ? null : value}
          onChange={(next) => {
            setEmpty(next === null);
            if (next !== null) onChange(next);
          }}
          onBlur={() => setEmpty(false)}
          suffix="元"
        />
        <span className="small" style={{ color: token.colorError }}>
          达阈值标红
        </span>
      </label>
    </Tooltip>
  );
}
