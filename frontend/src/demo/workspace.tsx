import { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Compass,
  LayoutDashboard,
  BookOpen,
  ReceiptText,
  Route,
} from 'lucide-react';
import '@fontsource-variable/manrope';
import '@fontsource-variable/newsreader';
import '../style.css';
import { Brand, Dialog } from '../ui';
import { ReportView } from '../dashboard/dashboard';
import { Billing } from './billing';
import { Ledgers } from './ledger';
import { Properties } from './properties';
import {
  currentMonth,
  makeReport,
  readPortfolio,
  seed,
  storePortfolio,
  type Portfolio,
} from './portfolio';
import { locationState, tours, views, type View, type Tour } from './guide';
import './demo.css';
const icons = [LayoutDashboard, Building2, ReceiptText, BookOpen];
function App() {
  const [data, setData] = useState(readPortfolio),
    [route, setRoute] = useState(locationState);
  const [selection, select] = useState({
      uid: 'garden-0',
      month: currentMonth,
    }),
    [message, setMessage] = useState('');
  const [complete, setComplete] = useState(false),
    [reset, setReset] = useState(false),
    [generation, setGeneration] = useState(0);
  const report = useMemo(() => makeReport(data), [data]);
  useEffect(() => {
    function back() {
      setRoute(locationState());
      setComplete(false);
      setMessage('');
    }
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);
  const stops = route.tour ? tours[route.tour] : null,
    stop = stops?.[route.step];
  useEffect(() => {
    document.title =
      (stop ? stop.title : route.view) +
      ' · Sample workspace · The Estate Journal';
    if (!stop) return;
    const target = document.querySelector<HTMLElement>(
      '[data-guide="' + stop.target + '"]',
    );
    target?.classList.add('guide-target');
    return () => target?.classList.remove('guide-target');
  }, [stop, route.view]);
  function navigate(view: View, tour: Tour | 'choose' | null = null, step = 0) {
    const params = new URLSearchParams();
    if (view !== 'Dashboard') params.set('view', view.toLowerCase());
    if (tour) params.set('tour', tour);
    if (tour && tour !== 'choose') params.set('step', String(step + 1));
    const url = '/demo' + (params.size ? '?' + params : '');
    if (location.pathname + location.search !== url)
      history.pushState(null, '', url);
    setRoute(locationState());
    setMessage('');
    setComplete(false);
    window.scrollTo(0, 0);
  }
  function changeStep(i: number) {
    if (!stops || !route.tour) return;
    if (i === stops.length) {
      navigate(route.view);
      setComplete(true);
      return;
    }
    navigate(stops[i].view, route.tour, i);
  }
  function save(next: Portfolio, notice: string) {
    setData(next);
    storePortfolio(next);
    setMessage(notice);
  }
  function openLedger(uid: string, month: string) {
    select({ uid, month });
    if (route.view !== 'Ledgers') navigate('Ledgers');
  }
  function showTarget() {
    if (!stop) return;
    const el = document.querySelector<HTMLElement>(
      '[data-guide="' + stop.target + '"]',
    );
    if (el) {
      const target =
        stop.target === 'overview'
          ? (el.querySelector<HTMLElement>(
              '.ins-filters label:nth-child(3) select',
            ) ?? el)
          : el.matches('button,select,input')
            ? el
            : (el.querySelector<HTMLElement>('select,button,summary') ?? el);
      target.focus({ preventScroll: true });
      target.scrollIntoView({
        block: 'center',
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'instant'
          : 'smooth',
      });
    }
  }
  return (
    <div className="demo-shell">
      <a href="#sample-content" className="demo-skip">
        Skip to workspace
      </a>
      <header className="demo-mast">
        <a href="/" aria-label="Estate Journal home">
          <Brand />
        </a>
        <span className="demo-label">Sample workspace</span>
        <a className="demo-access" href="/request-access">
          Request access <ArrowRight size={15} />
        </a>
      </header>
      <nav aria-label="Workspace modules" className="demo-nav">
        {views.map((v, i) => {
          const Icon = icons[i];
          return (
            <button
              key={v}
              aria-current={route.view === v ? 'page' : undefined}
              onClick={() => navigate(v)}
            >
              <Icon size={16} />
              {v}
            </button>
          );
        })}
        <button
          className="demo-tour-start"
          onClick={() => navigate(route.view, 'choose')}
        >
          <Route size={16} />
          {route.tour ? 'Tour options' : 'Start walkthrough'}
        </button>
      </nav>
      <div className="demo-frame">
        <div className="demo-caption">
          <span>Practice portfolio</span>
          <span>
            January – June 2026 · Fictional data · Changes stay in this tab
          </span>
        </div>
        {stop && stops && (
          <aside className="demo-guide" aria-label="Walkthrough">
            <div className="guide-count">
              <span>
                {route.tour === 'overview'
                  ? 'Quick overview'
                  : 'Detailed walkthrough'}
              </span>
              <b>
                {String(route.step + 1).padStart(2, '0')}{' '}
                <small>/ {stops.length}</small>
              </b>
            </div>
            <div key={stop.title} className="guide-copy">
              <h1 aria-live="polite">{stop.title}</h1>
              <p>{stop.instruction}</p>
              <details>
                <summary>Example use case</summary>
                <p>{stop.example}</p>
              </details>
            </div>
            <div className="guide-controls">
              <button
                className="button"
                disabled={!route.step}
                aria-label="Previous step"
                onClick={() => changeStep(route.step - 1)}
              >
                <ArrowLeft size={15} /> Previous
              </button>
              <button
                className="button primary"
                onClick={() => changeStep(route.step + 1)}
              >
                {route.step === stops.length - 1 ? 'Finish tour' : 'Next'}{' '}
                <ArrowRight size={15} />
              </button>
              <button className="guide-link" onClick={showTarget}>
                Show on screen
              </button>
              <button
                className="guide-link"
                onClick={() => navigate(route.view)}
              >
                Explore freely
              </button>
            </div>
          </aside>
        )}
        {complete && (
          <section className="demo-complete">
            <h2>Tour complete</h2>
            <p>
              Your practice portfolio is still open. Keep exploring or request
              access to set up your own workspace.
            </p>
            <a className="button primary" href="/request-access">
              Request access
            </a>
            <button className="button" onClick={() => setComplete(false)}>
              Keep exploring
            </button>
          </section>
        )}
        <div role="status" className={message ? 'demo-feedback' : ''}>
          {message}
        </div>
        <main id="sample-content" key={generation} tabIndex={-1}>
          {route.view === 'Dashboard' && (
            <div className="ins-dashboard" data-guide="overview">
              <ReportView
                report={report}
                role="admin"
                openLedger={openLedger}
              />
            </div>
          )}
          {route.view === 'Properties' && (
            <Properties data={data} save={save} openLedger={openLedger} />
          )}
          {route.view === 'Billing desk' && <Billing data={data} save={save} />}
          {route.view === 'Ledgers' && (
            <Ledgers
              data={data}
              save={save}
              report={report}
              {...selection}
              openLedger={openLedger}
            />
          )}
        </main>
        <footer className="demo-foot">
          <a href="/">Return to Estate Journal</a>
          <button className="guide-link" onClick={() => setReset(true)}>
            Reset practice data
          </button>
        </footer>
      </div>
      {reset && (
        <Dialog title="Reset practice data?" close={() => setReset(false)}>
          <p className="demo-note">
            Restore the original three properties and six months of records.
            This discards the practice entries made in this tab.
          </p>
          <div className="demo-actions">
            <button className="button" onClick={() => setReset(false)}>
              Keep my entries
            </button>
            <button
              className="button primary"
              onClick={() => {
                navigate('Dashboard');
                setReset(false);
                select({ uid: 'garden-0', month: currentMonth });
                setGeneration((g) => g + 1);
                save(seed(), 'Original practice records restored.');
              }}
            >
              Reset sample workspace
            </button>
          </div>
        </Dialog>
      )}
      {route.choose && (
        <Dialog
          title="Choose your walkthrough"
          close={() => navigate(route.view)}
        >
          <p className="demo-note">
            Use the controls yourself as you go. You can leave the guide and
            keep exploring at any point.
          </p>
          <button
            className="tour-choice"
            onClick={() => navigate('Dashboard', 'overview')}
          >
            <Compass />
            <span>
              <strong>Quick overview</strong>
              <small>5 stops · From the portfolio to a tenant’s invoice</small>
            </span>
            <ArrowRight />
          </button>
          <button
            className="tour-choice"
            onClick={() => navigate('Dashboard', 'detailed')}
          >
            <Route />
            <span>
              <strong>Detailed walkthrough</strong>
              <small>
                10 stops · Add units, try charge rules, split a bill and record
                a receipt
              </small>
            </span>
            <ArrowRight />
          </button>
          <button className="guide-link" onClick={() => navigate(route.view)}>
            Explore on my own
          </button>
        </Dialog>
      )}
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
