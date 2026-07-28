import { useState } from 'react';

interface SystemPromptPanelProps {
  value: string;
  hasChanges: boolean;
  isCustom: boolean;
  isSaving: boolean;
  saveError: string | null;
  onChange: (value: string) => void;
  onSave: () => Promise<boolean>;
  onReset: () => void;
}

export default function SystemPromptPanel({
  value,
  hasChanges,
  isCustom,
  isSaving,
  saveError,
  onChange,
  onSave,
  onReset
}: SystemPromptPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const statusLabel = hasChanges
    ? 'Unsaved prompt changes'
    : isCustom
      ? 'Custom instruction active'
      : 'Default instruction active';

  async function handleSave() {
    if (await onSave()) {
      setExpanded(false);
    }
  }

  return (
    <div className="relative">
      <button
        className="button bg-surface"
        type="button"
        aria-expanded={expanded}
        aria-haspopup="dialog"
        aria-controls="system-prompt-dialog"
        onClick={() => setExpanded((visible) => !visible)}
      >
        Prompt
      </button>

      {expanded ? (
        <div
          className="fixed inset-0 z-40 flex items-start justify-center bg-ink/70 px-4 py-6 sm:items-center"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setExpanded(false);
            }
          }}
        >
          <section
            id="system-prompt-dialog"
            aria-labelledby="system-prompt-heading"
            aria-modal="true"
            className="panel flex max-h-[calc(100vh-3rem)] w-full max-w-4xl flex-col p-4 shadow-soft"
            role="dialog"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 id="system-prompt-heading" className="text-sm font-semibold text-text">
                  Booking prompt
                </h2>
                <p className="mt-1 text-xs text-muted">{statusLabel}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  className="button button-primary"
                  type="button"
                  disabled={!hasChanges || isSaving}
                  onClick={() => void handleSave()}
                >
                  {isSaving ? 'Saving...' : 'Save prompt'}
                </button>
                <button className="button" type="button" disabled={(!isCustom && !hasChanges) || isSaving} onClick={onReset}>
                  Reset
                </button>
                <button className="button" type="button" onClick={() => setExpanded(false)}>
                  Close
                </button>
              </div>
            </div>

            <div className="mt-4 min-h-0 flex-1">
              <label className="label" htmlFor="system-prompt">
                System prompt
              </label>
              <textarea
                id="system-prompt"
                className="field mt-1 min-h-[24rem] resize-y font-mono text-xs leading-5"
                value={value}
                rows={20}
                spellCheck={false}
                onChange={(event) => onChange(event.target.value)}
              />
              {saveError ? <p className="mt-2 text-xs text-danger">{saveError}</p> : null}
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
