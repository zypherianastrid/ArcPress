import React, { useMemo, useRef, useState } from 'react';
import { Box } from '@/ui/primitives/Box';
import { Stack } from '@/ui/primitives/Stack';
import { Text } from '@/ui/primitives/Text';
import { Icon } from '@/ui/primitives/Icon';
import { ScrollArea } from '@/ui/primitives/ScrollArea';
import './Data.css';

/* ---------------- Breadcrumb ---------------- */

export interface BreadcrumbSegment {
  id: string;
  label: string;
}

export interface BreadcrumbProps {
  segments: BreadcrumbSegment[];
  onNavigate?: (segment: BreadcrumbSegment, index: number) => void;
  'data-testid'?: string;
}

export function Breadcrumb({ segments, onNavigate, 'data-testid': testId }: BreadcrumbProps) {
  return (
    <Box as="nav" aria-label="Jejak lokasi" className="ap-breadcrumb" data-testid={testId}>
      {segments.map((seg, idx) => {
        const isLast = idx === segments.length - 1;
        return (
          <React.Fragment key={seg.id}>
            <Box
              role={isLast ? undefined : 'button'}
              tabIndex={isLast ? -1 : 0}
              aria-current={isLast ? 'page' : undefined}
              className="ap-breadcrumb-item"
              onClick={() => {
                if (!isLast) onNavigate?.(seg, idx);
              }}
              onKeyDown={(e) => {
                if (isLast) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onNavigate?.(seg, idx);
                }
              }}
            >
              <Text variant="caption" style={{ color: 'inherit', fontWeight: 'inherit' }}>
                {seg.label}
              </Text>
            </Box>
            {!isLast ? (
              <Icon name="chevron-right" size={14} style={{ color: 'var(--text-muted)' }} />
            ) : null}
          </React.Fragment>
        );
      })}
    </Box>
  );
}

/* ---------------- VirtualList ---------------- */

export interface VirtualListProps<T> {
  items: T[];
  itemHeight?: number;
  height?: number;
  overscan?: number;
  getKey: (item: T, index: number) => string;
  renderItem: (item: T, index: number, selected: boolean) => React.ReactNode;
  selectedKey?: string | null;
  onSelect?: (item: T, index: number) => void;
  'data-testid'?: string;
}

// [OPTIMASI-13] Shared virtual scroll-into-view + DOM focus helper after virtualized slice updates
function scrollVirtualIndexIntoView(
  viewport: HTMLElement | null,
  targetIdx: number,
  itemHeight: number,
  setScrollTop: (top: number) => void,
  attrName = 'data-virtual-index'
) {
  if (viewport) {
    const rowTop = targetIdx * itemHeight;
    const rowBottom = rowTop + itemHeight;
    const viewHeight = viewport.clientHeight || 240;
    if (rowTop < viewport.scrollTop) {
      viewport.scrollTop = rowTop;
      setScrollTop(rowTop);
    } else if (rowBottom > viewport.scrollTop + viewHeight) {
      const nextTop = Math.max(0, rowBottom - viewHeight);
      viewport.scrollTop = nextTop;
      setScrollTop(nextTop);
    }
  }
  window.requestAnimationFrame(() => {
    const el = viewport?.querySelector(`[${attrName}="${targetIdx}"]`) as HTMLElement | null;
    el?.focus();
  });
}

export function VirtualList<T>({
  items,
  itemHeight = 40,
  height = 240,
  overscan = 4,
  getKey,
  renderItem,
  selectedKey,
  onSelect,
  'data-testid': testId,
}: VirtualListProps<T>) {
  const [scrollTop, setScrollTop] = useState(0);
  const viewportRef = useRef<HTMLElement | null>(null);
  const totalHeight = items.length * itemHeight;
  const startIdx = Math.max(0, Math.floor(scrollTop / itemHeight) - overscan);
  const visibleCount = Math.ceil(height / itemHeight) + overscan * 2;
  const endIdx = Math.min(items.length, startIdx + visibleCount);

  const visibleSlice = items.slice(startIdx, endIdx);

  const focusAndSelectIndex = (targetIdx: number) => {
    if (items.length === 0) return;
    const clamped = Math.max(0, Math.min(items.length - 1, targetIdx));
    const item = items[clamped];
    if (item) onSelect?.(item, clamped);
    scrollVirtualIndexIntoView(viewportRef.current, clamped, itemHeight, setScrollTop);
  };

  return (
    <ScrollArea
      viewportRef={viewportRef}
      style={{ height: `${height}px` }}
      onScrollViewport={(top) => setScrollTop(top)}
      data-testid={testId}
    >
      <Box
        role="listbox"
        style={{
          position: 'relative',
          height: `${totalHeight}px`,
          width: '100%',
        }}
      >
        {visibleSlice.map((item, offsetIdx) => {
          const index = startIdx + offsetIdx;
          const key = getKey(item, index);
          const selected = selectedKey === key;
          return (
            <Box
              key={key}
              role="option"
              tabIndex={0}
              aria-selected={selected}
              data-virtual-index={index}
              className="ap-virtuallist-row"
              style={{
                height: `${itemHeight}px`,
                transform: `translateY(${index * itemHeight}px)`,
              }}
              onClick={() => onSelect?.(item, index)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelect?.(item, index);
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  focusAndSelectIndex(index + 1);
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  focusAndSelectIndex(index - 1);
                } else if (e.key === 'Home') {
                  e.preventDefault();
                  focusAndSelectIndex(0);
                } else if (e.key === 'End') {
                  e.preventDefault();
                  focusAndSelectIndex(items.length - 1);
                }
              }}
            >
              {renderItem(item, index, selected)}
            </Box>
          );
        })}
      </Box>
    </ScrollArea>
  );
}

