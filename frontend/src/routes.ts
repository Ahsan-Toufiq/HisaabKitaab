import type { User } from './api';
export const paths={dashboard:'/dashboard',ledger:'/ledgers',billing:'/billing',properties:'/properties',accounts:'/access',audit:'/logs'} as const;
export type Tab=keyof typeof paths;
export const clean=(path:string)=>path.replace(/\.html$/,'').replace(/\/$/,'')||'/';
export function allowed(user:User,tab:Tab){
  if(user.role==='platform')return tab==='accounts';
  if(user.role==='resident')return tab==='dashboard'||tab==='ledger';
  return user.role==='admin'||(tab!=='accounts'&&tab!=='audit');
}
export function destination(user:User,path:string){
  if(user.role==='platform')return '/admin';
  const tab=(Object.keys(paths) as Tab[]).find(t=>paths[t]===clean(path));
  return tab&&allowed(user,tab)?paths[tab]:paths.dashboard;
}
export function returnPath(search:string){
  const target=new URLSearchParams(search).get('next');
  return Object.values(paths).find(p=>p===target);
}
