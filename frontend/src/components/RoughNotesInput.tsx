import { useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, RefObject } from 'react';

interface RoughNotesInputProps {
  value: string;
  onChange: (value: string) => void;
  inputRef?: RefObject<HTMLTextAreaElement>;
  onSubmitShortcut?: () => void;
  suggestions?: string[];
  label?: string;
  inputId?: string;
  placeholder?: string;
}

interface Completion {
  candidate: string;
  startIndex: number;
  endIndex: number;
}

function getWordCompletion(value: string, cursorIndex: number, suggestions: string[]): Completion | null {
  if (cursorIndex !== value.length) {
    return null;
  }

  const beforeCursor = value.slice(0, cursorIndex);
  const wordMatch = beforeCursor.match(/(?:^|[\s([{"'`])([A-Za-z0-9][A-Za-z0-9+/#:._-]{1,})$/);
  const fullPrefix = beforeCursor.trimStart();
  const fullPrefixStart = beforeCursor.length - fullPrefix.length;

  const prefixes = [
    fullPrefix.length >= 2 && fullPrefixStart === 0
      ? { value: fullPrefix, startIndex: fullPrefixStart, endIndex: cursorIndex }
      : null,
    wordMatch
      ? {
          value: wordMatch[1],
          startIndex: cursorIndex - wordMatch[1].length,
          endIndex: cursorIndex
        }
      : null
  ].filter((prefix): prefix is { value: string; startIndex: number; endIndex: number } => Boolean(prefix));

  for (const prefix of prefixes) {
    const match = suggestions.find(
      (suggestion) =>
        suggestion.length > prefix.value.length &&
        suggestion.toLowerCase().startsWith(prefix.value.toLowerCase())
    );
    if (match) {
      return {
        candidate: match,
        startIndex: prefix.startIndex,
        endIndex: prefix.endIndex
      };
    }
  }

  return null;
}

export default function RoughNotesInput({
  value,
  onChange,
  inputRef,
  onSubmitShortcut,
  suggestions = [],
  label = 'Rough notes',
  inputId = 'rough-notes',
  placeholder = 'What did you work on?'
}: RoughNotesInputProps) {
  const fallbackRef = useRef<HTMLTextAreaElement>(null);
  const textareaRef = inputRef ?? fallbackRef;
  const [cursorIndex, setCursorIndex] = useState(value.length);
  const [scrollTop, setScrollTop] = useState(0);
  const completion = useMemo(
    () => getWordCompletion(value, Math.min(cursorIndex, value.length), suggestions),
    [cursorIndex, suggestions, value]
  );
  const completionPrefix = completion ? value.slice(completion.startIndex, completion.endIndex) : '';
  const completionSuffix = completion?.candidate.slice(completionPrefix.length) ?? '';

  function moveCursor(nextIndex: number) {
    window.requestAnimationFrame(() => {
      textareaRef.current?.setSelectionRange(nextIndex, nextIndex);
      textareaRef.current?.focus();
      setCursorIndex(nextIndex);
    });
  }

  function acceptCompletion() {
    if (!completion) {
      return;
    }
    const nextValue = `${value.slice(0, completion.startIndex)}${completion.candidate}${value.slice(completion.endIndex)}`;
    const nextIndex = completion.startIndex + completion.candidate.length;
    onChange(nextValue);
    moveCursor(nextIndex);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Tab' && completion) {
      event.preventDefault();
      acceptCompletion();
      return;
    }

    if (event.altKey && !event.ctrlKey && !event.metaKey && event.code === 'KeyS' && onSubmitShortcut) {
      event.preventDefault();
      event.stopPropagation();
      onSubmitShortcut();
    }
  }

  return (
    <div>
      <label className="label" htmlFor={inputId}>
        {label}
      </label>
      <div className="relative mt-1">
        <textarea
          id={inputId}
          ref={textareaRef}
          className="field relative z-0 min-h-24 resize-y leading-6"
          value={value}
          rows={3}
          placeholder={placeholder}
          aria-keyshortcuts={onSubmitShortcut ? 'Alt+S' : undefined}
          onChange={(event) => {
            setCursorIndex(event.target.selectionStart);
            onChange(event.target.value);
          }}
          onClick={(event) => setCursorIndex(event.currentTarget.selectionStart)}
          onKeyDown={handleKeyDown}
          onKeyUp={(event) => setCursorIndex(event.currentTarget.selectionStart)}
          onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
          onSelect={(event) => setCursorIndex(event.currentTarget.selectionStart)}
        />
        {completion && completionSuffix ? (
          <div
            className="pointer-events-none absolute inset-0 z-10 overflow-hidden rounded-md px-3 py-2 text-sm leading-6"
            aria-hidden="true"
          >
            <div
              className="whitespace-pre-wrap break-words"
              style={{
                transform: `translateY(-${scrollTop}px)`
              }}
            >
              <span className="text-transparent">{value.slice(0, completion.endIndex)}</span>
              <span className="text-muted/55">{completionSuffix}</span>
              <span className="text-transparent">{value.slice(completion.endIndex) || ' '}</span>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
