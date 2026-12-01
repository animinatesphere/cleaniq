// Helpers for the admin menu (menuConfig.jsx): which page is open, and what a restricted account may see.

/** The pages behind a menu entry: its tabs, or itself. */
export const pagesOf = (item) => item.tabs || [item];

/** Is this page open? "/admin/jobs" also covers "/admin/jobs/123", but not "/admin/jobs-old". */
export const isPageOpen = (page, pathname) =>
  page.path === "/admin" || page.exact
    ? pathname === page.path
    : pathname === page.path || pathname.startsWith(`${page.path}/`);

export const isItemOpen = (item, pathname) => pagesOf(item).some((p) => isPageOpen(p, pathname));

/** The menu for a restricted account: only the pages it has permission for. */
export const allowedMenu = (groups, permissions) =>
  groups
    .map((group) => ({
      ...group,
      items: group.items
        .map((item) => {
          if (!item.tabs) return permissions.includes(item.key) ? item : null;
          const tabs = item.tabs.filter((t) => permissions.includes(t.key));
          return tabs.length ? { ...item, path: tabs[0].path, key: tabs[0].key, tabs } : null;
        })
        .filter(Boolean),
    }))
    .filter((group) => group.items.length > 0);
