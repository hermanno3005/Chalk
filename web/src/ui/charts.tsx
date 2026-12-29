import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { clock } from '../domain/endurance-text';
import { lastRep, repRange, type RepMaxCurve } from '../domain/rep-max-curve';
import type { ErgUnit } from '../domain/rows';
import { hardnessSign, step } from '../domain/units';
import { nearest } from '../models/erg-reading';
import { axisEnd, type ZonePoint } from '../domain/zone-line';
import { boxOf, pointOf } from './turn';

const axisHeight = 20;
interface Point { x: number; y: number }
interface ChartProps {
  label: string; spokenValue: string;
  domain: [number, number]; padding: [number, number];
  ticks: { value: number; label: string; isSelected?: boolean }[];
  best: Point[]; ghost?: Point[]; isStepped?: boolean;
  /** Room over and under the line, from how high it is and how much it spans. */
  room: (span: number, high: number) => number;
  selected: number;
  onScrub: (value: number) => void;
  onStep: (direction: 1 | -1) => void;
}

/** A line read by dragging along it. */
function Chart({ label, spokenValue, domain, padding, ticks, best, ghost = [], isStepped, room, selected, onScrub, onStep }: ChartProps) {
  const box = useRef<HTMLDivElement>(null), left = useRef(0);
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const measure = () => setSize({ width: box.current!.clientWidth, height: box.current!.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(box.current!);
    measure();
    return () => observer.disconnect();
  }, []);
  const plot = Math.max(1, height - axisHeight), across = Math.max(1, width - padding[0] - padding[1]);
  const values = [...best, ...ghost].map(p => p.y);
  const high = Math.max(...values), low = Math.min(...values), air = room(high - low, high);
  const at = ({ x, y }: Point) => ({
    x: padding[0] + ((x - domain[0]) / (domain[1] - domain[0])) * across,
    y: ((high + air - y) / (high - low + 2 * air)) * plot,
  });
  const scrub = (event: PointerEvent) => {
    const x = pointOf(event).x - left.current - padding[0];
    onScrub(domain[0] + (x / across) * (domain[1] - domain[0]));
  };
  const dot = best.find(p => p.x === selected);
  const rule = at({ x: selected, y: 0 }).x;
  return (
    <div
      ref={box} class="chart" role="slider" tabIndex={0} aria-label={label} aria-valuetext={spokenValue}
      aria-valuemin={domain[0]} aria-valuemax={domain[1]} aria-valuenow={selected}
      onPointerDown={event => {
        event.currentTarget.setPointerCapture(event.pointerId);
        left.current = boxOf(event.currentTarget).left;
        scrub(event);
      }}
      onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) scrub(event); }}
      onKeyDown={event => {
        const direction = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
        if (!direction) return;
        event.preventDefault();
        onStep(direction as 1 | -1);
      }}
    >
      {width > 0 && (
        <svg width={width} height={height} aria-hidden="true">
          <line class="chart-rule" x1={rule} x2={rule} y1="0" y2={plot} />
          {ghost.length > 1 && <path class="chart-ghost" d={monotone(ghost.map(at))} />}
          <path class="chart-line" d={isStepped ? stepped(best.map(at)) : straight(best.map(at))} />
          {dot && <circle class="chart-dot" cx={at(dot).x} cy={at(dot).y} r="5.35" />}
          {ticks.map(tick => (
            <text
              key={tick.value} class={tick.isSelected ? 'selected' : ''} x={at({ x: tick.value, y: 0 }).x} y={plot + 16}
              text-anchor="middle"
            >{tick.label}</text>
          ))}
        </svg>
      )}
    </div>
  );
}
const place = ({ x, y }: Point) => `${x.toFixed(2)} ${y.toFixed(2)}`;
const straight = (points: Point[]) => `M${points.map(place).join('L')}`;
/** Each rep count holds until the next one takes over. */
const stepped = (points: Point[]) =>
  points.map((p, i) => (i ? `H${p.x.toFixed(2)}V${p.y.toFixed(2)}` : `M${place(p)}`)).join('');
/** A smooth curve that never overshoots its points (Fritsch–Carlson). */
function monotone(points: Point[]): string {
  const slopes = points.slice(1).map((p, i) => (p.y - points[i].y) / (p.x - points[i].x));
  const tangents = points.map((_, i) => {
    const before = slopes[i - 1] ?? slopes[i], after = slopes[i] ?? slopes[i - 1];
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  });
  return points.map((p, i) => {
    if (!i) return `M${place(p)}`;
    const from = points[i - 1], third = (p.x - from.x) / 3;
    return `C${place({ x: from.x + third, y: from.y + tangents[i - 1] * third })} ${place({ x: p.x - third, y: p.y - tangents[i] * third })} ${place(p)}`;
  }).join('');
}

export function StrengthChart({ curve, selected, spokenValue, onSelect }: {
  curve: RepMaxCurve; selected: number; spokenValue: string; onSelect: (reps: number) => void;
}) {
  const points = (weights: Map<number, number>) => repRange.flatMap(x => (weights.has(x) ? [{ x, y: weights.get(x)! }] : []));
  const select = (reps: number) => onSelect(Math.min(lastRep, Math.max(1, Math.round(reps))));
  return (
    <Chart
      label="Strength curve" spokenValue={spokenValue} domain={[1, lastRep]} padding={[20, 10]} isStepped
      ticks={[1, 3, 5, 8, 12].map(value => ({ value, label: String(value), isSelected: value === selected }))}
      best={points(curve.best)} ghost={points(curve.ghost)}
      room={(span, high) => Math.max(span * 0.12, high * 0.05, 1)}
      selected={selected} onScrub={select} onStep={direction => select(selected + direction)}
    />
  );
}
export function ZoneChart({ points, unit, zone, selected, spokenValue, onSelect }: {
  points: ZonePoint[]; unit: ErgUnit; zone: number; selected: number; spokenValue: string; onSelect: (duration: number) => void;
}) {
  const sign = hardnessSign(unit);
  return (
    <Chart
      label={`Zone ${zone} line`} spokenValue={spokenValue} domain={[0, axisEnd]} padding={[33, 19]}
      ticks={[0, 300, 600, 900, 1200].map(value => ({ value, label: clock(value) }))}
      best={points.map(p => ({ x: p.duration, y: p.intensity * sign }))}
      room={(span, high) => Math.max(span * 0.15, Math.abs(high) * 0.04, step(unit))}
      selected={selected}
      onScrub={value => {
        const { duration } = nearest(value, points, p => p.duration)!;
        if (duration !== selected) onSelect(duration);
      }}
      onStep={direction => {
        const next = points[points.findIndex(p => p.duration === selected) + direction];
        if (next) onSelect(next.duration);
      }}
    />
  );
}
