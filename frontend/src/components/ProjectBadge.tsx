import { projectBadgeDetails } from '../lib/projectBadges';

interface ProjectBadgeProps {
  accountCode: string;
}

const toneClassNames = {
  support: 'border-emerald-400/45 bg-emerald-400/10 text-emerald-200',
  presales: 'border-sky-400/45 bg-sky-400/10 text-sky-200',
  internal: 'border-amber-300/45 bg-amber-300/10 text-amber-100'
};

export default function ProjectBadge({ accountCode }: ProjectBadgeProps) {
  const details = projectBadgeDetails(accountCode);
  if (!details) {
    return null;
  }

  return (
    <span
      className={`inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase leading-none tracking-wide ${toneClassNames[details.tone]}`}
      title={`${details.label} project`}
    >
      {details.label}
    </span>
  );
}
