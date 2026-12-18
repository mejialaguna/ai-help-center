import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { RequestActions } from './request-actions';

const fetchMock = jest.fn();

function reply(status: number, body: unknown): Promise<Response> {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response);
}

beforeEach(() => {
  fetchMock.mockReset();
  global.fetch = fetchMock;
});

const REQUEST_ID = '3f1e2d4c-5b6a-4789-9abc-def012345678';

describe('RequestActions', () => {
  it('says the person was emailed after a deny', async () => {
    fetchMock.mockReturnValueOnce(
      reply(200, { ok: true, status: 'denied', emailed: true }),
    );
    render(<RequestActions id={REQUEST_ID} />);
    await userEvent.click(screen.getByRole('button', { name: 'Deny' }));
    expect(await screen.findByText('Denied. We emailed them.')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/admin/requests/${REQUEST_ID}`,
      expect.objectContaining({ body: JSON.stringify({ action: 'deny' }) }),
    );
  });

  it('says the person was not told when the email did not go out', async () => {
    fetchMock.mockReturnValueOnce(
      reply(200, { ok: true, status: 'denied', emailed: false }),
    );
    render(<RequestActions id={REQUEST_ID} />);
    await userEvent.click(screen.getByRole('button', { name: 'Deny' }));
    expect(
      await screen.findByText(
        'Denied. The email did not go out, so they were not told.',
      ),
    ).toBeTruthy();
  });
});
