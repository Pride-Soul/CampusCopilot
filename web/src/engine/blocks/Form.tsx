import { useState, type FormEvent } from 'react';
import type { Block } from '../../../../shared/types';
import type { BlockProps } from './types';

type FormBlock = Extract<Block, { type: 'form' }>;

export default function Form({ block, onAction }: BlockProps) {
  const b = block as FormBlock;
  const [values, setValues] = useState<Record<string, string>>({});
  const first = b.fields[0]?.name;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!first || !(values[first] ?? '').trim()) return;
    const params: Record<string, unknown> = {};
    for (const f of b.fields) {
      const v = values[f.name] ?? '';
      params[f.name] = f.inputType === 'number' ? Number(v) : v;
    }
    onAction(b.action, params);
    setValues({});
  };

  return (
    <form className="m3-form" onSubmit={submit}>
      {b.fields.map((f) => (
        <label key={f.name} className="m3-form-field">
          <span className="m3-form-label">{f.label}</span>
          {f.inputType === 'select' ? (
            <select
              className="m3-input"
              value={values[f.name] ?? ''}
              onChange={(e) => setValues((prev) => ({ ...prev, [f.name]: e.target.value }))}
            >
              <option value="">请选择</option>
              {(f.options ?? []).map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          ) : (
            <input
              className="m3-input"
              type={f.inputType}
              placeholder={f.placeholder}
              value={values[f.name] ?? ''}
              onChange={(e) => setValues((prev) => ({ ...prev, [f.name]: e.target.value }))}
            />
          )}
        </label>
      ))}
      <button type="submit" className="m3-btn-tonal">
        {b.submitLabel ?? '提交'}
      </button>
    </form>
  );
}
