import { useEffect, useRef, useState } from "react";
import { useStore } from "@nanostores/react";
import { $allowHidingSettings, $hideHidingIcon, $useUpstreamSettingsLayout } from "../../../utils/stores.ts";
import AppearanceSection from "./AppearanceSection.tsx";
import DeveloperSection, { type SettingsSubPane } from "./DeveloperSection.tsx";
import EffectsSection from "./EffectsSection.tsx";
import InterfaceSection from "./InterfaceSection.tsx";
import LyricsSection from "./LyricsSection.tsx";
import SourcesSection from "./SourcesSection.tsx";
import Footer from "./Footer.tsx";
import { SearchBar, ShowHiddenSettingsInSearchContext } from "./components.tsx";
import { AdvancedIcon, AppearanceIcon, ExperimentsIcon, InterfaceIcon, LyricsIcon, SourcesIcon } from "./icons.tsx";
import { SETTINGS_CATEGORIES, subcategoriesIn, type SettingsSubcategoryId } from "./settingsCatalog.ts";

const TABS = SETTINGS_CATEGORIES.map((category) => [category.label, category.classicLabel, category.icon] as const);

export type SettingsPanelState = { query: string; sectionFilter: string; scrollTop: number };
export default function SettingsPanel({ onOpenHiddenSettings, onOpenPane, onManageAnimator, initialState, onStateChange }: { onOpenHiddenSettings?: () => void; onOpenPane?: (pane: SettingsSubPane) => void; onManageAnimator?: (state: SettingsPanelState) => void; initialState?: SettingsPanelState; onStateChange?: (state: SettingsPanelState) => void }) {
  const [query, setQuery] = useState(initialState?.query ?? "");
  const [sectionFilter, setSectionFilter] = useState<string>(initialState?.sectionFilter ?? "Appearance");
  const allowHidingSettings = useStore($allowHidingSettings);
  const hideHidingIcon = useStore($hideHidingIcon);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const searching = Boolean(query.trim());
  const activeCategory = SETTINGS_CATEGORIES.find((c) => c.classicLabel === sectionFilter);
  const categorySubcategories = !searching && activeCategory ? subcategoriesIn(activeCategory.id) : [];
  const [visibleSubIds, setVisibleSubIds] = useState<SettingsSubcategoryId[]>([]);
  const [activeSubId, setActiveSubId] = useState<SettingsSubcategoryId | null>(null);

  useEffect(() => {
    onStateChange?.({ query, sectionFilter, scrollTop: 0 });
  }, [onStateChange, query, sectionFilter]);

  const mainRef = useRef<HTMLDivElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  // Set while a chip's smooth scroll is running, so the sections it passes
  // don't take the highlight from the one that was clicked.
  const jumpRef = useRef<{ id: SettingsSubcategoryId; release: () => void } | null>(null);
  const hasChips = !searching && categorySubcategories.length > 1;

  // Which groups exist, and which one the reader is in. Groups come and go as
  // settings change (a parent switched off empties its children, Hide Settings
  // can empty a group), so the list follows the content rather than the tab.
  // The active group is whichever is in the top band of the scroller, read by
  // an IntersectionObserver so scrolling never measures layout.
  useEffect(() => {
    const container = scrollRef.current;
    const main = mainRef.current;
    const end = endRef.current;
    if (!hasChips || !container || !main || !end) {
      setVisibleSubIds([]);
      setActiveSubId(null);
      return;
    }
    let present: HTMLElement[] = [];
    const inBand = new Set<Element>();
    let atEnd = false;

    const pick = () => {
      if (jumpRef.current || present.length === 0) return;
      const id = (el: HTMLElement) => el.dataset.subcategory as SettingsSubcategoryId;
      // At the bottom a short last group may never reach the band; it's the one being read.
      if (atEnd && container.scrollTop > 0) return setActiveSubId(id(present[present.length - 1]));
      const current = present.find((el) => inBand.has(el));
      // Between groups (in a gap, or above the first heading) keep the last one.
      if (current) setActiveSubId(id(current));
      else if (container.scrollTop === 0) setActiveSubId(id(present[0]));
    };

    const band = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) inBand.add(entry.target);
        else inBand.delete(entry.target);
      }
      pick();
    }, { root: container, rootMargin: "0px 0px -70% 0px" });
    const bottom = new IntersectionObserver(([entry]) => {
      atEnd = entry.isIntersecting;
      pick();
    }, { root: container });
    bottom.observe(end);

    let raf = 0;
    const refresh = () => {
      raf = 0;
      const next = Array.from(main.querySelectorAll<HTMLElement>("[data-subcategory]")).filter((el) => el.offsetHeight > 0);
      const same = next.length === present.length && next.every((el, i) => el === present[i]);
      if (same) return;
      band.disconnect();
      inBand.clear();
      present = next;
      for (const el of present) band.observe(el);
      const ids = present.map((el) => el.dataset.subcategory as SettingsSubcategoryId);
      setVisibleSubIds((prev) => (prev.length === ids.length && prev.every((v, i) => v === ids[i]) ? prev : ids));
      setActiveSubId((prev) => (prev && ids.includes(prev) ? prev : ids[0] ?? null));
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(refresh); };
    const mutations = new MutationObserver(schedule);
    mutations.observe(main, { childList: true, subtree: true });
    schedule();

    return () => {
      if (raf) cancelAnimationFrame(raf);
      mutations.disconnect();
      band.disconnect();
      bottom.disconnect();
      jumpRef.current?.release();
    };
  }, [hasChips, sectionFilter]);

  const jumpToSubcategory = (id: SettingsSubcategoryId) => {
    const container = scrollRef.current;
    if (!container) return;
    const target = container.querySelector<HTMLElement>(`[data-subcategory="${id}"]`);
    if (!target || target.offsetHeight === 0) return;
    jumpRef.current?.release();
    setActiveSubId(id);
    // Hold the highlight on the clicked chip until the scroll settles. A target
    // that's already in place never fires scrollend, hence the timeout.
    const release = () => {
      container.removeEventListener("scrollend", release);
      clearTimeout(timer);
      if (jumpRef.current?.release === release) jumpRef.current = null;
    };
    const timer = setTimeout(release, 1000);
    container.addEventListener("scrollend", release);
    jumpRef.current = { id, release };
    const delta = target.getBoundingClientRect().top - container.getBoundingClientRect().top;
    container.scrollTo({ top: Math.max(0, container.scrollTop + delta - 8), behavior: "smooth" });
  };

  const selectTab = (tab: string) => {
    setSectionFilter(tab);
    setQuery("");
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  };

  const onTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    const key = event.key;
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return;
    event.preventDefault();
    const next = key === 'Home' ? 0 : key === 'End' ? TABS.length - 1 : (index + (key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length;
    selectTab(TABS[next][1]);
    tabRefs.current[next]?.focus();
  };

  return (
    <div className="slm sl-sp-panel sl-sp-panel--settings">
      <div className="sl-sp-settings-header">
        <div className="sl-sp-tabs" role="tablist" aria-label="Settings categories" aria-orientation="horizontal">
        {TABS.map(([label, tab, icon], index) => <button
          key={tab}
          ref={(element) => { tabRefs.current[index] = element; }}
          className={`sl-sp-tab${sectionFilter === tab && !searching ? " sl-sp-tab--active" : ""}`}
          role="tab"
          type="button"
          aria-selected={sectionFilter === tab && !searching}
          onClick={() => selectTab(tab)}
          onKeyDown={(event) => onTabKeyDown(event, index)}
        ><span className="sl-sp-tab-icon" aria-hidden="true">{icon}</span>{label}</button>)}
        {allowHidingSettings && <button className={`sl-sp-tab sl-sp-tab--action${hideHidingIcon ? "" : " sl-sp-tab--active"}`} type="button" aria-pressed={!hideHidingIcon} onClick={() => $hideHidingIcon.set(!hideHidingIcon)}><svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M1.5 8s2.3-4 6.5-4 6.5 4 6.5 4-2.3 4-6.5 4-6.5-4-6.5-4Z" stroke="currentColor" strokeWidth="1.4"/><circle cx="8" cy="8" r="1.8" stroke="currentColor" strokeWidth="1.4"/><path d="M2 2l12 12" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/></svg>Hide Settings</button>}
        </div>
        <div className="sl-sp-toolbar">
          <SearchBar value={query} onChange={(value) => {
            setQuery(value);
            if (scrollRef.current) scrollRef.current.scrollTop = 0;
          }} />
          <button className="sl-sp-btn sl-sp-toolbar-btn" type="button" title="Switch to the new settings layout" aria-label="Switch to the new settings layout" onClick={() => $useUpstreamSettingsLayout.set(true)}><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2.5 4.5h8M8.5 2 11 4.5 8.5 7"/><path d="M13.5 11.5h-8M7.5 9 5 11.5 7.5 14"/></svg></button>
        </div>
        {!searching && visibleSubIds.length > 1 && (
          <nav className="sl-sp-subchips" aria-label="Jump to subcategory">
            {categorySubcategories
              .filter((sub) => visibleSubIds.includes(sub.id))
              .map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  className={`sl-sp-subchip${activeSubId === sub.id ? " sl-sp-subchip--active" : ""}`}
                  aria-current={activeSubId === sub.id ? "true" : undefined}
                  onClick={() => jumpToSubcategory(sub.id)}
                >
                  {sub.label}
                </button>
              ))}
          </nav>
        )}
      </div>

      <div className="sl-sp-settings-scroll" ref={scrollRef}>
        <div className="sl-sp-settings-content">
          <div className="sl-sp-settings-main" ref={mainRef}>
            <ShowHiddenSettingsInSearchContext.Provider value={searching}>
              <div role="tabpanel">
                <AppearanceSection query={query} sectionFilter={searching ? "All" : sectionFilter} />
                <LyricsSection query={query} sectionFilter={searching ? "All" : sectionFilter} />
                <EffectsSection query={query} sectionFilter={searching ? "All" : sectionFilter} onManageAnimator={() => onManageAnimator?.({ query, sectionFilter, scrollTop: scrollRef.current?.scrollTop ?? 0 })} />
                <InterfaceSection query={query} sectionFilter={searching ? "All" : sectionFilter} />
                <SourcesSection query={query} sectionFilter={searching ? "All" : sectionFilter} />
                <DeveloperSection query={query} sectionFilter={searching ? "All" : sectionFilter} onOpenHiddenSettings={onOpenHiddenSettings ?? (() => {})} onOpenPane={onOpenPane} />
              </div>
            </ShowHiddenSettingsInSearchContext.Provider>
          </div>
          <Footer />
          <div ref={endRef} className="sl-sp-scroll-end" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}
