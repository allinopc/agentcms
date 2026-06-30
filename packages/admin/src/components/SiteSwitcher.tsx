/**
 * Site switcher.
 *
 * Renders the admin's accessible sites in a dropdown; selecting one updates the
 * current-site context in the session store. Defaults the selection to the
 * first accessible site once data loads and nothing is selected yet.
 */

import { useEffect } from 'react';
import { Select, Spin } from 'antd';
import { useAccessibleSites } from '../hooks/useAccessibleSites.js';
import { useSessionStore } from '../store/session.js';

export function SiteSwitcher() {
  const { data: sites, isLoading } = useAccessibleSites();
  const currentSiteId = useSessionStore((s) => s.currentSiteId);
  const setCurrentSite = useSessionStore((s) => s.setCurrentSite);

  // Auto-select the first site once loaded and nothing is chosen.
  useEffect(() => {
    if (!currentSiteId && sites && sites.length > 0) {
      setCurrentSite(sites[0]!.id);
    }
  }, [currentSiteId, sites, setCurrentSite]);

  if (isLoading) {
    return <Spin size="small" aria-label="loading sites" />;
  }

  return (
    <Select
      aria-label="current site"
      style={{ minWidth: 200 }}
      placeholder="Select a site"
      value={currentSiteId ?? undefined}
      onChange={(value) => setCurrentSite(value)}
      options={(sites ?? []).map((s) => ({ label: s.name, value: s.id }))}
    />
  );
}
