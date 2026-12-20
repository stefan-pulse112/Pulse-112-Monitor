import { Bookmark, Radio, Settings, Shield, SlidersHorizontal } from 'lucide-react';
import { NavTab } from '../types/pulse';

interface FloatingBottomNavProps {
  activeTab: NavTab;
  onSelect: (tab: NavTab) => void;
  favoritesCount: number;
  showAdmin: boolean;
  activeFilterCount: number;
}

export function FloatingBottomNav({
  activeTab,
  onSelect,
  favoritesCount,
  showAdmin,
  activeFilterCount,
}: FloatingBottomNavProps) {
  const items: Array<{ id: NavTab; label: string; icon: typeof Radio; badge?: number }> = [
    { id: 'monitor', label: 'Monitor', icon: Radio },
    { id: 'favorieten', label: 'Favorieten', icon: Bookmark, badge: favoritesCount > 0 ? favoritesCount : undefined },
    { id: 'filters', label: 'Filters', icon: SlidersHorizontal, badge: activeFilterCount > 0 ? activeFilterCount : undefined },
    { id: 'systeem', label: 'Systeem', icon: Settings },
  ];

  if (showAdmin) {
    items.push({ id: 'beheer', label: 'Beheer', icon: Shield });
  }

  return (
    <nav
      aria-label="Hoofdnavigatie"
      className="fixed left-1/2 -translate-x-1/2 bottom-safe-nav z-40 w-[calc(100%-24px)] max-w-[460px]"
    >
      <div className="p112-nav-glass rounded-[26px] px-1.5 py-1.5 flex items-center justify-between gap-0.5">
        {items.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex-1 min-w-0 min-h-[50px] rounded-[20px] flex flex-col items-center justify-center gap-0.5 transition-all duration-150 active:scale-[0.96] ${
                active ? 'p112-primary-bg' : 'p112-text-muted hover:opacity-90'
              }`}
            >
              <div className="relative">
                <Icon className="w-[19px] h-[19px]" strokeWidth={active ? 2.2 : 1.85} aria-hidden="true" />
                {item.badge !== undefined && (
                  <span
                    className={`absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full text-[9px] font-bold flex items-center justify-center font-mono-data leading-none ${
                      active
                        ? 'bg-[var(--p112-prio1)] text-white'
                        : 'p112-surface-variant p112-text border p112-border'
                    }`}
                  >
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}
              </div>
              <span className="text-[10px] font-semibold tracking-tight leading-none whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
