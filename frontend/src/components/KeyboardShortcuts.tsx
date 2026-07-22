import { useEffect, useRef, useState } from 'react';

const shortcuts = [
  { keys: ['Option', 'Q'], action: 'Focus project field' },
  { keys: ['Option', 'T'], action: 'Start or stop timer' },
  { keys: ['Option', 'M'], action: 'Show completed-entry form' },
  { keys: ['Option', 'S'], action: 'Save completed entry or changes' },
  { keys: ['Option', 'A'], action: 'Select or clear today entries' },
  { keys: ['Option', 'E'], action: 'Export selected entries' },
  { keys: ['Option', 'D'], action: 'Delete selected entries' },
  { keys: ['Tab'], action: 'Accept rough-note autocomplete' }
];

export default function KeyboardShortcuts() {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    }

    function handlePointerDown(event: PointerEvent) {
      if (event.target instanceof Node && rootRef.current?.contains(event.target)) {
        return;
      }
      setIsOpen(false);
    }

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('pointerdown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [isOpen]);

  return (
    <div ref={rootRef} className="relative">
      <button
        className="button h-10 gap-2 px-3 text-xs"
        type="button"
        aria-expanded={isOpen}
        aria-controls="keyboard-shortcuts-popover"
        onClick={() => setIsOpen((open) => !open)}
      >
        Shortcuts
        <span className={`text-muted transition ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true">
          v
        </span>
      </button>
      {isOpen ? (
        <div
          id="keyboard-shortcuts-popover"
          className="absolute left-0 z-40 mt-2 w-[min(28rem,calc(100vw-2rem))] rounded-lg border border-line bg-elevated p-3 shadow-soft sm:left-auto sm:right-0"
        >
          <dl className="grid gap-2">
            {shortcuts.map((shortcut) => (
              <div key={shortcut.keys.join('-')} className="grid grid-cols-[8.5rem_1fr] items-center gap-3 text-xs text-muted">
                <dt className="flex items-center gap-1">
                  {shortcut.keys.map((key, index) => (
                    <span key={key} className="flex items-center gap-1">
                      {index > 0 ? <span className="text-muted">+</span> : null}
                      <kbd className="rounded border border-line bg-ink px-2 py-1 font-mono text-[11px] text-text">
                        {key}
                      </kbd>
                    </span>
                  ))}
                </dt>
                <dd className="min-w-0 leading-5">{shortcut.action}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}
    </div>
  );
}
