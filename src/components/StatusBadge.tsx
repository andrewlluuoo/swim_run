import { Badge } from '@/components/ui/badge';
import { STATUS_LABELS, type RunStatus } from '@/lib/run-storage';
import { cn } from '@/lib/utils';

const STATUS_CLS: Record<RunStatus, string> = {
  running: 'text-info border-info/40',
  paused: 'text-warning border-warning/40',
  completed: 'text-success border-success/40',
  aborted: 'text-destructive border-destructive/40',
};

export default function StatusBadge({ status }: { status: RunStatus }) {
  return (
    <Badge variant="outline" className={cn('shrink-0', STATUS_CLS[status])}>
      {STATUS_LABELS[status]}
    </Badge>
  );
}
