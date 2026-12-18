import { useState, type FormEvent } from 'react'
import type { Customer } from '../customers/customerApi'
import type { Device, DeviceInput, DeviceType } from './deviceApi'

const types: DeviceType[] = ['MOBILE','TABLET','LAPTOP','DESKTOP','SMARTWATCH','OTHER']
interface Props { customers: Customer[]; device?: Device; onSave: (input: DeviceInput) => Promise<void>; onCancel: () => void }
function DeviceForm({customers,device,onSave,onCancel}:Props) {
 const [values,setValues]=useState({customerId:device?.customerId??'',type:device?.type??'' as DeviceType|string,brand:device?.brand??'',model:device?.model??'',serialNumber:device?.serialNumber??'',color:device?.color??'',description:device?.description??''})
 const [error,setError]=useState(''); const [saving,setSaving]=useState(false)
 function field(name:keyof typeof values,value:string){setValues(v=>({...v,[name]:value}))}
 async function submit(event:FormEvent){event.preventDefault();setError('');if(!values.customerId||!values.type){setError('Choose a customer and device type.');return} setSaving(true);try{const input:DeviceInput={customerId:values.customerId,type:values.type as DeviceType};for(const key of ['brand','model','serialNumber','color','description'] as const) input[key]=values[key].trim()||null;await onSave(input)}catch(e){setError(e instanceof Error?e.message:'Unable to save device.')}finally{setSaving(false)}}
 return <form className="auth-form customer-form" onSubmit={submit}>
  {customers.length===0?<p className="auth-error">No active customers are available. Add an active customer before registering a device.</p>:<label>Customer<select required value={values.customerId} onChange={e=>field('customerId',e.target.value)}><option value="">Select a customer</option>{customers.map(c=><option key={c.id} value={c.id}>{c.name} · {c.phone}</option>)}</select></label>}
  <label>Device type<select required value={values.type} onChange={e=>field('type',e.target.value)}><option value="">Select a type</option>{types.map(t=><option key={t} value={t}>{t[0]+t.slice(1).toLowerCase()}</option>)}</select></label>
  <label>Brand<input maxLength={100} value={values.brand} onChange={e=>field('brand',e.target.value)}/></label><label>Model<input maxLength={100} value={values.model} onChange={e=>field('model',e.target.value)}/></label><label>Serial number<input maxLength={120} value={values.serialNumber} onChange={e=>field('serialNumber',e.target.value)}/></label><label>Color<input maxLength={60} value={values.color} onChange={e=>field('color',e.target.value)}/></label><label>Description<textarea maxLength={2000} value={values.description} onChange={e=>field('description',e.target.value)}/></label>
  {error&&<p className="auth-error" role="alert">{error}</p>}<div className="customer-form-actions"><button className="auth-submit" disabled={saving||customers.length===0}>{saving?'Saving…':'Save device'}</button><button className="customer-cancel" type="button" disabled={saving} onClick={onCancel}>Cancel</button></div>
 </form>
}
export default DeviceForm
