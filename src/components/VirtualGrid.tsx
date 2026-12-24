import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useWindowVirtualizer } from '@tanstack/react-virtual';

/**
 * Window-virtualized responsive grid: only the rows on screen (plus a small overscan) exist in the DOM,
 * so a 5,000 item library scrolls as smoothly as a 20 item one.
 */
export function VirtualGrid<T>({
  items,
  total,
  minColWidth,
  aspect,
  textHeight = 52,
  gap = 18,
  render,
  onNeedMore,
}: {
  items: (T | undefined)[];
  total: number;
  minColWidth: number;
  aspect: number; // height / width of the art
  textHeight?: number;
  gap?: number;
  render: (item: T | undefined, index: number) => ReactNode;
  onNeedMore?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [offset, setOffset] = useState(0);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setWidth(el.clientWidth);
      setOffset(el.getBoundingClientRect().top + window.scrollY);
    });
    ro.observe(el);
    ro.observe(document.body); // something above the grid grew: it moved without changing size
    return () => ro.disconnect();
  }, []);

  // phones get three columns, like the real apps' library grids
  const minW = width && width < 560 ? Math.min(minColWidth, (width - gap * 2) / 3) : minColWidth;
  const cols = width && width < 560 ? 3 : Math.max(2, Math.floor((width + gap) / (minW + gap)));
  const colW = width ? (width - gap * (cols - 1)) / cols : minW;
  const rowH = colW * aspect + textHeight + gap;
  const rows = Math.ceil(total / cols);

  const v = useWindowVirtualizer({ count: rows, estimateSize: () => rowH, overscan: 3, scrollMargin: offset });
  const vItems = v.getVirtualItems();
  const lastRow = vItems[vItems.length - 1]?.index ?? 0;
  const lastNeeded = Math.min(total, (lastRow + 4) * cols);
  if (onNeedMore && lastNeeded > items.length && items.length < total) queueMicrotask(onNeedMore);

  // re-measure when column width changes
  useLayoutEffect(() => {
    v.measure();
  }, [rowH, v]);

  return (
    <div ref={ref} className="vgrid" style={{ height: rows * rowH }}>
      {width > 0 &&
        vItems.map((r) => (
          <div
            key={r.key}
            className="vgrid__row"
            style={{ transform: `translateY(${r.start - offset}px)`, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap, height: rowH - gap }}
          >
            {Array.from({ length: cols }, (_, c) => {
              const i = r.index * cols + c;
              if (i >= total) return <div key={c} />;
              return <div key={c}>{render(items[i], i)}</div>;
            })}
          </div>
        ))}
    </div>
  );
}
