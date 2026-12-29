import { createContext, type ComponentChildren, type TargetedEvent, type VNode } from 'preact';
import { useContext, useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon, type IconName } from './icons';
import { useRerender } from './session';
import { boxOf, onScreen, onTurn, pageSize, pointOf } from './turn';

// Everything over the page is a modal `<dialog>`: the browser stacks them, keeps the focus in
// the top one and gives it back afterwards.

let stack: { id: number; node: VNode }[] = [];
let lastID = 0;
let redraw = () => {};
/** Puts a sheet, an alert or a menu over what is there. It takes itself away. */
export function present(node: VNode) {
  stack = [...stack, { id: ++lastID, node }];
  redraw();
}
export function dismissAll() {
  stack = [];
  redraw();
}
const Slot = createContext<() => void>(() => {});
export function OverlayHost() {
  redraw = useRerender();
  return (
    <>
      {stack.map(({ id, node }) => (
        <Slot.Provider key={id} value={() => { stack = stack.filter(o => o.id !== id); redraw(); }}>{node}</Slot.Provider>
      ))}
    </>
  );
}

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** A sheet is gone the moment it closes. Only a picture of it slides away, over everything and in nobody's way. */
function slideAway(card: HTMLElement | null) {
  if (!card || calm()) return;
  const picture = document.createElement('div'), copy = card.cloneNode(true) as HTMLElement;
  picture.className = 'sheet-backdrop leaving';
  picture.popover = 'manual';
  picture.inert = true;
  picture.ariaHidden = 'true';
  picture.appendChild(copy);
  document.body.appendChild(picture);
  picture.showPopover();
  const scrolled = '.form, .laps', kept = card.querySelectorAll(scrolled);
  copy.querySelectorAll(scrolled).forEach((part, i) => { part.scrollTop = kept[i].scrollTop; });
  setTimeout(() => picture.remove(), 150);
}
function useModal(onCancel: () => void) {
  const dialog = useRef<HTMLDialogElement>(null);
  const isOpen = useRef(true);
  useLayoutEffect(() => {
    const { current } = dialog;
    current!.showModal();
    (current!.querySelector<HTMLElement>('input[data-autofocus]') ?? current!.querySelector<HTMLElement>('[data-autofocus]'))?.focus();
  }, []);
  return {
    dialog, isOpen,
    events: {
      onCancel: (event: Event) => { event.preventDefault(); onCancel(); },
      onKeyDown: (event: KeyboardEvent) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      },
      // A browser may close one on its own accord, a held one included.
      onClose: () => { if (isOpen.current) { dialog.current?.showModal(); onCancel(); } },
    },
  };
}

// MARK: sheets

const Dismiss = createContext<() => void>(() => {});
/** Closes the sheet the caller is in. */
export const useDismiss = () => useContext(Dismiss);

export interface SheetProps {
  title: string;
  spokenTitle?: string;
  leading?: ComponentChildren;
  trailing?: ComponentChildren;
  /** Half the height, for a short form. */
  isShort?: boolean;
  /** Asked instead of closing it, when closing would lose something. */
  onHeld?: (() => void) | null;
  onKey?: (event: KeyboardEvent) => void;
  class?: string;
  children: ComponentChildren;
}
export function Sheet(props: SheetProps) {
  const { title, spokenTitle, leading, trailing, isShort, onHeld, onKey, children } = props;
  const remove = useContext(Slot);
  const card = useRef<HTMLDivElement>(null);
  const titleID = useId();
  const dismiss = () => {
    if (!isOpen.current) return;
    isOpen.current = false;
    slideAway(card.current);
    dialog.current?.close();
    remove();
  };
  const attempt = () => (onHeld ? onHeld() : dismiss());
  const { dialog, isOpen, events } = useModal(attempt);
  const drag = useDragDown(card, attempt);
  return (
    <dialog
      ref={dialog} class="sheet-backdrop" aria-labelledby={titleID} {...events}
      onKeyDown={event => { events.onKeyDown(event); if (event.target instanceof HTMLInputElement) return; onKey?.(event); }}
      onClick={event => { if (event.target === dialog.current) attempt(); }}
    >
      <Dismiss.Provider value={dismiss}>
        <div ref={card} class={`sheet ${isShort ? 'sheet-short' : ''} ${props.class ?? ''}`}>
          <header class="sheet-bar" {...drag}>
            <div class="bar-side">{leading}</div>
            <h2 id={titleID} tabIndex={-1} data-autofocus aria-label={spokenTitle}>{title}</h2>
            <div class="bar-side bar-trailing">{trailing}</div>
          </header>
          {children}
        </div>
      </Dismiss.Provider>
    </dialog>
  );
}
/** A sheet follows the finger that pulls its bar down, and closes past a point. */
function useDragDown(card: { current: HTMLElement | null }, onPulled: () => void) {
  const from = useRef<number | null>(null);
  const end = (event: PointerEvent) => {
    if (from.current === null) return;
    const pulled = pointOf(event).y - from.current;
    from.current = null;
    if (!card.current) return;
    card.current.style.transition = calm() ? '' : 'transform .15s ease-out';
    if (event.type === 'pointerup' && pulled > 110) onPulled();
    card.current.style.transform = '';
  };
  return {
    onPointerDown: (event: PointerEvent) => {
      if ((event.target as Element).closest('button')) return;
      from.current = pointOf(event).y;
      (event.currentTarget as Element).setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: PointerEvent) => {
      if (from.current === null || !card.current) return;
      card.current.style.transition = 'none';
      card.current.style.transform = `translateY(${Math.max(0, pointOf(event).y - from.current)}px)`;
    },
    onPointerUp: end, onPointerCancel: end,
  };
}
export function BarButton({ label, isProminent, isDisabled, onPress }: {
  label: string; isProminent?: boolean; isDisabled?: boolean; onPress: () => void;
}) {
  return (
    <button type="button" class={`glass bar-button ${isProminent ? 'prominent' : ''}`} disabled={isDisabled} onClick={onPress}>{label}</button>
  );
}
export function CancelButton() {
  return <BarButton label="Cancel" onPress={useDismiss()} />;
}
export function DoneButton() {
  return <BarButton label="Done" isProminent onPress={useDismiss()} />;
}

