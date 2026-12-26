import { useState } from 'react';
import { UtilityTemplateForm } from './utility-template-form';
import { BillEditor } from './shared-expenses';
import { can, monthLabel, save, useResource, type Page } from './api';
import type { Detail } from './shared-bill-model';
import type { ScreenProps } from './properties';
import { Dialog, EditForm, Feedback, Label, PageNav, value } from './ui';
type Rule = {
  id: string;
  ruleId: string;
  fresh: boolean;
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
  view,
}: { view: 'rules' | 'variable' } & ScreenProps) {
  const [page, setPage] = useState(1),
    [id, select] = useState(''),
    [newRule, create] = useState(false),
    [stop, end] = useState<Rule>();
  const token = session.token;
  const rules = useResource<Page<Rule>>(
    '/utility-rules?month=' + month + '&view=' + (view === 'rules' ? 'all' : 'due') + '&page=' + page,
    token,
    revision,
  );
  const [series, setSeries] = useState('');
  const [modify, setModify] = useState(false);
  const [fresh, setFresh] = useState(false);
  const source = useResource<Detail>(
    id ? '/utility-templates/' + series + '?month=' + month : null,
    token,
    revision,
  );
  const done = () => {
    select('');
    setModify(false);
    create(false);
    end(undefined);
    refresh();
    notify('Utility schedule updated.');
  };
  return (
    <section className="line-section">
      <div className="section-heading">
        <h3>{view === 'rules' ? 'Monthly utility rules' : 'Metered utilities'}</h3>
        {view === 'rules' && session.user.role === 'admin' && (
          <button className="button" onClick={() => create(true)}>
            New monthly utility rule
          </button>
        )}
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
                setFresh(r.fresh);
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
      {(newRule || id) && (
        <Dialog
          title={
            newRule ? 'New monthly utility rule' : modify ? 'Edit monthly split' : 'Monthly utility entry'
          }
          close={() => {
            create(false);
            select('');
          }}
        >
          {newRule ? (
            <UtilityTemplateForm token={token} month={month} done={done} />
          ) : source.data && modify ? (
            <UtilityTemplateForm token={token} initial={source.data} month={month} done={done} />
          ) : source.data ? (
            <BillEditor
              ruleId={series}
              fresh={fresh}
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
