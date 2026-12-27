'use client';

import * as React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { EmptyState, Pagination, Spinner, Table, Tbody, Td, Th, Thead, Tr } from '@/components/ui';

export interface ColumnDef<T> {
  key: string;
  header: string;
  align?: 'left' | 'right' | 'center';
  sortable?: boolean;
  sortValue?: (row: T) => string | number | null | undefined;
  render: (row: T) => React.ReactNode;
  className?: string;
}

export interface DataTableProps<T> {
  data: T[];
  columns: ColumnDef<T>[];
  rowKey: (row: T) => string;
  loading?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  onRowClick?: (row: T) => void;
  rowClassName?: (row: T) => string;
  pageSize?: number;
  initialSort?: { key: string; dir: 'asc' | 'desc' };
}

export function DataTable<T>({
  data,
  columns,
  rowKey,
  loading = false,
  emptyTitle = 'Belum ada data',
  emptyDescription,
  emptyAction,
  onRowClick,
  rowClassName,
  pageSize: initialPageSize = 10,
  initialSort,
}: DataTableProps<T>) {
  const [sort, setSort] = React.useState<{ key: string; dir: 'asc' | 'desc' } | null>(
    initialSort ?? null
  );
  const [page, setPage] = React.useState(1);
  const [pageSize, setPageSize] = React.useState(initialPageSize);

  React.useEffect(() => {
    setPage(1);
  }, [data.length, sort?.key, sort?.dir, pageSize]);

  const sortedData = React.useMemo(() => {
    if (!sort) return data;
    const col = columns.find((c) => c.key === sort.key);
    if (!col?.sortValue) return data;
    const getVal = col.sortValue;

    return [...data].sort((a, b) => {
      const va = getVal(a);
      const vb = getVal(b);
      if (va === vb) return 0;
      if (va === null || va === undefined) return 1;
      if (vb === null || vb === undefined) return -1;
      if (typeof va === 'number' && typeof vb === 'number') {
        return sort.dir === 'asc' ? va - vb : vb - va;
      }
      return sort.dir === 'asc'
        ? String(va).localeCompare(String(vb), 'id')
        : String(vb).localeCompare(String(va), 'id');
    });
  }, [data, columns, sort]);

  const pagedData = React.useMemo(() => {
    const start = (page - 1) * pageSize;
    return sortedData.slice(start, start + pageSize);
  }, [sortedData, page, pageSize]);

  const toggleSort = (key: string) => {
    setSort((prev) => {
      if (!prev || prev.key !== key) return { key, dir: 'asc' };
      if (prev.dir === 'asc') return { key, dir: 'desc' };
      return null;
    });
  };

  if (loading) return <Spinner />;

  if (data.length === 0) {
    return (
      <div className="p-6">
        <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />
      </div>
    );
  }

  return (
    <div>
      <Table>
        <Thead>
          <Tr>
            {columns.map((col) => (
              <Th key={col.key} align={col.align} className={col.className}>
                {col.sortable && col.sortValue ? (
                  <button
                    type="button"
                    onClick={() => toggleSort(col.key)}
                    className={`inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer ${
                      col.align === 'right' ? 'justify-end text-right' : 'text-left'
                    }`}
                  >
                    <span>{col.header}</span>
                    {sort?.key === col.key ? (
                      sort.dir === 'asc' ? (
                        <ArrowUp className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                      ) : (
                        <ArrowDown className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                      )
                    ) : (
                      <ArrowUpDown className="h-3.5 w-3.5 shrink-0 opacity-40" />
                    )}
                  </button>
                ) : (
                  col.header
                )}
              </Th>
            ))}
          </Tr>
        </Thead>
        <Tbody>
          {pagedData.map((row) => (
            <Tr
              key={rowKey(row)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={rowClassName ? rowClassName(row) : ''}
            >
              {columns.map((col) => (
                <Td key={col.key} align={col.align} className={col.className}>
                  {col.render(row)}
                </Td>
              ))}
            </Tr>
          ))}
        </Tbody>
      </Table>
      <Pagination
        page={page}
        pageSize={pageSize}
        total={sortedData.length}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
      />
    </div>
  );
}
