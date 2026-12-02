import React, { useMemo, useRef, useState } from 'react';
import { Box } from '@/ui/primitives/Box';
import { Text } from '@/ui/primitives/Text';
import { Icon } from '@/ui/primitives/Icon';
import { ScrollArea } from '@/ui/primitives/ScrollArea';
import './Data.css';

export type SortDirection = 'asc' | 'desc';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  width?: number;
  minWidth?: number;
  sortable?: boolean;
  sortValue?: (row: T) => string | number;
  render: (row: T) => React.ReactNode;
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  rows: T[];
  getRowKey: (row: T) => string;
  selectedKey?: string | null;
  onSelectRow?: (row: T) => void;
  onRowContextMenu?: (row: T, x: number, y: number) => void;
  height?: number;
  rowHeight?: number;
  'data-testid'?: string;
}

export function DataTable<T>({
  columns,
  rows,
  getRowKey,
  selectedKey,
  onSelectRow,
  onRowContextMenu,
  height = 280,
  rowHeight = 40,
  'data-testid': testId,
}: DataTableProps<T>) {
  const [colWidths, setColWidths] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = {};
    for (const col of columns) {
      if (col.width) initial[col.key] = col.width;
    }
    return initial;
  });

  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<SortDirection>('asc');
  const [scrollTop, setScrollTop] = useState(0);
  const dragState = useRef<{ key: string; startX: number; startW: number; minW: number } | null>(null);

  const sortedRows = useMemo(() => {
    if (!sortKey) return rows;
    const col = columns.find((c) => c.key === sortKey);
    if (!col || !col.sortValue) return rows;
    const getter = col.sortValue;
    return [...rows].sort((a, b) => {
      const av = getter(a);
      const bv = getter(b);
      let cmp = 0;
      if (typeof av === 'number' && typeof bv === 'number') {
        cmp = av - bv;
      } else {
        cmp = String(av).localeCompare(String(bv));
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [rows, columns, sortKey, sortDir]);

  const gridTemplateColumns = useMemo(
    () =>
      columns
        .map((c) => {
          const w = colWidths[c.key];
          return w ? `${w}px` : 'minmax(140px, 1fr)';
        })
        .join(' '),
    [columns, colWidths]
  );

  const toggleSort = (col: DataTableColumn<T>) => {
    if (!col.sortable) return;
    if (sortKey === col.key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(col.key);
      setSortDir('asc');
    }
  };

  const startResize = (col: DataTableColumn<T>, e: React.MouseEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const headerCell = (e.currentTarget.parentElement ?? e.currentTarget) as HTMLElement;
    const startW = colWidths[col.key] ?? headerCell.getBoundingClientRect().width;
    dragState.current = {
      key: col.key,
      startX: e.clientX,
      startW,
      minW: col.minWidth ?? 64,
    };

    const onMove = (moveEvent: MouseEvent) => {
      const state = dragState.current;
      if (!state) return;
      const nextW = Math.max(state.minW, Math.round(state.startW + (moveEvent.clientX - state.startX)));
      setColWidths((prev) => ({ ...prev, [state.key]: nextW }));
    };

    const onUp = () => {
      dragState.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const totalHeight = sortedRows.length * rowHeight;
  const overscan = 4;
  const startIdx = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const visibleCount = Math.ceil(height / rowHeight) + overscan * 2;
  const endIdx = Math.min(sortedRows.length, startIdx + visibleCount);
  const visibleRows = sortedRows.slice(startIdx, endIdx);

  return (
    <Box role="table" className="ap-table-card" data-testid={testId}>
      <Box role="row" className="ap-table-header" style={{ gridTemplateColumns }}>
        {columns.map((col, idx) => {
          const isSorted = sortKey === col.key;
          return (
            <Box
              key={col.key}
              role="columnheader"
              aria-sort={isSorted ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
              className="ap-table-th"
            >
              <Box
                role={col.sortable ? 'button' : undefined}
                tabIndex={col.sortable ? 0 : undefined}
                className={col.sortable ? 'ap-table-th-btn' : undefined}
                data-testid={testId ? `${testId}-col-${col.key}` : undefined}
                onClick={() => toggleSort(col)}
                onKeyDown={(e) => {
                  if (col.sortable && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    toggleSort(col);
                  }
                }}
              >
                <Text variant="caption" truncate style={{ color: 'inherit' }}>
                  {col.header}
                </Text>
                {isSorted ? (
                  <Icon name={sortDir === 'asc' ? 'sort-asc' : 'sort-desc'} size={12} />
                ) : null}
              </Box>
              {idx < columns.length - 1 ? (
                <Box
                  aria-hidden="true"
                  className="ap-table-col-resizer"
                  onMouseDown={(e) => startResize(col, e)}
                />
              ) : null}
            </Box>
          );
        })}
      </Box>

      <ScrollArea
        style={{ height: `${height}px` }}
        onScrollViewport={(top) => setScrollTop(top)}
      >
        <Box role="rowgroup" style={{ position: 'relative', height: `${totalHeight}px` }}>
          {visibleRows.map((row, offsetIdx) => {
            const index = startIdx + offsetIdx;
            const key = getRowKey(row);
            const selected = selectedKey === key;
            return (
              <Box
                key={key}
                role="row"
                tabIndex={0}
                aria-selected={selected}
                data-testid={testId ? `${testId}-row-${key}` : undefined}
                className="ap-table-row"
                style={{
                  gridTemplateColumns,
                  height: `${rowHeight}px`,
                  transform: `translateY(${index * rowHeight}px)`,
                }}
                onClick={() => onSelectRow?.(row)}
                onContextMenu={(e) => {
                  if (!onRowContextMenu) return;
                  e.preventDefault();
                  onSelectRow?.(row);
                  onRowContextMenu(row, e.clientX, e.clientY);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectRow?.(row);
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    const next = sortedRows[Math.min(sortedRows.length - 1, index + 1)];
                    if (next) onSelectRow?.(next);
                    (e.currentTarget.nextElementSibling as HTMLElement | null)?.focus();
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    const prev = sortedRows[Math.max(0, index - 1)];
                    if (prev) onSelectRow?.(prev);
                    (e.currentTarget.previousElementSibling as HTMLElement | null)?.focus();
                  }
                }}
              >
                {columns.map((col) => (
                  <Box key={col.key} role="cell" style={{ minWidth: 0, overflow: 'hidden' }}>
                    {col.render(row)}
                  </Box>
                ))}
              </Box>
            );
          })}
        </Box>
      </ScrollArea>
    </Box>
  );
}
