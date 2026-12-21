import { useEffect, useRef } from 'react';
import { render } from '@testing-library/react';
import type { ColumnConfig } from '@ant-design/plots';

// JSDOM has no plotting surface. Stub only the third-party renderer, keeping
// the real application adapter, registered events and query generation intact.
export const plots = new Map<
  HTMLElement,
  {
    config: ColumnConfig;
    handlers: Map<string, Set<(event: unknown) => void>>;
  }
>();

export function PlotHarness(config: ColumnConfig) {
  const root = useRef<HTMLDivElement>(null);
  const instance = useRef({ config, handlers: new Map<string, Set<(event: unknown) => void>>() });
  instance.current.config = config;
  useEffect(() => {
    const container = root.current!.closest<HTMLElement>('[role="img"]')!;
    const plot = instance.current;
    config.onReady?.({
      chart: {
        getCoordinate: () => undefined,
        getView: () => undefined,
        getScale: () => undefined,
        on: (event: string, handler: (event: unknown) => void) => {
          const handlers = plot.handlers.get(event) || new Set();
          handlers.add(handler);
          plot.handlers.set(event, handlers);
        },
      },
    });
    plots.set(container, plot);
    return () => {
      plots.delete(container);
    };
  }, []);
  return <div ref={root} />;
}

export function clickPlot(container: HTMLElement, index: number) {
  const plot = plots.get(container)!;
  plot.handlers
    .get('element:click')!
    .forEach((handler) => handler({ data: { data: plot.config.data[index] } }));
}

export function showPlotTooltip(root: HTMLElement, index: number) {
  const { config } = plots.get(root)!;
  const tooltip = config.tooltip as { title: string; items: ((datum: unknown) => unknown)[] };
  const data = config.data[index];
  return render(
    (config.interaction as any).tooltip.render(
      {},
      {
        title: data[tooltip.title],
        items: tooltip.items.map((item) => item(data)),
      },
    ),
  );
}
