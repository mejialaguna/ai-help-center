import { act, renderHook, waitFor } from '@testing-library/react';

import { announceAccountChange, useUsage } from './use-usage';

const fetchMock = jest.fn();

function reply(status: number, body: unknown): Promise<Response> {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response);
}

const visitor = {
  usage: {
    kind: 'visitor',
    limit: 5,
    used: 1,
    remaining: 4,
    budgetUsd: 1,
    spentUsd: 0.25,
    budgetRemainingUsd: 0.75,
  },
  user: null,
};
const signedIn = {
  usage: {
    kind: 'user',
    limit: 50,
    used: 0,
    remaining: 50,
    budgetUsd: 2,
    spentUsd: 0,
    budgetRemainingUsd: 2,
  },
  user: { username: 'reader42', role: 'user', mustChangePassword: false },
};

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock;
});

describe('useUsage', () => {
  it('loads the usage and the account from /api/usage', async () => {
    fetchMock.mockReturnValueOnce(reply(200, visitor));
    const { result } = renderHook(() => useUsage());
    await waitFor(() => expect(result.current.usage).toEqual(visitor.usage));
    expect(result.current.user).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith('/api/usage', { cache: 'no-store' });
  });

  it('loads again when the account changes', async () => {
    fetchMock
      .mockReturnValueOnce(reply(200, visitor))
      .mockReturnValueOnce(reply(200, signedIn));
    const { result } = renderHook(() => useUsage());
    await waitFor(() => expect(result.current.usage).toEqual(visitor.usage));

    act(() => announceAccountChange());
    await waitFor(() => expect(result.current.user).toEqual(signedIn.user));
    expect(result.current.usage).toEqual(signedIn.usage);
  });

  it('keeps null when the request fails', async () => {
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    const { result } = renderHook(() => useUsage());
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(result.current.usage).toBeNull();
    expect(result.current.user).toBeNull();
  });

  it('keeps the last value when a refresh gets an error status', async () => {
    fetchMock
      .mockReturnValueOnce(reply(200, visitor))
      .mockReturnValueOnce(reply(500, {}));
    const { result } = renderHook(() => useUsage());
    await waitFor(() => expect(result.current.usage).toEqual(visitor.usage));
    await act(() => result.current.refresh());
    expect(result.current.usage).toEqual(visitor.usage);
  });

  it('lets the caller set the usage', async () => {
    fetchMock.mockReturnValueOnce(reply(200, visitor));
    const { result } = renderHook(() => useUsage());
    await waitFor(() => expect(result.current.usage).not.toBeNull());
    const next = {
      kind: 'visitor' as const,
      limit: 5,
      used: 2,
      remaining: 3,
      budgetUsd: 1,
      spentUsd: 0.5,
      budgetRemainingUsd: 0.5,
    };
    act(() => result.current.setUsage(next));
    expect(result.current.usage).toEqual(next);
  });

  it('stops listening after unmount', async () => {
    fetchMock.mockReturnValueOnce(reply(200, visitor));
    const { result, unmount } = renderHook(() => useUsage());
    await waitFor(() => expect(result.current.usage).not.toBeNull());
    unmount();
    act(() => announceAccountChange());
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
