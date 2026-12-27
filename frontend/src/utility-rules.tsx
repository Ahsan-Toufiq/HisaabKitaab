import { useEffect,useState } from 'react';
import { UtilityTemplateForm } from './utility-template-form';
import { BillEditor } from './shared-expenses';
import { can, monthLabel, save, useResource, type Page } from './api';
import type { Detail } from './shared-bill-model';
import type { ScreenProps } from './properties';
import { Dialog, EditForm, Feedback, Label, PageNav, value } from './ui';
type Rule = {
  id: string;
  ruleId: string;
  title: string;
  property: string;
  month: string;
  lastMonth: string | null;
};
export function UtilityRules({
  session,
  month,
  revision,
  refresh,
  notify,
  afterPost,
  clearJump,
  initialSeries,
  scope,
  view,
}: {
  afterPost?: () => void;
  clearJump: () => void;
  initialSeries?: string;
  scope?: string;
  view: 'rules' | 'variable';
} & ScreenProps) {
  const [page, setPage] = useState(1),
    [id, select] = useState(initialSeries ?? ''),
    [stop, end] = useState<Rule>();
  useEffect(()=>setPage(1),[scope]);
  const token = session.token;
  const rules = useResource<Page<Rule>>(
    '/utility-rules?month=' +
      month +
      '&view=' +
      (view === 'rules' ? 'all' : 'due') +
      '&page=' +
      page +
      (scope ?? ''),
    token,
    revision,
  );
  const [series, setSeries] = useState(initialSeries ?? '');
  const [modify, setModify] = useState(false);
  const source = useResource<Detail>(
    id ? '/utility-templates/' + series + '?month=' + month : null,
    token,
    revision,
  );
  const done = () => {
    clearJump();
    select('');
    setModify(false);
    end(undefined);
    refresh();
    notify(view === 'variable' ? 'Monthly utility posted.' : 'Utility schedule updated.');
    if (view === 'variable' && initialSeries) afterPost?.();
  };
  return (
    <section className="line-section">
      <div className="section-heading">
        <h3>{view === 'rules' ? 'Utility schedules' : 'Metered utilities'}</h3>
      </div>
      <Feedback {...rules} retry={refresh} />
      {rules.data?.rows.map((r) => (
        <div className="data-row" key={r.id}>
          <div>
            <strong>{r.title}</strong>
            <small>
              {r.property} · {r.lastMonth ? 'Through ' + monthLabel(r.lastMonth) : 'Monthly'}
            </small>
          </div>
          {view === 'variable' && can(session.user, 'billing') && (
            <button
              className="button small"
              onClick={() => {
                setSeries(r.ruleId);
                setModify(false);
                select(r.id);
              }}
            >
              Enter readings
            </button>
          )}
          {view === 'rules' && session.user.role === 'admin' && (
            <button
              className="button small"
              onClick={() => {
                setSeries(r.ruleId);
                setModify(true);
                select(r.ruleId);
              }}
            >
              Edit split
            </button>
          )}
          {view === 'rules' && session.user.role === 'admin' && (
            <button className="button small" onClick={() => end(r)}>
              Set last month
            </button>
          )}
        </div>
      ))}
      <PageNav page={page} more={!!rules.data?.more} change={setPage} />
      {id && (
        <Dialog
          title={modify ? 'Edit monthly split' : 'Monthly utility entry'}
          close={() => {
            clearJump();
            select('');
          }}
        >
          {source.data && modify ? (
            <UtilityTemplateForm token={token} initial={source.data} month={month} done={done} />
          ) : source.data ? (
            <BillEditor
              mayPay={can(session.user, 'payments')}
              ruleId={series}
              fresh={!source.data.previousId}
              editor={{ kind: 'reuse', bill: source.data }}
              token={token}
              month={month}
              done={done}
            />
          ) : (
            <Feedback {...source} />
          )}
        </Dialog>
      )}
      {stop && (
        <Dialog title={'Monthly schedule · ' + stop.title} close={() => end(undefined)}>
          <EditForm
            submit={async (f) => {
              await save('/utility-templates/' + stop.ruleId, token, 'PATCH', {
                end: value(f, 'end') || null,
              });
              done();
            }}
          >
            <Label title="Last billed month (optional)">
              <input type="month" name="end" min={undefined} defaultValue={stop.lastMonth ?? ''} />
            </Label>
          </EditForm>
        </Dialog>
      )}
    </section>
  );
}
