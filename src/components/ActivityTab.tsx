import { Activity as ActivityIcon, Pencil, PlusCircle, Settings2, Trash2 } from 'lucide-react';
import { ActivityType, type Group } from '@/lib/types';
import { formatDate } from '@/lib/utils';

interface ActivityTabProps {
  group: Group;
  locale: string;
}

const LABELS: Record<ActivityType, string> = {
  [ActivityType.CREATE_EXPENSE]: 'Added expense',
  [ActivityType.UPDATE_EXPENSE]: 'Updated expense',
  [ActivityType.DELETE_EXPENSE]: 'Deleted expense',
  [ActivityType.UPDATE_GROUP]: 'Updated group',
};

export function ActivityTab({ group, locale }: ActivityTabProps) {
  const nameOf = (id: string | null | undefined) =>
    id ? (group.participants.find((p) => p.id === id)?.name ?? null) : null;

  return (
    <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
      <div className="mb-4">
        <h2 className="text-base font-semibold">Activity Log</h2>
        <p className="text-xs text-[var(--text-muted)]">
          Local history of group and expense changes.
        </p>
      </div>

      {group.activities.length === 0 ? (
        <div className="flex items-center gap-2 py-8 text-sm text-[var(--text-muted)]">
          <ActivityIcon className="h-4 w-4" />
          <span>No recorded activity yet.</span>
        </div>
      ) : (
        <div className="divide-y divide-[var(--border)]">
          {group.activities.map((item) => {
            const actor = nameOf(item.participantId);
            const Icon =
              item.activityType === ActivityType.CREATE_EXPENSE
                ? PlusCircle
                : item.activityType === ActivityType.DELETE_EXPENSE
                  ? Trash2
                  : item.activityType === ActivityType.UPDATE_EXPENSE
                    ? Pencil
                    : Settings2;
            return (
              <div key={item.id} className="flex items-start justify-between gap-4 py-3 text-sm">
                <div className="flex items-start gap-2.5">
                  <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                  <div>
                    <div>
                      <span className="font-medium">{LABELS[item.activityType]}</span>
                      {item.data ? (
                        <span className="text-[var(--text-muted)]"> — {item.data}</span>
                      ) : null}
                    </div>
                    {actor && (
                      <div className="text-xs text-[var(--text-muted)]">By {actor}</div>
                    )}
                  </div>
                </div>
                <span className="shrink-0 text-xs text-[var(--text-muted)]">
                  {formatDate(item.time, locale, { dateStyle: 'medium', timeStyle: 'short' })}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