// MARK: alerts

export interface AlertButton { label: string; role?: 'destructive' | 'cancel'; onPress?: (typed: string) => void }
interface AlertProps {
  title: string; message?: string;
  field?: { placeholder: string; value?: string };
  buttons: AlertButton[];
}
export const alert = (props: AlertProps) => present(<Alert {...props} />);
export const inform = (title: string, message: string) => alert({ title, message, buttons: [{ label: 'OK', role: 'cancel' }] });
export const cancelButton: AlertButton = { label: 'Cancel', role: 'cancel' };

/** The way out goes left of what it is about, or under it where the buttons are stacked. */
function Alert({ title, message, field, buttons: given }: AlertProps) {
  const buttons = [...given.filter(b => b.role !== 'cancel'), ...given.filter(b => b.role === 'cancel')];
  const isSideBySide = buttons.length === 2 && buttons.every(b => b.label.length < 15);
  const remove = useContext(Slot);
  const [typed, setTyped] = useState(field?.value ?? '');
  const [titleID, messageID] = [useId(), useId()];
  const press = (button: AlertButton | undefined) => {
    if (!isOpen.current) return;
    isOpen.current = false;
    dialog.current?.close();
    remove();
    button?.onPress?.(typed);
  };
  const { dialog, isOpen, events } = useModal(() => press(buttons.find(b => b.role === 'cancel')));
  const submit = (event: TargetedEvent<HTMLFormElement>) => {
    event.preventDefault();
    press(buttons.find(b => b.role !== 'cancel'));
  };
  return (
    <dialog
      ref={dialog} class="alert" role="alertdialog" aria-labelledby={titleID} aria-describedby={message && messageID} {...events}
    >
      <form method="dialog" onSubmit={submit}>
        <h2 id={titleID} tabIndex={-1} data-autofocus={!field || undefined}>{title}</h2>
        {message && <p id={messageID}>{message}</p>}
        {field && (
          <input
            type="text" class="alert-field" aria-label={field.placeholder} placeholder={field.placeholder} value={typed}
            autocapitalize="words" autocomplete="off" enterkeyhint="done" data-autofocus
            onInput={event => setTyped(event.currentTarget.value)}
          />
        )}
        <div class={`alert-buttons ${isSideBySide ? 'side-by-side' : ''}`}>
          {(isSideBySide ? buttons.toReversed() : buttons).map(button => (
            <button type="button" key={button.label} class={button.role} onClick={() => press(button)}>{button.label}</button>
          ))}
        </div>
      </form>
    </dialog>
  );
}

// MARK: menus

export interface MenuItem {
  label: string; spoken?: string; icon?: IconName; isChecked?: boolean; isDestructive?: boolean;
  onPick?: () => void; submenu?: MenuSection[];
}
export interface MenuSection { title?: string; items: MenuItem[] }

