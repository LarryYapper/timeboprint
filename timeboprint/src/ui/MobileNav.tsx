import { useT } from '../i18n';
import { GridDayIcon, MediaSummaryIcon, TasksListIcon } from './TaskIcons';

export type MobileTab = 'day' | 'tasks' | 'media';

export function MobileNav({
  activeTab,
  onChangeTab,
  pendingTasksCount,
  mediaAlertDot,
}: {
  activeTab: MobileTab;
  onChangeTab: (tab: MobileTab) => void;
  pendingTasksCount: number;
  mediaAlertDot?: boolean;
}) {
  const { t } = useT();

  const items: Array<{
    id: MobileTab;
    label: string;
    ariaLabel: string;
    icon: React.ReactNode;
    badge?: number;
    dot?: boolean;
  }> = [
    {
      id: 'day',
      label: t.mobileTabDay,
      ariaLabel: t.mobileTabDay,
      icon: <GridDayIcon />,
    },
    {
      id: 'tasks',
      label: t.mobileTabTasks,
      ariaLabel: pendingTasksCount > 0 ? `${t.mobileTabTasks} (${pendingTasksCount})` : t.mobileTabTasks,
      icon: <TasksListIcon />,
      badge: pendingTasksCount > 0 ? pendingTasksCount : undefined,
    },
    {
      id: 'media',
      label: t.mobileTabMedia,
      ariaLabel: t.mobileTabMediaFull,
      icon: <MediaSummaryIcon />,
      dot: mediaAlertDot,
    },
  ];

  return (
    <nav className="mobile-nav no-print" aria-label={t.mobileNavAria}>
      {items.map((item) => {
        const active = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            className={`mobile-nav__btn${active ? ' is-active' : ''}`}
            aria-current={active ? 'page' : undefined}
            aria-label={item.ariaLabel}
            onClick={() => onChangeTab(item.id)}
          >
            <span className="mobile-nav__indicator" aria-hidden="true" />
            <span className="mobile-nav__icon-wrap">
              {item.icon}
              {item.badge != null && (
                <span className="mobile-nav__badge" aria-hidden="true">
                  {item.badge > 99 ? '99+' : item.badge}
                </span>
              )}
              {item.badge == null && item.dot && (
                <span className="mobile-nav__dot" aria-hidden="true" />
              )}
            </span>
            <span className="mobile-nav__label">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
