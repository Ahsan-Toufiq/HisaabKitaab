// Session checks only personalize the public link. Protected pages validate the session again.
async function personalize() {
  for (const portal of ['workspace', 'platform']) {
    let stored: string | null = null;
    try {
      stored = sessionStorage.getItem('estate.' + portal + '.session');
    } catch {
      /* Optional browser storage. */
    }
    for (const method of stored ? ['token', 'cookie'] : ['cookie']) {
      try {
        const headers: Record<string, string> =
          method === 'token'
            ? { Authorization: 'Bearer ' + stored }
            : { 'X-Estate-Context': 'cookie:' + portal + ':restore' };
        const response = await fetch(
          '/api/hk/' + (method === 'token' ? 'me' : 'browser-session'),
          {
            headers,
            credentials: 'same-origin',
            cache: 'no-store',
            signal: AbortSignal.timeout(4000),
          },
        );
        if (response.status !== 200) continue;
        const data = await response.json();
        const role = method === 'token' ? data.role : data.user?.role;
        if (!['platform', 'resident', 'manager', 'admin'].includes(role))
          continue;
        document
          .querySelectorAll<HTMLAnchorElement>('[data-session-link]')
          .forEach((link) => {
            link.textContent =
              role === 'platform' ? 'Open administration' : 'Open dashboard';
            link.href = role === 'platform' ? '/admin' : '/dashboard';
          });
        return;
      } catch {
        /* Public content remains available when the API is offline. */
      }
    }
  }
}
window.addEventListener('pageshow', () => {
  document
    .querySelectorAll<HTMLAnchorElement>('[data-session-link]')
    .forEach((link) => {
      link.href = '/login';
      link.textContent = 'Sign in';
    });
  void personalize();
});
