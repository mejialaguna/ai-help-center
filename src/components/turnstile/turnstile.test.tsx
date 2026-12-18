import { act, render } from '@testing-library/react';

import { Turnstile } from './turnstile';

const SCRIPT_SELECTOR =
  'script[src^="https://challenges.cloudflare.com/turnstile/"]';

function scriptTag(): HTMLScriptElement | null {
  return document.head.querySelector(SCRIPT_SELECTOR);
}

afterEach(() => {
  scriptTag()?.remove();
  delete window.turnstile;
});

describe('Turnstile', () => {
  it('renders nothing and loads no script without a site key', () => {
    const { container } = render(
      <Turnstile siteKey={undefined} onToken={jest.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();
    expect(scriptTag()).toBeNull();
  });

  it('loads the script, renders the widget and removes it on unmount', async () => {
    const onToken = jest.fn();
    const renderWidget = jest.fn(() => 'widget-1');
    const remove = jest.fn();
    const { container, unmount } = render(
      <Turnstile siteKey='site-key' onToken={onToken} />,
    );

    const script = scriptTag();
    expect(script).not.toBeNull();
    expect(script?.async).toBe(true);

    window.turnstile = { render: renderWidget, remove };
    await act(async () => {
      script?.onload?.(new Event('load'));
      await Promise.resolve();
    });

    expect(renderWidget).toHaveBeenCalledWith(container.firstChild, {
      sitekey: 'site-key',
      callback: onToken,
    });

    unmount();
    expect(remove).toHaveBeenCalledWith('widget-1');
  });

  it('reuses a script that is already loaded', async () => {
    const renderWidget = jest.fn(() => 'widget-2');
    window.turnstile = { render: renderWidget, remove: jest.fn() };
    const first = render(<Turnstile siteKey='site-key' onToken={jest.fn()} />);
    await act(async () => {
      scriptTag()?.onload?.(new Event('load'));
      await Promise.resolve();
    });
    first.unmount();
    renderWidget.mockClear();

    await act(async () => {
      render(<Turnstile siteKey='site-key' onToken={jest.fn()} />);
      await Promise.resolve();
    });
    expect(document.head.querySelectorAll(SCRIPT_SELECTOR)).toHaveLength(1);
    expect(renderWidget).toHaveBeenCalledTimes(1);
  });

  it('does not render the widget if it unmounts before the script loads', async () => {
    const renderWidget = jest.fn(() => 'widget-3');
    const { unmount } = render(
      <Turnstile siteKey='site-key' onToken={jest.fn()} />,
    );
    const script = scriptTag();
    unmount();
    window.turnstile = { render: renderWidget, remove: jest.fn() };
    await act(async () => {
      script?.onload?.(new Event('load'));
      await Promise.resolve();
    });
    expect(renderWidget).not.toHaveBeenCalled();
  });
});
