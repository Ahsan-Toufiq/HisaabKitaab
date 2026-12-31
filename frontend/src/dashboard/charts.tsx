import { useEffect, useId, useRef, useState } from 'react';
import { amount, monthName } from './report';

export type Trend = { month: string; charges: number; paid: number };
export function TrendChart({ points }: { points: Trend[] }) {
  const plot = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(700);
  const [selected, select] = useState('');
  useEffect(() => {
    const element = plot.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.round(entry.contentRect.width))));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const match = points.findIndex(point => point.month === selected);
  const index = match < 0 ? points.length - 1 : match;
  const point = points[index];
  const label = useId(),
    height = 220,
    left = width < 450 ? 36 : 50,
    top = 12,
    bottom = 31;
  const high = Math.max(100, ...points.flatMap((p) => [p.charges, p.paid]));
  const low = Math.min(0, ...points.map((p) => p.charges));
  const y = (v: number) => top + ((high - v) / (high - low)) * (height - top - bottom);
  const step = (width - left - 8) / Math.max(points.length, 1),
    bar = Math.min(19, step * 0.32);
  const axis = (v: number) =>
    new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(v / 100);
  return (
    <div ref={plot} className="collection-explorer">
    {point && <div className="collection-readout">
      <div><small>Statement month</small><strong>{monthName(point.month)}</strong></div>
      <div><small>Billed · PKR</small><strong>{amount(point.charges)}</strong></div>
      <div><small>Received · PKR</small><strong>{amount(point.paid)}</strong></div>
    </div>}
    <svg className="ins-trend" viewBox={`0 0 ${width} ${height}`} role="img" aria-labelledby={label}>
      <title id={label}>Monthly billed charges and payments received in PKR</title>
      {[high, high / 2, 0, ...(low < 0 ? [low] : [])].map((v, i) => (
        <g key={i}>
          <line
            x1={left}
            x2={width - 8}
            y1={y(v)}
            y2={y(v)}
            stroke="var(--rule)"
            strokeDasharray={v ? '3 4' : undefined}
          />
          <text x={left - 8} y={y(v) + 4} textAnchor="end">
            {axis(v)}
          </text>
        </g>
      ))}
      {points.map((p, i) => {
        const x = left + step * (i + 0.5);
        return (
          <g key={p.month} onPointerEnter={event=>{if(event.pointerType==='mouse')select(p.month)}} onClick={()=>select(p.month)}>
            <rect className="collection-column" x={x-step/2} y={top} width={step} height={height-top}
              fill={i===index?'#eaf0f4':'transparent'}/>
            <title>
              {monthName(p.month)} · Billed {amount(p.charges)} · Received {amount(p.paid)} PKR
            </title>
            {[p.charges, p.paid].map((v, j) => (
              <rect
                key={j}
                x={x + (j ? 1 : -bar - 1)}
                y={Math.min(y(0), y(v))}
                width={bar}
                height={Math.abs(y(v) - y(0))}
                rx="2"
                fill={j ? 'var(--chart-brass)' : 'var(--chart-navy)'}
              />
            ))}
            <text x={x} y={height - 8} textAnchor="middle">
              {step < 32 && i % 2 ? '' : monthName(p.month).split(' ')[0].slice(0,3)}
            </text>
          </g>
        );
      })}
    </svg>
    {points.length > 1 && <label className="collection-scrubber">
      <span>Explore months</span><input type="range" min="0" max={points.length-1}
        value={index} aria-label="Explore billing and collections by month"
        aria-valuetext={monthName(point.month)+', billed '+amount(point.charges)+' PKR, received '+amount(point.paid)+' PKR'}
        onChange={e=>select(points[Number(e.target.value)].month)}/>
    </label>}
    </div>
  );
}
export function Distribution({ items }: { items: { label: string; value: number; color: string }[] }) {
  const total = items.reduce((s, x) => s + x.value, 0);
  return (
    <div className="ins-mix">
      <svg aria-hidden="true" width="100%" height="12" viewBox="0 0 100 10" preserveAspectRatio="none">
        {items.map((item, i) => (
          <rect
            key={item.label}
            x={total ? (100 * items.slice(0, i).reduce((s, x) => s + x.value, 0)) / total : 0}
            y="0"
            width={total ? (100 * item.value) / total : 0}
            height="10"
            fill={item.color}
          />
        ))}
      </svg>
      {items.map((item) => (
        <div className="ins-keyrow" key={item.label}>
          <span>
            <svg width="10" height="10" aria-hidden="true">
              <circle cx="5" cy="5" r="5" fill={item.color} />
            </svg>
            {item.label}
          </span>
          <b>{amount(item.value)}</b>
        </div>
      ))}
    </div>
  );
}

export function BalanceChart({
  points,
}: {
  points: { month: string; outstanding: number; credit: number }[];
}) {
  const title = useId(),
    high = Math.max(100, ...points.map((p) => Math.max(p.outstanding, p.credit)));
  const x = (i: number) => (points.length === 1 ? 325 : 54 + i * (576 / Math.max(1, points.length - 1)));
  const y = (v: number) => 89 - (v / high) * 64;
  return (
    <svg className="ins-trend" viewBox="0 0 655 190" role="img" aria-labelledby={title}>
      <title id={title}>Amount Due by statement month for owing and overpaid accounts, in PKR</title>
      {[-high, 0, high].map((v) => (
        <g key={v}>
          <text x="45" y={y(v) + 4} textAnchor="end">
            {new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(v / 100)}
          </text>
          <line x1="54" x2="630" y1={y(v)} y2={y(v)} stroke="var(--rule)" strokeDasharray="3 4" />
        </g>
      ))}
      {(['outstanding', 'credit'] as const).map((key, k) => (
        <g key={key}>
          <polyline
            points={points.map((p, i) => x(i) + ',' + y(k ? -p[key] : p[key])).join(' ')}
            fill="none"
            stroke={k ? 'var(--chart-brass)' : 'var(--chart-navy)'}
            strokeWidth="3"
          />
          {points.map((p, i) => (
            <circle key={p.month} cx={x(i)} cy={y(k ? -p[key] : p[key])} r="3.5" fill={k ? 'var(--chart-brass)' : 'var(--chart-navy)'}>
              <title>
                {monthName(p.month)} · {k ? 'Overpaid' : 'Owing'} {amount(k ? -p[key] : p[key])} PKR
              </title>
            </circle>
          ))}
        </g>
      ))}
      {points.map((p, i) => (
        <text key={p.month} x={x(i)} y="178" textAnchor="middle">
          {monthName(p.month).split(' ')[0]}
        </text>
      ))}
    </svg>
  );
}
