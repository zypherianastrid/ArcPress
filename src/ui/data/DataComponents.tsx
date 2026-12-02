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
  const totalHeight = items.length * itemHeight;
  const startIdx = Math.max(0, Math.floor(scrollTop / itemHeight) - overscan);
  const visibleCount = Math.ceil(height / itemHeight) + overscan * 2;
  const endIdx = Math.min(items.length, startIdx + visibleCount);

  const visibleSlice = items.slice(startIdx, endIdx);

  return (
    <ScrollArea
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
}

function flattenTree(
  nodes: TreeNodeData[],
  expandedSet: Set<string>,
  depth = 0
): FlatTreeRow[] {
  const out: FlatTreeRow[] = [];
  for (const node of nodes) {
    const hasChildren = Boolean(node.children && node.children.length > 0);
    const expanded = expandedSet.has(node.id);
    out.push({ node, depth, hasChildren, expanded });
    if (hasChildren && expanded && node.children) {
      out.push(...flattenTree(node.children, expandedSet, depth + 1));
    }
  }
  return out;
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
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      rowRefs.current[Math.min(flatRows.length - 1, idx + 1)]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      rowRefs.current[Math.max(0, idx - 1)]?.focus();
    } else if (e.key === 'ArrowRight' && row.hasChildren) {
      e.preventDefault();
      if (!row.expanded) toggleExpand(row.node.id);
      else rowRefs.current[Math.min(flatRows.length - 1, idx + 1)]?.focus();
    } else if (e.key === 'ArrowLeft' && row.hasChildren && row.expanded) {
      e.preventDefault();
      toggleExpand(row.node.id);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelect?.(row.node);
      if (row.hasChildren) toggleExpand(row.node.id);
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
  const flatRows = useMemo(() => flattenTree(nodes, expanded), [nodes, expanded]);

  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <Box role="tree" aria-label="Pohon virtual" data-testid={testId}>
      <VirtualList
        items={flatRows}
        itemHeight={rowHeight}
        height={height}
        getKey={(row) => row.node.id}
        selectedKey={selectedId ?? null}
        onSelect={(row) => {
          onSelect?.(row.node);
          if (row.hasChildren) toggleExpand(row.node.id);
        }}
        renderItem={(row) => (
          <Stack
            direction="row"
            align="center"
            gap="6px"
            style={{ width: '100%', paddingLeft: `${row.depth * 18}px` }}
          >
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
          </Stack>
        )}
      />
    </Box>
  );
}
