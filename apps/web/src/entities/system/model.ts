import type {
  SystemCatalog,
  SystemLabel,
  SystemLocale,
  SystemTaskId,
  SystemTaskSummary,
} from './types';

export const maintenanceIds = ['update', 'models', 'backup'] as const;
export const supportIds = ['diagnostics', 'terminal', 'danger'] as const;
const TASK_IDS: readonly SystemTaskId[] = [...maintenanceIds, ...supportIds];

export function localizedLabel(label: SystemLabel, locale: SystemLocale): string {
  return label[locale] ?? label.ko;
}

export function isSystemTaskId(value: string): value is SystemTaskId {
  return (TASK_IDS as readonly string[]).includes(value);
}

/**
 * Localized L0 task rows. The danger task's status count is derived from the
 * catalog's danger rows instead of being stored as a literal.
 */
export function systemSummaries(catalog: SystemCatalog, locale: SystemLocale): SystemTaskSummary[] {
  return catalog.summaries.map((summary) => {
    let status = summary.status ? localizedLabel(summary.status, locale) : '';
    if (summary.id === 'danger' && summary.statusTemplate) {
      status = localizedLabel(summary.statusTemplate, locale).replace(
        '{count}',
        String(catalog.danger.groups.reduce((count, group) => count + group.rows.length, 0)),
      );
    }
    return {
      id: summary.id,
      name: localizedLabel(summary.name, locale),
      description: localizedLabel(summary.description, locale),
      status,
    };
  });
}

export function systemTaskSummary(
  catalog: SystemCatalog,
  taskId: string,
  locale: SystemLocale,
): SystemTaskSummary | null {
  if (!isSystemTaskId(taskId)) return null;
  return systemSummaries(catalog, locale).find((task) => task.id === taskId) ?? null;
}
