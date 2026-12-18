import type { ApiRequestOptions } from '../lib/api'
export type RepairStatus='RECEIVED'|'DIAGNOSING'|'WAITING_FOR_APPROVAL'|'APPROVED'|'WAITING_FOR_PARTS'|'IN_PROGRESS'|'REPAIRED'|'READY_FOR_PICKUP'|'COMPLETED'|'CANCELLED'
export interface RepairDiagnosis {technician:{id:string;name:string}|null}
export interface Diagnosis {id:string;findings:string;recommendedFix:string|null;internalNotes:string|null;archivedAt:string|null;technician:{id:string;name:string}|null}
export interface DiagnosisInput {findings:string;recommendedFix:string|null;internalNotes:string|null}
export interface Repair {id:string;ticketNumber:string;publicTrackingId:string;title:string;problemDescription:string;status:RepairStatus;receivedAt:string;expectedAt:string|null;completedAt:string|null;estimatedCost:string|null;finalCost:string|null;createdAt:string;updatedAt:string;customer:{id:string;name:string};device:{id:string;type:string;brand:string|null;model:string|null;serialNumber:string|null};diagnosis:RepairDiagnosis|RepairDiagnosis[]|null}
export interface RepairList {data:Repair[];meta:{page:number;limit:number;total:number;totalPages:number}}
export interface RepairInput {deviceId?:string;title?:string;problemDescription?:string;expectedAt?:string|null;technicianId?:string|null}
type Request=<T>(path:string,options?:Omit<ApiRequestOptions,'token'>)=>Promise<T>
const route=(shop:string,id?:string,suffix='')=>`/shops/${encodeURIComponent(shop)}/repairs${id?`/${encodeURIComponent(id)}`:''}${suffix}`
export async function generateTrackingLink(request:Request,shopId:string,repairId:string):Promise<string>{
 const errorMessage='Unable to generate a tracking link. Please try again.'
 try{
  const result=await request<unknown>(route(shopId,repairId,'/tracking-link'),{method:'POST'})
  if(typeof result!=='object'||result===null||!('trackingUrl'in result)||typeof result.trackingUrl!=='string')throw new Error(errorMessage)
  const url=new URL(result.trackingUrl,window.location.origin)
  if(url.origin!==window.location.origin||url.pathname!=='/track'||url.search||!url.hash)throw new Error(errorMessage)
  return url.href
 }catch{
  throw new Error(errorMessage)
 }
}
export function listRepairs(request:Request,shop:string,q:{page:number;limit:number;search:string;status:string;customerId:string;deviceId:string}){const p=new URLSearchParams({page:String(q.page),limit:String(q.limit)});for(const k of ['search','status','customerId','deviceId'] as const)if(q[k])p.set(k,q[k]);return request<RepairList>(`${route(shop)}?${p}`)}
export const getRepair=(r:Request,s:string,id:string)=>r<Repair>(route(s,id))
export const createRepair=(r:Request,s:string,input:RepairInput)=>r<Repair>(route(s),{method:'POST',body:input})
export const updateRepair=(r:Request,s:string,id:string,input:RepairInput)=>r<Repair>(route(s,id),{method:'PATCH',body:input})
export const setRepairStatus=(r:Request,s:string,id:string,status:RepairStatus)=>r<Repair>(route(s,id,'/status'),{method:'PATCH',body:{status}})
export const cancelRepair=(r:Request,s:string,id:string)=>r<Repair>(route(s,id),{method:'DELETE'})
const diagnosisRoute=(shop:string,repair:string)=>`${route(shop,repair)}/diagnosis`
export const getDiagnosis=(r:Request,s:string,id:string)=>r<Diagnosis>(diagnosisRoute(s,id))
export const createDiagnosis=(r:Request,s:string,id:string,input:DiagnosisInput)=>r<Diagnosis>(diagnosisRoute(s,id),{method:'POST',body:input})
export const updateDiagnosis=(r:Request,s:string,id:string,input:DiagnosisInput)=>r<Diagnosis>(diagnosisRoute(s,id),{method:'PATCH',body:input})
export const archiveDiagnosis=(r:Request,s:string,id:string)=>r<Diagnosis>(diagnosisRoute(s,id),{method:'DELETE'})
export const repairStatuses:RepairStatus[]=['RECEIVED','DIAGNOSING','WAITING_FOR_APPROVAL','APPROVED','WAITING_FOR_PARTS','IN_PROGRESS','REPAIRED','READY_FOR_PICKUP','COMPLETED','CANCELLED']
export const nextStatuses:Record<RepairStatus,RepairStatus[]>={RECEIVED:['DIAGNOSING','CANCELLED'],DIAGNOSING:['WAITING_FOR_APPROVAL','WAITING_FOR_PARTS','IN_PROGRESS','CANCELLED'],WAITING_FOR_APPROVAL:['APPROVED','CANCELLED'],APPROVED:['WAITING_FOR_PARTS','IN_PROGRESS','CANCELLED'],WAITING_FOR_PARTS:['IN_PROGRESS','CANCELLED'],IN_PROGRESS:['WAITING_FOR_PARTS','REPAIRED','CANCELLED'],REPAIRED:['READY_FOR_PICKUP','IN_PROGRESS'],READY_FOR_PICKUP:['COMPLETED','IN_PROGRESS'],COMPLETED:[],CANCELLED:[]}
