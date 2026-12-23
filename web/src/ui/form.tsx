import type { ComponentChildren } from 'preact';
import { useId } from 'preact/hooks';
import { Icon } from './icons';
import { openMenu, type MenuItem } from './overlay';

/** A list section on the ground: header, rows with hairlines between, footer. */
export function Section({ title, footer, children }: { title?: string; footer?: ComponentChildren; children: ComponentChildren }) {
  const id = useId();
  return (
    <section class="form-section" aria-labelledby={title && id}>
      {title && <h3 id={id}>{title}</h3>}
      <div class="form-rows">{children}</div>
      {footer && <div class="form-footer">{footer}</div>}
    </section>
  );
}
export function NameField({ placeholder, value, isFocused, onInput, onEnter }: {
  placeholder: string; value: string; isFocused?: boolean; onInput: (value: string) => void; onEnter?: () => void;
}) {
  return (
    <input
      type="text" class="row name-field" aria-label={placeholder} placeholder={placeholder} value={value}
      autocapitalize="words" autocomplete="off" autocorrect="off" spellcheck={false} enterkeyhint="done"
      data-autofocus={isFocused || undefined}
      onInput={event => onInput(event.currentTarget.value)}
      onKeyDown={event => { if (event.key === 'Enter') { event.currentTarget.blur(); onEnter?.(); } }}
    />
  );
}
export interface Option<T> { value: T; label: string; spoken?: string }
/** The system's own picker, drawn as a row. */
export function PickerRow<T extends string | null>({ label, options, value, onPick }: {
  label: string; options: Option<T>[]; value: T; onPick: (value: T) => void;
}) {
  return (
    <label class="row picker-row">
      <span>{label}</span>
      <Picker label={label} options={options} value={value} onPick={onPick}>
        <span class="picked">{options.find(o => o.value === value)?.label}</span>
        <Icon name="upDown" class="small" />
      </Picker>
    </label>
  );
}
/** Any drawing with the system's picker laid over it. */
export function Picker<T extends string | null>({ label, options, value, onPick, children }: {
  label: string; options: Option<T>[]; value: T; onPick: (value: T) => void; children: ComponentChildren;
}) {
  return (
    <span class="picker">
      {children}
      <select
        aria-label={label} value={String(options.findIndex(o => o.value === value))}
        onChange={event => onPick(options[Number(event.currentTarget.value)].value)}
      >
        {options.map((option, i) => (
          <option key={i} value={String(i)} aria-label={option.spoken} selected={option.value === value}>{option.label}</option>
        ))}
      </select>
    </span>
  );
}
export function Segmented<T extends string | number>({ label, options, value, onPick, class: className = '' }: {
  label: string; options: Option<T>[]; value: T | null; onPick: (value: T) => void; class?: string;
}) {
  const name = useId(), index = options.findIndex(o => o.value === value);
  return (
    <div class={`segmented ${className}`} role="radiogroup" aria-label={label}>
      {index >= 0 && (
        <span class="segment-thumb" style={{ width: `calc((100% - 8px) / ${options.length})`, transform: `translateX(${index * 100}%)` }} />
      )}
      {options.map(option => (
        <label key={option.value}>
          <input
            type="radio" name={name} checked={option.value === value} aria-label={option.spoken}
            onChange={() => onPick(option.value)}
          />
          <span>{option.label}</span>
        </label>
      ))}
    </div>
  );
}
/** A row with actions behind its trailing edge: swiped out, or in a menu where there is a mouse. */
export function SwipeRow({ children, actions, name }: { children: ComponentChildren; actions: MenuItem[]; name: string }) {
  if (!actions.length) return <div class="swipe-row"><div class="swipe-content">{children}</div></div>;
  return (
    <div class="swipe-row">
      <div class="swipe-content">
        {children}
        <button
          type="button" class="swipe-more" aria-label={`More for ${name}`}
          onClick={event => openMenu(event, name, [{ items: actions }])}
        ><Icon name="more" /></button>
      </div>
      <div class="swipe-actions" aria-hidden="true">
        {actions.map(action => (
          <button
            type="button" key={action.label} tabIndex={-1} class={action.isDestructive ? 'destructive' : ''}
            onClick={event => {
              event.currentTarget.closest('.swipe-row')?.scrollTo({ left: 0 });
              action.onPick?.();
            }}
          >{action.icon && <Icon name={action.icon} />}<span>{action.label}</span></button>
        ))}
      </div>
    </div>
  );
}
