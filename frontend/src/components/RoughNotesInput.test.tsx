import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import RoughNotesInput from './RoughNotesInput';

describe('RoughNotesInput', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('accepts a rough-note autocomplete suggestion with Tab', async () => {
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callback(0);
      return 0;
    });

    function Harness() {
      const [value, setValue] = useState('');
      return <RoughNotesInput value={value} onChange={setValue} suggestions={['GPU-as-a-Service']} />;
    }

    render(<Harness />);
    const roughNotes = screen.getByLabelText('Rough notes');

    await userEvent.type(roughNotes, 'GPU-');

    expect(screen.getByText('as-a-Service')).toBeInTheDocument();

    await userEvent.keyboard('{Tab}');

    expect(roughNotes).toHaveValue('GPU-as-a-Service');
  });
});
