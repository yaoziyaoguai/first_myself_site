let archiveReturn: { pathname: string; search: string } | undefined;

function normalizeArchivePath(pathname: string): string {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return pathname;
  }
}

export function updateArchiveQuery(update: (params: URLSearchParams) => void) {
  const url = new URL(window.location.href);
  update(url.searchParams);
  window.history.replaceState(window.history.state, "", url);
}

export function rememberArchiveLocation(pathname: string) {
  archiveReturn = {
    pathname: normalizeArchivePath(pathname),
    search: window.location.search,
  };
  history.replaceState(
    { ...history.state, articleArchiveScrollY: window.scrollY },
    "",
  );
}

export function discardArchiveReturnOutside(pathname: string) {
  if (archiveReturn?.pathname !== normalizeArchivePath(pathname)) {
    archiveReturn = undefined;
  }
}

export function consumeArchiveReturn(pathname: string) {
  const openedFrom = archiveReturn;
  archiveReturn = undefined;
  if (openedFrom?.pathname === normalizeArchivePath(pathname)) {
    history.replaceState(
      { ...history.state, articleArchiveReturn: openedFrom },
      "",
    );
  }
}

export function archiveReturnSearch(pathname: string) {
  const openedFrom: typeof archiveReturn = history.state?.articleArchiveReturn;
  if (
    openedFrom &&
    normalizeArchivePath(openedFrom.pathname) === normalizeArchivePath(pathname)
  ) {
    return openedFrom.search;
  }
}
