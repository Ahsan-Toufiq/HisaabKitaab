import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowLeft, ArrowRight, Compass, Route } from 'lucide-react';
import { Workspace } from '../workspace-shell';
import { Dialog } from '../ui';
import { practiceRequest } from './client';
import { installLocalWorkspaceTransport, monthNow, type Session } from '../api';
import {
  clean,
  paths,
  section,
  statementPath,
  ownerPath,
  rulesPath,
} from '../routes';
import { sampleOrg, sampleUser, firstLease, practiceToken } from './identity';
import { tours, type Tour, type View } from './guide';
import './demo.css';

installLocalWorkspaceTransport(practiceRequest);
const session: Session = {
  token: practiceToken,
  user: {
    id: sampleUser,
    org_id: sampleOrg,
    name: 'Sample Landlord',
    login: 'sample',
    organization: 'Garden Court Portfolio · Sample',
    workspace: 'sample',
    role: 'admin',
    lease_id: null,
    permissions: [],
  },
};
const sections: Record<View, string> = {
  Dashboard: paths.dashboard,
  Properties: paths.properties,
  'Billing desk': paths.billing,
  Ledgers: paths.ledger,
  'Logs & exports': paths.audit,
};
const targets: Record<string, string> = {
  overview: '.ins-filters',
  meter: '.workspace-surface .line-section',
  history: '.shared-desk',
  statement: '.statement-page, .statement-heading',
  invoice: '.pdf-download button',
  owner: '.owner-book',
  logs: '.workspace-surface .wide-page, .workspace-surface select',
};
function read() {
  const q = new URLSearchParams(location.search),
    mode = q.get('tour');
  const tour: Tour | null =
    mode === 'overview' || mode === 'detailed' ? mode : null;
  const index = tour
    ? Math.min(
        tours[tour].length - 1,
        Math.max(0, (parseInt(q.get('step') ?? '1', 10) || 1) - 1),
      )
    : 0;
  const stop = tour ? tours[tour][index] : null;
  const legacy = Object.entries(sections).find(
    ([name]) => name.toLowerCase() === q.get('view'),
  )?.[1];
  const requested = q.get('page') ?? legacy;
  const tab = requested ? section(clean(requested.split('?')[0])) : null;
  const fallback = stop
    ? stop.target === 'owner'
      ? ownerPath
      : stop.view === 'Ledgers'
        ? statementPath(firstLease, monthNow())
        : stop.target === 'rules'
          ? rulesPath
          : sections[stop.view]
    : paths.dashboard;
  return {
    route: tab && tab !== 'accounts' ? requested! : fallback,
    tour,
    index,
    stop,
    choose: mode === 'choose',
  };
}
function url(route?: string, tour?: Tour | 'choose', index = 0) {
  const q = new URLSearchParams();
  if (route && route !== paths.dashboard) q.set('page', route);
  if (tour) {
    q.set('tour', tour);
    if (tour !== 'choose') q.set('step', String(index + 1));
  }
  return '/demo' + (q.size ? '?' + q : '');
}
function App() {
  const [state, setState] = useState(() => {
      const initial = read();
      const lease = new URLSearchParams(initial.route.split('?')[1]).get(
        'lease',
      );
      if (
        lease &&
        !/^bcd70000-0000-4000-8001-0000000000(?:0[1-9]|10|12)$/.test(lease)
      ) {
        history.replaceState(null, '', url(paths.ledger));
        return read();
      }
      return initial;
    }),
    [finished, setFinished] = useState(false);
  const { route, tour, index, stop, choose } = state;
  function go(path: string) {
    if (location.pathname + location.search !== path)
      history.pushState(null, '', path);
    setState(read());
    setFinished(false);
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    function back() {
      setState(read());
      setFinished(false);
    }
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);
  const findTarget = () => {
    if (!stop) return null;
    const area = document.querySelector('.workspace-surface');
    if (stop.target === 'meter')
      return (
        [...(area?.querySelectorAll('button') ?? [])].find(
          (b) => b.textContent?.trim() === 'Enter readings',
        ) ?? area?.querySelector('h2')
      );
    return (
      area?.querySelector<HTMLElement>('[data-guide="' + stop.target + '"]') ??
      area?.querySelector<HTMLElement>(
        targets[stop.target] ?? '[data-missing]',
      ) ??
      area?.querySelector<HTMLElement>('.tenant-row')
    );
  };
  useEffect(() => {
    if (!stop) return;
    let marked: Element | null = null;
    function mark() {
      const next = findTarget() ?? null;
      if (next === marked) return;
      marked?.classList.remove('practice-target');
      marked = next;
      marked?.classList.add('practice-target');
    }
    const root = document.querySelector('.workspace-surface');
    if (!root) return;
    const observer = new MutationObserver(mark);
    observer.observe(root, { childList: true, subtree: true });
    mark();
    return () => {
      observer.disconnect();
      marked?.classList.remove('practice-target');
    };
  }, [stop, route]);
  function step(n: number) {
    if (!tour) return;
    if (n >= tours[tour].length) {
      go(url(route));
      setFinished(true);
    } else go(url(undefined, tour, n));
  }
  function workspaceUrl(next:string) {
    const withinStep=tour && section(next.split('?')[0])===section(route.split('?')[0]);
    return withinStep ? url(next,tour,index) : url(next);
  }
  const guide = (
    <div className="practice-tools">
      <div className="practice-bar">
        <span>
          <strong>Practice workspace</strong> · Fictional records. Refresh to
          reset.
        </span>
        <div>
          <button type="button" onClick={() => go(url(route, 'choose'))}>
            <Route size={15} />
            {tour ? 'Tour options' : 'Start walkthrough'}
          </button>
          <a href="/request-access">Request access ↗</a>
        </div>
      </div>
      {stop && tour && (
        <aside className="demo-guide" aria-label="Walkthrough">
          <div className="guide-count">
            <span>
              {tour === 'overview' ? 'Quick overview' : 'Detailed walkthrough'}
            </span>
            <b>
              {index + 1} <small>/ {tours[tour].length}</small>
            </b>
          </div>
          <div className="guide-copy" key={stop.title}>
            <h2>{stop.title}</h2>
            <p>{stop.instruction}</p>
            <details>
              <summary>Example use case</summary>
              <p>{stop.example}</p>
            </details>
          </div>
          <div className="guide-controls">
            <button
              className="button"
              disabled={!index}
              onClick={() => step(index - 1)}
            >
              <ArrowLeft size={15} /> Previous
            </button>
            <button className="button primary" onClick={() => step(index + 1)}>
              {index === tours[tour].length - 1 ? 'Finish tour' : 'Next'}{' '}
              <ArrowRight size={15} />
            </button>
            <button
              className="guide-link"
              onClick={() => {
                const el = findTarget();
                el?.scrollIntoView({ block: 'center' });
                if (el instanceof HTMLElement)
                  el.focus({ preventScroll: true });
              }}
            >
              Show on screen
            </button>
            <button className="guide-link" onClick={() => go(url(route))}>
              Explore freely
            </button>
          </div>
        </aside>
      )}
      {finished && (
        <p role="status">
          Tour complete. Keep exploring or{' '}
          <a href="/request-access">request access</a>.
        </p>
      )}
      {choose && (
        <Dialog title="Choose your walkthrough" close={() => go(url(route))}>
          <p className="demo-note">
            Try the same controls you’ll use in your own workspace.
          </p>
          {(['overview', 'detailed'] as const).map((t, i) => (
            <button
              className="tour-choice"
              key={t}
              onClick={() => go(url(undefined, t))}
            >
              {i ? <Route /> : <Compass />}
              <span>
                <strong>{i ? 'Detailed walkthrough' : 'Quick overview'}</strong>
                <small>
                  {tours[t].length} stops ·{' '}
                  {i
                    ? 'Properties, billing, payments, owner expenses and exports'
                    : 'From the portfolio to a tenant invoice'}
                </small>
              </span>
              <ArrowRight />
            </button>
          ))}
          <button className="guide-link" onClick={() => go(url(route))}>
            Explore on my own
          </button>
        </Dialog>
      )}
    </div>
  );
  return (
    <Workspace
      practice
      session={session}
      route={route}
      navigate={(r) => go(workspaceUrl(r))}
      hrefFor={workspaceUrl}
      logout={() => location.assign('/')}
      guide={guide}
    />
  );
}
createRoot(document.getElementById('root')!).render(<App />);