/* ---------------- TreeView & VirtualTree ---------------- */

export interface TreeNodeData {
  id: string;
  label: string;
  isFolder?: boolean;
  meta?: string;
  children?: TreeNodeData[];
}

export interface TreeViewProps {
  nodes: TreeNodeData[];
  selectedId?: string | null;
  onSelect?: (node: TreeNodeData) => void;
  defaultExpandedIds?: string[];
  'data-testid'?: string;
}

interface FlatTreeRow {
  node: TreeNodeData;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
  parentId: string | null;
}

function flattenTree(
  nodes: TreeNodeData[],
  expandedSet: Set<string>,
  depth = 0,
  parentId: string | null = null
): FlatTreeRow[] {
  const out: FlatTreeRow[] = [];
  for (const node of nodes) {
    const hasChildren = Boolean(node.children && node.children.length > 0);
    const expanded = expandedSet.has(node.id);
    out.push({ node, depth, hasChildren, expanded, parentId });
    if (hasChildren && expanded && node.children) {
      out.push(...flattenTree(node.children, expandedSet, depth + 1, node.id));
    }
  }
  return out;
}

function renderTreeRowInner(row: FlatTreeRow) {
  return (
    <>
      {row.hasChildren ? (
        <Icon
          name="chevron-right"
          size={14}
          className="ap-tree-chevron"
          data-expanded={row.expanded ? 'true' : 'false'}
          style={{ color: 'var(--text-muted)' }}
        />
      ) : (
        <Box style={{ width: '14px', flex: 'none' }} />
      )}
      <Icon
        name={row.node.isFolder || row.hasChildren ? 'folder' : 'file'}
        size={16}
        style={{ color: row.node.isFolder || row.hasChildren ? 'var(--accent)' : 'var(--text-muted)' }}
      />
      <Text truncate style={{ flex: 1 }}>
        {row.node.label}
      </Text>
      {row.node.meta ? (
        <Text variant="caption" tone="muted">
          {row.node.meta}
        </Text>
      ) : null}
    </>
  );
}

// [OPTIMASI-13] Shared keyboard state transition for both regular TreeView and VirtualTree
function computeTreeKeyNavigation(
  flatRows: FlatTreeRow[],
  idx: number,
  row: FlatTreeRow,
  key: string,
  toggleExpand: (id: string) => void,
  onSelect?: (node: TreeNodeData) => void
): { handled: boolean; focusIndex?: number } {
  if (key === 'ArrowDown') {
    return { handled: true, focusIndex: Math.min(flatRows.length - 1, idx + 1) };
  }
  if (key === 'ArrowUp') {
    return { handled: true, focusIndex: Math.max(0, idx - 1) };
  }
  if (key === 'Home') {
    return { handled: true, focusIndex: 0 };
  }
  if (key === 'End') {
    return { handled: true, focusIndex: Math.max(0, flatRows.length - 1) };
  }
  if (key === 'ArrowRight' && row.hasChildren) {
    if (!row.expanded) {
      toggleExpand(row.node.id);
      return { handled: true };
    }
    return { handled: true, focusIndex: Math.min(flatRows.length - 1, idx + 1) };
  }
  if (key === 'ArrowLeft') {
    if (row.hasChildren && row.expanded) {
      toggleExpand(row.node.id);
      return { handled: true };
    }
    if (row.parentId) {
      const parentIdx = flatRows.findIndex((r) => r.node.id === row.parentId);
      if (parentIdx >= 0) return { handled: true, focusIndex: parentIdx };
    }
    return { handled: false };
  }
  if (key === 'Enter' || key === ' ') {
    onSelect?.(row.node);
    if (row.hasChildren) toggleExpand(row.node.id);
    return { handled: true };
  }
  return { handled: false };
}

