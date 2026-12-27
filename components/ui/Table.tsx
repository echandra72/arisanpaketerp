import * as React from 'react';

export function Table({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`w-full overflow-x-auto ${className}`}>
      <table className="w-full border-collapse text-left text-xs">{children}</table>
    </div>
  );
}

export function Thead({ children }: { children: React.ReactNode }) {
  return (
    <thead className="border-b border-slate-200/80 bg-slate-50/90 text-[11px] font-semibold text-slate-600">
      {children}
    </thead>
  );
}

export function Tbody({ children }: { children: React.ReactNode }) {
  return <tbody className="divide-y divide-slate-100 bg-white">{children}</tbody>;
}

export function Tr({
  children,
  className = '',
  onClick,
}: {
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
}) {
  return (
    <tr
      onClick={onClick}
      className={`${onClick ? 'cursor-pointer hover:bg-blue-50/40' : 'hover:bg-slate-50/70'} transition-colors ${className}`}
    >
      {children}
    </tr>
  );
}

export function Th({
  children,
  className = '',
  align = 'left',
}: {
  children?: React.ReactNode;
  className?: string;
  align?: 'left' | 'right' | 'center';
}) {
  const alignClass =
    align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left';
  return (
    <th className={`px-2.5 py-2.5 font-semibold leading-tight align-middle ${alignClass} ${className}`}>
      {children}
    </th>
  );
}

export function Td({
  children,
  className = '',
  align = 'left',
  colSpan,
  onClick,
}: {
  children?: React.ReactNode;
  className?: string;
  align?: 'left' | 'right' | 'center';
  colSpan?: number;
  onClick?: React.MouseEventHandler<HTMLTableCellElement>;
}) {
  const alignClass =
    align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left';
  return (
    <td
      colSpan={colSpan}
      onClick={onClick}
      className={`px-2.5 py-2.5 text-xs text-slate-700 align-middle ${alignClass} ${className}`}
    >
      {children}
    </td>
  );
}
