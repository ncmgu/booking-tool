import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import SystemPromptPanel from './SystemPromptPanel';

describe('SystemPromptPanel', () => {
  it('edits and closes the booking prompt after a successful save', async () => {
    const onChange = vi.fn();
    const onSave = vi.fn(async () => true);
    const onReset = vi.fn();
    const { rerender } = render(
      <SystemPromptPanel
        value={'Default prompt\nwith all rules'}
        hasChanges={false}
        isCustom={false}
        isSaving={false}
        saveError={null}
        onChange={onChange}
        onSave={onSave}
        onReset={onReset}
      />
    );

    await userEvent.click(screen.getByRole('button', { name: 'Prompt' }));
    expect(screen.getByLabelText('System prompt')).toHaveValue('Default prompt\nwith all rules');

    fireEvent.change(screen.getByLabelText('System prompt'), { target: { value: 'Custom prompt' } });

    expect(onChange).toHaveBeenLastCalledWith('Custom prompt');
    expect(screen.getByRole('button', { name: 'Reset' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save prompt' })).toBeDisabled();

    rerender(
      <SystemPromptPanel
        value="Custom prompt"
        hasChanges={true}
        isCustom={false}
        isSaving={false}
        saveError={null}
        onChange={onChange}
        onSave={onSave}
        onReset={onReset}
      />
    );

    await userEvent.click(screen.getByRole('button', { name: 'Save prompt' }));

    expect(onSave).toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Booking prompt' })).not.toBeInTheDocument();
  });

  it('keeps the booking prompt open when saving fails', async () => {
    const onSave = vi.fn(async () => false);
    render(
      <SystemPromptPanel
        value="Custom prompt"
        hasChanges={true}
        isCustom={false}
        isSaving={false}
        saveError="Could not save."
        onChange={vi.fn()}
        onSave={onSave}
        onReset={vi.fn()}
      />
    );

    await userEvent.click(screen.getByRole('button', { name: 'Prompt' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save prompt' }));

    expect(onSave).toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Booking prompt' })).toBeInTheDocument();
    expect(screen.getByText('Could not save.')).toBeInTheDocument();
  });

  it('resets a custom booking prompt', async () => {
    const onReset = vi.fn();
    render(
      <SystemPromptPanel
        value="Custom prompt"
        hasChanges={false}
        isCustom={true}
        isSaving={false}
        saveError={null}
        onChange={vi.fn()}
        onSave={vi.fn(async () => true)}
        onReset={onReset}
      />
    );

    await userEvent.click(screen.getByRole('button', { name: 'Prompt' }));
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));

    expect(onReset).toHaveBeenCalled();
  });
});