/** Opens a menu at the button that was pressed. */
export function openMenu(event: { currentTarget: EventTarget | null }, label: string, sections: MenuSection[]) {
  const anchor = boxOf(event.currentTarget as Element);
  present(<Menu anchor={anchor} label={label} sections={sections} />);
}
function Menu({ anchor, label, sections }: { anchor: DOMRect; label: string; sections: MenuSection[] }) {
  const remove = useContext(Slot);
  const [inside, setInside] = useState<MenuItem | null>(null);
  const close = (then?: () => void) => {
    if (!isOpen.current) return;
    isOpen.current = false;
    dialog.current?.close();
    remove();
    then?.();
  };
  const { dialog, isOpen, events } = useModal(close);
  const place = () => {
    const menu = dialog.current!, page = pageSize();
    menu.style.maxHeight = '';
    const { offsetWidth: width, offsetHeight: height } = menu, edge = 8;
    const left = anchor.left + anchor.width / 2 > page.width / 2 ? anchor.right - width : anchor.left;
    const below = page.height - anchor.bottom - 2 * edge, above = anchor.top - 2 * edge;
    const isBelow = height <= below || below >= above;
    menu.style.maxHeight = `${isBelow ? below : above}px`;
    // The corner by the button, which it unfolds from and is turned about.
    const corner = { x: left < anchor.left ? width : 0, y: isBelow ? 0 : Math.min(height, above) };
    const { x, y } = onScreen({
      x: Math.min(Math.max(edge, left), page.width - width - edge) + corner.x, y: isBelow ? anchor.bottom + edge : anchor.top - edge,
    });
    menu.style.left = `${x - corner.x}px`;
    menu.style.top = `${y - corner.y}px`;
    menu.style.transformOrigin = `${corner.x}px ${corner.y}px`;
  };
  useLayoutEffect(() => {
    place();
    dialog.current!.querySelector<HTMLElement>('[role^=menuitem]')?.focus();
    return onTurn(place);
  }, [inside]);
  const move = (event: KeyboardEvent) => {
    events.onKeyDown(event);
    const items = [...dialog.current!.querySelectorAll<HTMLElement>('[role^=menuitem]')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    items.at(to % items.length)?.focus();
  };
  const item = (item: MenuItem, i: number) => (
    <button
      type="button" key={i} role={item.isChecked === undefined ? 'menuitem' : 'menuitemradio'}
      aria-checked={item.isChecked} aria-label={item.spoken} aria-haspopup={item.submenu ? 'menu' : undefined}
      class={item.isDestructive ? 'destructive' : ''}
      onClick={() => (item.submenu ? setInside(item) : close(item.onPick))}
    >
      {item.isChecked ? <Icon name="check" /> : item.icon ? <Icon name={item.icon} /> : <span class="icon" />}
      <span>{item.label}</span>
      {item.submenu && <Icon name="right" class="small" />}
    </button>
  );
  return (
    <dialog
      ref={dialog} class="menu" {...events} onKeyDown={move}
      onClick={event => {
        // An item that was picked has taken the menu away already.
        if (!dialog.current || event.target !== dialog.current) return;
        const box = dialog.current.getBoundingClientRect(), { clientX: x, clientY: y } = event;
        if (x < box.left || x > box.right || y < box.top || y > box.bottom) close();
      }}
    >
      <div role="menu" aria-label={inside?.label ?? label}>
        {inside && (
          <section role="group">
            <button type="button" role="menuitem" class="menu-back" onClick={() => setInside(null)}>
              <Icon name="left" /><span>{inside.label}</span>
            </button>
          </section>
        )}
        {(inside?.submenu ?? sections).filter(s => s.items.length).map((section, i) => (
          <section key={i} role="group" aria-label={section.title}>
            {section.title && <h3>{section.title}</h3>}
            {section.items.map(item)}
          </section>
        ))}
      </div>
    </dialog>
  );
}

// MARK: a word in passing

let say: (text: string) => void = () => {};
/** A capsule over everything, gone again shortly. */
export const toast = (text: string) => say(text);
export function Toast() {
  const [text, setText] = useState('');
  const capsule = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    say = next => {
      setText(next);
      // Shown anew, so it is over whatever dialog opened last.
      if (capsule.current?.matches(':popover-open')) capsule.current.hidePopover();
      capsule.current?.showPopover();
      clearTimeout(timer);
      timer = setTimeout(() => { capsule.current?.hidePopover(); setText(''); }, 1200);
    };
  }, []);
  return (
    <>
      <div ref={capsule} popover="manual" class="toast"><Icon name="checked" />{text}</div>
      <div role="status" class="spoken">{text}</div>
    </>
  );
}
