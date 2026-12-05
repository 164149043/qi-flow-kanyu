// 两个到处都用的小控件：开关和滑块。
import type { CSSProperties } from 'react';

export function Switch({ on, onChange, label, disabled = false }: { on: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className={`sw${on ? ' on' : ''}`}
      onClick={() => onChange(!on)}>
      <span />
    </button>
  );
}

interface RangeProps {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (v: number) => void;
  /** 手松开滑块的时候调一次 */
  onRelease?: () => void;
  label: string;
  disabled?: boolean;
}

/** 滑块。轨道从左画到当前值，颜色取 --c（不设就是主色） */
export function Range({ value, min = 0, max = 100, step = 1, onChange, onRelease, label, disabled = false }: RangeProps) {
  return (
    <input className="rg" type="range" min={min} max={max} step={step} value={value} aria-label={label} disabled={disabled}
      style={{ '--p': `${((value - min) / (max - min)) * 100}%` } as CSSProperties} onChange={(e) => onChange(+e.target.value)}
      onPointerUp={onRelease} onKeyUp={onRelease} />
  );
}
