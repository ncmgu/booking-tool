import { useState } from 'react';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ProjectCombobox, { isValidProjectDisplayName } from './ProjectCombobox';
import { renderWithClient } from '../test/utils';

const project = {
  id: 1,
  account_code: 'DLZH123456',
  customer_name: 'Example Customer',
  display_name: 'DLZH123456 - Example Customer',
  is_archived: false,
  created_at: '2026-07-22T08:00:00Z',
  last_used_at: '2026-07-22T08:00:00Z'
};

describe('ProjectCombobox', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows project suggestions and selects with Enter', async () => {
    const onChange = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify([project]), { status: 200, headers: { 'Content-Type': 'application/json' } })
      )
    );

    function Harness() {
      const [value, setValue] = useState('');
      return (
        <ProjectCombobox
          value={value}
          onChange={(next) => {
            setValue(next);
            onChange(next);
          }}
        />
      );
    }

    renderWithClient(<Harness />);
    const input = screen.getByLabelText('Project/account');
    await userEvent.click(input);
    await userEvent.type(input, 'DL');

    expect(await screen.findByRole('option', { name: 'DLZH123456 - Example Customer' })).toBeInTheDocument();
    await userEvent.keyboard('{Enter}');

    expect(onChange).toHaveBeenLastCalledWith('DLZH123456 - Example Customer');
    expect(input).toHaveValue('DLZH123456 - Example Customer');
  });

  it('accepts dashed numeric project account codes', () => {
    expect(isValidProjectDisplayName('DL25-00486 - Example Customer')).toBe(true);
    expect(isValidProjectDisplayName('DLZH123456 - Example Customer')).toBe(true);
  });

  it('removes a project suggestion with the hover delete control', async () => {
    let deleted = false;
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'DELETE') {
        deleted = true;
        return new Response(null, { status: 204 });
      }
      return new Response(JSON.stringify(deleted ? [] : [project]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    function Harness() {
      const [value, setValue] = useState('');
      return <ProjectCombobox value={value} onChange={setValue} />;
    }

    renderWithClient(<Harness />);
    const input = screen.getByLabelText('Project/account');
    await userEvent.click(input);
    await userEvent.type(input, 'DL');

    const option = await screen.findByRole('option', { name: 'DLZH123456 - Example Customer' });
    await userEvent.hover(option);
    await userEvent.click(screen.getByRole('button', { name: 'Remove DLZH123456 - Example Customer from project list' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/projects/1',
        expect.objectContaining({
          method: 'DELETE'
        })
      )
    );
    await waitFor(() =>
      expect(screen.queryByRole('option', { name: 'DLZH123456 - Example Customer' })).not.toBeInTheDocument()
    );
  });
});
