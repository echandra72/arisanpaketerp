'use client';

import { MessageCircle } from 'lucide-react';
import { buildWaReminderLink, type WaReminderParams } from '@/lib/wa';

export function WaReminderButton({
  params,
  label = 'Kirim WA',
  size = 'sm',
  variant = 'outline',
  className = '',
}: {
  params: WaReminderParams;
  label?: string;
  size?: 'sm' | 'md';
  variant?: 'solid' | 'outline';
  className?: string;
}) {
  const href = buildWaReminderLink(params);
  const sizeClass =
    size === 'sm'
      ? 'h-9 px-3 text-xs gap-1.5 rounded-xl'
      : 'h-10 px-4 text-sm gap-2 rounded-xl';
  const variantClass =
    variant === 'solid'
      ? 'bg-emerald-600 text-white hover:bg-emerald-700 active:bg-emerald-800'
      : 'border border-emerald-500 bg-white text-emerald-700 hover:bg-emerald-50 active:bg-emerald-100';

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex items-center justify-center font-semibold transition-colors whitespace-nowrap ${variantClass} ${sizeClass} ${className}`}
    >
      <MessageCircle className="h-4 w-4 shrink-0" />
      <span>{label}</span>
    </a>
  );
}
