import { useMemo, useState } from 'react';
import type { RefObject } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { deleteProject, getProjects } from '../lib/api';
import { accountCodeFromDisplayName } from '../lib/projectBadges';
import ProjectBadge from './ProjectBadge';

const PROJECT_PATTERN = /^DL(?:[A-Z]{2}[0-9]{6}|[0-9]{2}-[0-9]{5})\s-\s.+$/;

interface ProjectComboboxProps {
  value: string;
  onChange: (value: string) => void;
  onSelect?: () => void;
  label?: string;
  inputId?: string;
  inputRef?: RefObject<HTMLInputElement>;
  disabled?: boolean;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return 'Could not remove project.';
}

export function isValidProjectDisplayName(value: string): boolean {
  return PROJECT_PATTERN.test(value.trim());
}

export default function ProjectCombobox({
  value,
  onChange,
  onSelect,
  label = 'Project/account',
  inputId = 'project-account',
  inputRef,
  disabled = false
}: ProjectComboboxProps) {
  const queryClient = useQueryClient();
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [deletingProjectId, setDeletingProjectId] = useState<number | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const { data: projects = [] } = useQuery({
    queryKey: ['projects', value],
    queryFn: () => getProjects(value),
    staleTime: 10_000
  });

  const trimmedValue = value.trim();
  const exactMatch = projects.some((project) => project.display_name.toLowerCase() === trimmedValue.toLowerCase());
  const canCreate = trimmedValue.length > 0 && isValidProjectDisplayName(trimmedValue) && !exactMatch;
  const currentAccountCode = accountCodeFromDisplayName(trimmedValue);

  const options = useMemo(() => {
    const projectOptions = projects.map((project) => ({
      key: `project-${project.id}`,
      projectId: project.id,
      label: project.display_name,
      create: false
    }));
    if (canCreate) {
      return [
        ...projectOptions,
        {
          key: 'create',
          projectId: null,
          label: `Use "${trimmedValue}"`,
          create: true
        }
      ];
    }
    return projectOptions;
  }, [canCreate, projects, trimmedValue]);

  const showValidation = trimmedValue.length > 0 && !isValidProjectDisplayName(trimmedValue);
  const showOptions = isOpen && options.length > 0;

  function choose(labelValue: string) {
    const cleaned = labelValue.startsWith('Use "') ? trimmedValue : labelValue;
    onChange(cleaned);
    setIsOpen(false);
    setActiveIndex(0);
    window.requestAnimationFrame(() => onSelect?.());
  }

  async function removeProject(projectId: number) {
    setDeletingProjectId(projectId);
    setDeleteError(null);
    try {
      await deleteProject(projectId);
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
      setActiveIndex(0);
    } catch (error) {
      setDeleteError(errorMessage(error));
    } finally {
      setDeletingProjectId(null);
    }
  }

  return (
    <div className="relative">
      <div className="flex min-h-5 items-center gap-2">
        <label className="label" htmlFor={inputId}>
          {label}
        </label>
        <ProjectBadge accountCode={currentAccountCode} />
      </div>
      <input
        id={inputId}
        ref={inputRef}
        className="field mt-1"
        value={value}
        disabled={disabled}
        autoComplete="off"
        role="combobox"
        aria-expanded={showOptions}
        aria-controls={`${inputId}-listbox`}
        aria-invalid={showValidation}
        placeholder="DLZH123456 - Customer"
        onFocus={() => setIsOpen(true)}
        onChange={(event) => {
          onChange(event.target.value);
          setDeleteError(null);
          setIsOpen(true);
          setActiveIndex(0);
        }}
        onBlur={() => window.setTimeout(() => setIsOpen(false), 120)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            setIsOpen(false);
            return;
          }
          if (!showOptions) {
            return;
          }
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setActiveIndex((index) => Math.min(index + 1, options.length - 1));
          }
          if (event.key === 'ArrowUp') {
            event.preventDefault();
            setActiveIndex((index) => Math.max(index - 1, 0));
          }
          if (event.key === 'Enter' && !event.altKey && !event.ctrlKey && !event.metaKey) {
            event.preventDefault();
            choose(options[activeIndex].label);
          }
        }}
      />
      {showValidation ? (
        <p className="mt-1 text-xs text-danger">Use the format DLXX000000 - Customer Name.</p>
      ) : null}
      {deleteError ? <p className="mt-1 text-xs text-danger">{deleteError}</p> : null}
      {showOptions ? (
        <div
          id={`${inputId}-listbox`}
          role="listbox"
          className="absolute z-30 mt-2 max-h-64 w-full overflow-auto rounded-md border border-line bg-elevated p-1 shadow-soft"
        >
          {options.map((option, index) => {
            const isActive = index === activeIndex;
            return (
              <div
                role="option"
                aria-label={option.label}
                aria-selected={isActive}
                key={option.key}
                className={`group flex w-full items-center rounded text-sm ${
                  isActive ? 'bg-ink text-text shadow-inner' : 'text-text hover:bg-surface'
                }`}
                onMouseEnter={() => setActiveIndex(index)}
              >
                <button
                  type="button"
                  className="min-h-9 min-w-0 flex-1 px-3 py-2 text-left"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(option.label)}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate">{option.label}</span>
                    <ProjectBadge accountCode={accountCodeFromDisplayName(option.label)} />
                  </span>
                </button>
                {!option.create && option.projectId !== null ? (
                  <button
                    type="button"
                    aria-label={`Remove ${option.label} from project list`}
                    title="Remove from project list"
                    disabled={deletingProjectId === option.projectId}
                    className={`mr-1 flex h-7 w-7 shrink-0 items-center justify-center rounded text-base leading-none transition focus:opacity-100 focus:outline-none focus:ring-2 focus:ring-accent/30 disabled:cursor-not-allowed disabled:opacity-45 ${
                      isActive
                        ? 'text-muted opacity-100 hover:bg-danger/10 hover:text-danger'
                        : 'text-muted opacity-0 hover:bg-danger/10 hover:text-danger group-hover:opacity-100'
                    }`}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                    }}
                    onClick={(event) => {
                      event.stopPropagation();
                      void removeProject(option.projectId);
                    }}
                  >
                    ×
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
