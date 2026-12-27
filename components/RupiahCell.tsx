import { rupiah } from '@/lib/format';

export function RupiahCell({
  amount,
  className = '',
  highlightNegative = false,
  highlightPositive = false,
}: {
  amount: number | bigint | null | undefined;
  className?: string;
  highlightNegative?: boolean;
  highlightPositive?: boolean;
}) {
  const num = Number(amount ?? 0);
  const colorClass =
    highlightNegative && num < 0
      ? 'text-rose-600 font-semibold'
      : highlightPositive && num > 0
        ? 'text-emerald-700 font-semibold'
        : 'text-slate-900';

  return (
    <span className={`font-mono tabular-nums whitespace-nowrap ${colorClass} ${className}`}>
      {rupiah(amount)}
    </span>
  );
}