export function TreeView({
  nodes,
  selectedId,
  onSelect,
  defaultExpandedIds = [],
  'data-testid': testId,
}: TreeViewProps) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(defaultExpandedIds));
  const rowRefs = useRef<Array<HTMLElement | null>>([]);

  const flatRows = useMemo(() => flattenTree(nodes, expanded), [nodes, expanded]);

  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleKeyDown = (idx: number, row: FlatTreeRow, e: React.KeyboardEvent<HTMLElement>) => {
    const res = computeTreeKeyNavigation(flatRows, idx, row, e.key, toggleExpand, onSelect);
    if (!res.handled) return;
    e.preventDefault();
    if (res.focusIndex !== undefined) {
      rowRefs.current[res.focusIndex]?.focus();
    }
  };

  return (
    <Box role="tree" aria-label="Struktur folder" data-testid={testId}>
      <Stack gap="2px">
        {flatRows.map((row, idx) => (
          <Box
            key={row.node.id}
            ref={(el) => {
              rowRefs.current[idx] = el;
            }}
            role="treeitem"
            tabIndex={0}
            aria-level={row.depth + 1}
            aria-expanded={row.hasChildren ? row.expanded : undefined}
            aria-selected={selectedId === row.node.id}
            data-testid={testId ? `${testId}-node-${row.node.id}` : undefined}
            className="ap-tree-item"
            style={{ paddingLeft: `${10 + row.depth * 18}px` }}
            onClick={() => {
              onSelect?.(row.node);
              if (row.hasChildren) toggleExpand(row.node.id);
            }}
            onKeyDown={(e) => handleKeyDown(idx, row, e)}
          >
            {renderTreeRowInner(row)}
          </Box>
        ))}
      </Stack>
    </Box>
  );
}

export interface VirtualTreeProps extends TreeViewProps {
  height?: number;
  rowHeight?: number;
}

export function VirtualTree({
  nodes,
  selectedId,
  onSelect,
  defaultExpandedIds = [],
  height = 240,
  rowHeight = 34,
  'data-testid': testId,
}: VirtualTreeProps) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(defaultExpandedIds));
  const [scrollTop, setScrollTop] = useState(0);
  const viewportRef = useRef<HTMLElement | null>(null);
  const flatRows = useMemo(() => flattenTree(nodes, expanded), [nodes, expanded]);

  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const overscan = 4;
  const totalHeight = flatRows.length * rowHeight;
  const startIdx = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const visibleCount = Math.ceil(height / rowHeight) + overscan * 2;
  const endIdx = Math.min(flatRows.length, startIdx + visibleCount);
  const visibleSlice = flatRows.slice(startIdx, endIdx);

  return (
    <Box role="tree" aria-label="Pohon virtual" data-testid={testId}>
      <ScrollArea
        viewportRef={viewportRef}
        style={{ height: `${height}px` }}
        onScrollViewport={(top) => setScrollTop(top)}
      >
        <Box style={{ position: 'relative', height: `${totalHeight}px`, width: '100%' }}>
          {visibleSlice.map((row, offsetIdx) => {
            const index = startIdx + offsetIdx;
            const selected = selectedId === row.node.id;
            return (
              <Box
                key={row.node.id}
                role="treeitem"
                tabIndex={0}
                aria-level={row.depth + 1}
                aria-expanded={row.hasChildren ? row.expanded : undefined}
                aria-selected={selected}
                data-virtual-index={index}
                data-testid={testId ? `${testId}-node-${row.node.id}` : undefined}
                className="ap-virtuallist-row ap-tree-item"
                style={{
                  height: `${rowHeight}px`,
                  paddingLeft: `${10 + row.depth * 18}px`,
                  transform: `translateY(${index * rowHeight}px)`,
                }}
                onClick={() => {
                  onSelect?.(row.node);
                  if (row.hasChildren) toggleExpand(row.node.id);
                }}
                onKeyDown={(e) => {
                  const res = computeTreeKeyNavigation(
                    flatRows,
                    index,
                    row,
                    e.key,
                    toggleExpand,
                    onSelect
                  );
                  if (!res.handled) return;
                  e.preventDefault();
                  if (res.focusIndex !== undefined) {
                    const targetRow = flatRows[res.focusIndex];
                    if (targetRow) onSelect?.(targetRow.node);
                    scrollVirtualIndexIntoView(
                      viewportRef.current,
                      res.focusIndex,
                      rowHeight,
                      setScrollTop
                    );
                  }
                }}
              >
                {renderTreeRowInner(row)}
              </Box>
            );
          })}
        </Box>
      </ScrollArea>
    </Box>
  );
}
