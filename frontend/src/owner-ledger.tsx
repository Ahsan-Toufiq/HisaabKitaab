import {useState} from 'react';
import {money,request,save,today,useResource} from './api';
import {amount,Dialog,EditForm,Feedback,Label,MoneyField,value} from './ui';
type Place={id:string;name:string;units:{id:string;label:string}[]};
type Entry={id:string;property_id:string|null;unit_id:string|null;property:string|null;unit:string|null;category:string;description:string;amount:number;occurred_on:string;month_only:boolean;source:string|null;review:string;version:number;media_type:string|null};
type Summary={category:string;total:number;count:number};
const categories=['Maintenance','Utilities','Commission','Society dues','Lease administration','Mixed property costs','Other'];
async function download(path:string,token:string,name:string){
 const response=await request(path,token);
 const url=URL.createObjectURL(await response.blob());
 const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export function OwnerLedger({token}:{token:string}){
 const [filters,setFilters]=useState({property:'',from:'',to:'',q:'',review:'all'});
 const [page,setPage]=useState(1),[revision,refresh]=useState(0),[error,setError]=useState('');
 const [selected,select]=useState<Entry|'new'|null>(null);
 const query=new URLSearchParams(Object.entries(filters).filter(([,v])=>v));
 const places=useResource<Place[]>('/owner-expenses/options',token);
 const data=useResource<{rows:Entry[];summary:Summary[]}>('/owner-expenses?'+query+'&page='+page,token,revision);
 const change=(k:keyof typeof filters,v:string)=>{setPage(1);setFilters(f=>({...f,[k]:v}))};
 const count=data.data?.summary.reduce((s,r)=>s+r.count,0)??0;
 return <section className="owner-book">
 <div className="owner-heading"><h2>Property expenses</h2><div className="button-row"><button className="button" disabled={!count} onClick={()=>download('/owner-expenses/export?'+query,token,'Owner expenses.csv').catch(e=>setError(e.message))}>Export CSV</button><button className="button primary" onClick={()=>select('new')}>Add entry</button></div></div>
 <div className="owner-filters"><Label title="Property"><select value={filters.property} onChange={e=>change('property',e.target.value)}><option value="">All properties</option><option value="unassigned">Unassigned</option>{places.data?.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Label>
 {(['from','to'] as const).map(k=><Label key={k} title={k==='from'?'From':'Through'}><input type="date" value={filters[k]} onChange={e=>change(k,e.target.value)}/></Label>)}
 <Label title="Search entries"><input type="search" value={filters.q} maxLength={120} onChange={e=>change('q',e.target.value)}/></Label>
 <label><input type="checkbox" checked={filters.review==='open'} onChange={e=>change('review',e.target.checked?'open':'all')}/> Needs review</label></div>
 <Feedback {...data} retry={()=>refresh(v=>v+1)}/><Feedback {...places}/>{error&&<p role="alert">{error}</p>}
 {data.data&&<><div className="owner-summary"><div><small>Total expenses · PKR</small><h2>{money(data.data.summary.reduce((s,r)=>s+r.total,0))}</h2></div>{data.data.summary.map(s=><div key={s.category}><small>{s.category}</small><strong>{money(s.total)}</strong></div>)}</div>
 {count===0?<p>No expenses match this selection.</p>:<><div className="owner-scroll"><table><thead><tr>{['Date','Property / unit','Description','Category','PKR'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{data.data.rows.map(r=><tr key={r.id}><td>{r.month_only?r.occurred_on.slice(0,7):r.occurred_on}</td><td>{r.property??'Unassigned'}{r.unit&&' · '+r.unit}</td><td><button className="owner-link" onClick={()=>select(r)}>{r.description}</button>{r.review&&<small className="owner-review">Needs review</small>}</td><td>{r.category}</td><td>{money(r.amount)}</td></tr>)}</tbody></table></div><div className="button-row"><button className="button" disabled={page===1} onClick={()=>setPage(page-1)}>Previous</button><span>Page {page} of {Math.ceil(count/25)}</span><button className="button" disabled={page*25>=count} onClick={()=>setPage(page+1)}>Next</button></div></>}</>}
 {selected&&<OwnerForm token={token} places={places.data??[]} initialProperty={filters.property} row={selected==='new'?undefined:selected} close={()=>select(null)} saved={()=>{select(null);refresh(v=>v+1)}}/>}</section>
}
function OwnerForm({token,places,initialProperty,row,close,saved}:{token:string;places:Place[];initialProperty:string;row?:Entry;close:()=>void;saved:()=>void}){
 const [property,setProperty]=useState(row?.property_id??(initialProperty==='unassigned'?'':initialProperty)),[error,setError]=useState('');
 const history=useResource<{name:string;action:string;created_at:string}[]>(row?'/owner-expenses/'+row.id+'/history':null,token);
 return <Dialog title={row?'Expense details':'Add property expense'} close={close}>
 {row?.source&&<p className="quiet">{row.source}</p>}
 <EditForm submit={async(f,key)=>{
 const body={propertyId:property||null,unitId:value(f,'unit')||null,date:value(f,'date'),monthOnly:f.has('monthOnly'),category:value(f,'category'),description:value(f,'description'),amount:amount(f),review:value(f,'review'),version:row?.version};
 await save('/owner-expenses'+(row?'/'+row.id:''),token,row?'PATCH':'POST',body,key);saved();
 }}>
 <Label title="Property"><select value={property} onChange={e=>setProperty(e.target.value)}><option value="">Unassigned</option>{places.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Label>
 <Label title="Unit"><select name="unit" key={property} defaultValue={row?.property_id===property?row.unit_id??'':''}><option value="">Whole property</option>{places.find(p=>p.id===property)?.units.map(u=><option key={u.id} value={u.id}>{u.label}</option>)}</select></Label>
 <Label title="Date"><input type="date" name="date" required defaultValue={row?.occurred_on??today()}/></Label>
 <label><input type="checkbox" name="monthOnly" defaultChecked={row?.month_only}/> Only the month is known</label>
 <Label title="Category"><select name="category" defaultValue={row?.category}>{categories.map(c=><option key={c}>{c}</option>)}</select></Label>
 <Label title="Description"><textarea name="description" required maxLength={1500} defaultValue={row?.description}/></Label><MoneyField initial={row?(row.amount/100).toFixed(2):undefined}/>
 <Label title="Review note" hint="Clear this note when the entry is confirmed."><textarea name="review" maxLength={500} defaultValue={row?.review}/></Label></EditForm>
 {row&&<><h3>Receipt</h3>{row.media_type&&<button className="button" onClick={()=>download('/owner-expenses/'+row.id+'/receipt',token,'Receipt.'+(row.media_type==='application/pdf'?'pdf':'jpg')).catch(e=>setError(e.message))}>Download receipt</button>}
 <EditForm label={row.media_type?'Replace receipt':'Attach receipt'} submit={async f=>{const file=f.get('receipt') as File;if(!file?.size||file.size>5242880)throw Error('Choose a file up to 5 MB.');await request('/owner-expenses/'+row.id+'/receipt',token,{method:'PUT',body:file,headers:{'Content-Type':file.type}});saved()}}><Label title="PDF or image"><input type="file" accept="application/pdf,image/jpeg,image/png" name="receipt" required/></Label></EditForm>
 {error&&<p role="alert">{error}</p>}<details><summary>Entry history</summary>{history.data?.map((h,i)=><p key={i}>{h.created_at.slice(0,10)} · {h.name} · {h.action.split('.').pop()}</p>)}{row.source&&<p>Imported from {row.source}</p>}</details></>}</Dialog>
}
