let archiveReturn: { pathname: string; search: string } | undefined;

// Next 会给应用发起的 history 写入补齐路由状态。传回它自己的标记会跳过订阅通知。
export function archiveHistoryState() {
  const state = history.state;
  return {
    articleArchiveScrollY: state?.articleArchiveScrollY,
    articleArchiveReturn: state?.articleArchiveReturn,
  };
}

export function updateArchiveQuery(update: (params: URLSearchParams) => void) {
  const url = new URL(window.location.href);
  update(url.searchParams);
  window.history.replaceState(archiveHistoryState(), "", url);
}

export function rememberArchiveLocation(pathname: string) {
  archiveReturn = { pathname, search: window.location.search };
  history.replaceState(
    { ...history.state, articleArchiveScrollY: window.scrollY },
    "",
  );
}

export function discardArchiveReturnOutside(pathname: string) {
  if (archiveReturn?.pathname !== pathname) {
    archiveReturn = undefined;
  }
}

export function consumeArchiveReturn(pathname: string) {
  const openedFrom = archiveReturn;
  archiveReturn = undefined;
  if (openedFrom?.pathname === pathname) {
    history.replaceState(
      { ...history.state, articleArchiveReturn: openedFrom },
      "",
    );
  }
}

export function archiveReturnSearch(pathname: string) {
  const openedFrom: typeof archiveReturn = history.state?.articleArchiveReturn;
  if (openedFrom?.pathname === pathname) {
    return openedFrom.search;
  }
}
