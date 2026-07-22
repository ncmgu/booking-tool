import { useQuery } from '@tanstack/react-query';
import { getOllamaStatus } from '../lib/api';

export default function OllamaStatus() {
  const { data, isError, isLoading } = useQuery({
    queryKey: ['ollama-status'],
    queryFn: getOllamaStatus,
    refetchInterval: 30_000
  });

  let tone = 'bg-muted';
  let label = 'Checking text suggestions...';

  if (isError) {
    tone = 'bg-danger';
    label = 'Text suggestions unavailable.';
  } else if (!isLoading && data) {
    if (data.available && data.model_exists) {
      tone = 'bg-accent';
      label = `Text suggestions ready: ${data.model}`;
    } else {
      tone = data.available ? 'bg-accent' : 'bg-danger';
      label = data.message;
    }
  }

  return (
    <div className="inline-flex items-center gap-2 rounded-md border border-line bg-surface px-3 py-2 text-xs text-muted">
      <span className={`h-2 w-2 rounded-full ${tone}`} aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

