import {useState} from 'react';
import {fetchPdf,useResource} from './api';
import {EditForm,Feedback,Label} from './ui';

const names: Record<string,string> = {workspace:'Workspace and access',tenancy:'Properties and leases',billing:'Billing and payments',utilities:'Shared utilities',deposits:'Security deposits',documents:'Documents and invoices',history:'Audit and imports',owner:'Owner expenses'};
export function WorkspaceExport({token}:{token:string}) {
  const {data,loading,error}=useResource<Record<string,string[]>>('/workspace-export/catalog',token);
  const [scope,setScope]=useState('all');
  return <section className="workspace-export"><h2>Workspace data</h2>
    <p>Download CSV tables in a ZIP. Document exports include the original files.</p>
    <Feedback loading={loading} error={error}/>
    {data && <EditForm label="Download export" submit={async ()=>{
      const {blob,filename}=await fetchPdf('/workspace-export?scope='+encodeURIComponent(scope),token,'GET',new AbortController().signal);
      const url=URL.createObjectURL(blob), link=document.createElement('a');
      link.href=url;link.download=filename || 'estate-journal-'+scope+'.zip';link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
    }}><Label title="Export selection"><select value={scope} onChange={e=>setScope(e.target.value)}>
      <option value="all">Entire workspace</option>
      {Object.entries(data).map(([name,tables])=><optgroup key={name} label={names[name] ?? name}>
        <option value={name}>All {(names[name] ?? name).toLowerCase()}</option>
        {tables.map(t=><option key={t} value={t}>{t.replaceAll('_',' ')}</option>)}
      </optgroup>)}
    </select></Label></EditForm>}
  </section>;
}
