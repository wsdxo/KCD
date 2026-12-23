import { useEffect, useState, type ReactNode } from 'react';

export function Section(props: { title: string; children: ReactNode; extra?: ReactNode }) {
  return (
    <div className="section">
      <div className="section-title">
        <span>{props.title}</span>
        {props.extra}
      </div>
      {props.children}
    </div>
  );
}

export function TextField(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  mono?: boolean;
  hint?: string;
}) {
  return (
    <label className="field">
      <span>
        {props.label}
        {props.hint ? <em className="hint">{props.hint}</em> : null}
      </span>
      <input
        type="text"
        className={props.mono ? 'mono' : ''}
        value={props.value}
        placeholder={props.placeholder}
        onChange={(e) => props.onChange(e.target.value)}
      />
    </label>
  );
}

export function NumField(props: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  hint?: string;
}) {
  const [text, setText] = useState(String(props.value));
  useEffect(() => {
    setText(String(props.value));
  }, [props.value]);
  const commit = () => {
    const n = Number(text);
    if (!Number.isFinite(n)) {
      setText(String(props.value));
      return;
    }
    let v = n;
    if (props.min != null) v = Math.max(props.min, v);
    if (props.max != null) v = Math.min(props.max, v);
    props.onChange(v);
    setText(String(v));
  };
  return (
    <label className="field">
      <span>
        {props.label}
        {props.hint ? <em className="hint">{props.hint}</em> : null}
      </span>
      <input
        type="number"
        step={props.step ?? 1}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
      />
    </label>
  );
}

export function TextAreaField(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  mono?: boolean;
  placeholder?: string;
  hint?: string;
}) {
  return (
    <label className="field">
      <span>
        {props.label}
        {props.hint ? <em className="hint">{props.hint}</em> : null}
      </span>
      <textarea
        className={props.mono ? 'mono' : ''}
        rows={props.rows ?? 3}
        value={props.value}
        placeholder={props.placeholder}
        onChange={(e) => props.onChange(e.target.value)}
      />
    </label>
  );
}

export function CheckField(props: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="chk" style={{ marginBottom: 7 }}>
      <input type="checkbox" checked={props.checked} onChange={(e) => props.onChange(e.target.checked)} />
      <span>{props.label}</span>
    </label>
  );
}

export function SelectField(props: {
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <label className="field">
      <span>{props.label}</span>
      <select value={props.value} onChange={(e) => props.onChange(e.target.value)}>
        {props.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
