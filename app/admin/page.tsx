'use client'
import { FormEvent,useEffect,useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '../../lib/supabase/client'

function validateMedia(file:File):Promise<void>{
 if(!file || !file.size)return Promise.reject(new Error('Select a file for both sides.'))
 if(!['image/jpeg','image/png','image/webp','video/mp4'].includes(file.type))return Promise.reject(new Error('Use JPG, PNG, WebP or MP4.'))
 if(file.size>(file.type==='video/mp4'?20:10)*1024*1024)return Promise.reject(new Error('Maximum size: 20 MB per video, 10 MB per photo.'))
 if(file.type!=='video/mp4')return Promise.resolve()
 return new Promise((resolve,reject)=>{
  const video=document.createElement('video'),url=URL.createObjectURL(file)
  const finish=(error?:string)=>{clearTimeout(timer);video.onloadedmetadata=null;video.onerror=null;video.removeAttribute('src');video.load();URL.revokeObjectURL(url);error?reject(new Error(error)):resolve()}
  const timer=setTimeout(()=>finish('Could not read video duration.'),15000)
  video.preload='metadata';video.onloadedmetadata=()=>finish(Number.isFinite(video.duration)&&video.duration>=10&&video.duration<=60?undefined:'Video must be 10–60 seconds long.')
  video.onerror=()=>finish('Cannot read this MP4 video.');video.src=url
 })
}
function MediaInput({side}:{side:string}){
 const [preview,setPreview]=useState<{url:string;video:boolean}|null>(null)
 useEffect(()=>()=>{if(preview)URL.revokeObjectURL(preview.url)},[preview])
 return <label>{side==='before'?'Before':'After'} photo or video<input name={side} type="file" accept="image/jpeg,image/png,image/webp,video/mp4" required onChange={e=>{const f=e.currentTarget.files?.[0];setPreview(f?{url:URL.createObjectURL(f),video:f.type==='video/mp4'}:null)}}/><small>MP4: 10–60 seconds, max 20 MB. Photos: max 10 MB.</small>{preview&&(preview.video?<video className="mediaPreview" src={preview.url} controls playsInline preload="metadata"/>:<img className="mediaPreview" src={preview.url} alt={side+' preview'}/>)}</label>
}
type Job={id:string;title:string;vehicle:string;service:string;before_path:string;after_path:string}

export default function Admin(){
 const supabase=createClient(),router=useRouter()
 const [ready,setReady]=useState(false),[jobs,setJobs]=useState<Job[]>([]),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[formVersion,setFormVersion]=useState(0)
 async function load(){try{const {data,error}=await supabase.from('jobs').select('*').order('created_at',{ascending:false});if(error)throw error;setJobs((data||[]) as Job[])}catch{setMessage('Cannot load jobs right now. Please try again when the database is available.')}}
 useEffect(()=>{supabase.auth.getUser().then(({data})=>{if(!data.user)router.replace('/login');else{setReady(true);load()}})},[])
 async function upload(file:File,side:string){const safe=file.type==='video/mp4'?'video.mp4':file.name.replace(/[^a-zA-Z0-9._-]/g,'-');const path=`${crypto.randomUUID()}-${side}-${safe}`;const {error}=await supabase.storage.from('job-photos').upload(path,file,{contentType:file.type});if(error)throw error;return path}
 async function publish(e:FormEvent<HTMLFormElement>){
   e.preventDefault();if(busy)return;setBusy(true);setMessage('Validating and uploading media...')
   const form=e.currentTarget,data=new FormData(form)
   const uploaded:string[]=[]
   try{
     await Promise.all([validateMedia(data.get('before') as File),validateMedia(data.get('after') as File)])
     const before=await upload(data.get('before') as File,'before')
     uploaded.push(before)
     const after=await upload(data.get('after') as File,'after')
     uploaded.push(after)
     const {error}=await supabase.from('jobs').insert({title:data.get('title'),vehicle:data.get('vehicle'),service:data.get('service'),description:data.get('description'),before_path:before,after_path:after})
     if(error)throw error
     form.reset();setFormVersion(v=>v+1);setMessage('Job published successfully.');load()
   }catch(error){if(uploaded.length)await supabase.storage.from('job-photos').remove(uploaded).catch(()=>{});const detail=error instanceof Error?error.message:'Unknown error';setMessage(detail.toLowerCase().includes('fetch')?'Cannot reach photo storage. Check your connection and try again later. Your form has not been cleared.':`Upload failed: ${detail}`)}finally{setBusy(false)}
 }
 async function remove(j:Job){
   if(!confirm('Delete this job and its media?'))return
   await supabase.storage.from('job-photos').remove([j.before_path,j.after_path])
   await supabase.from('jobs').delete().eq('id',j.id);load()
 }
 if(!ready)return <main className="loading">Checking admin login...</main>
 return <main>
   <nav className="nav wrap"><a className="brand brandLogo" href="/"><img src="/Neon%20Blue%20Supercar%20Brand%20Logo.png" alt="Jebby Carz PTE LTD"/></a><div className="links"><a href="/gallery">View Gallery</a><button className="linkButton" onClick={async()=>{await supabase.auth.signOut();router.replace('/login')}}>Sign Out</button></div></nav>
   <section className="section wrap"><p className="eyebrow">JOB GALLERY</p><h1 className="sectionTitle">Upload completed work</h1>
   <form className="adminForm" onSubmit={publish}>
     <label>Job title<input name="title" required placeholder="Headlamp restoration"/></label>
     <label>Vehicle<input name="vehicle" required placeholder="BMW 5 Series"/></label>
     <label>Service<select name="service" required><option>Headlamp Repair</option><option>Headlamp Restoration</option><option>Lens Replacement</option><option>DRL Repair</option><option>Water Leakage Repair</option><option>Custom Lighting</option></select></label>
     <label className="wide">Description<textarea name="description" rows={3} placeholder="Optional job details"/></label>
     <MediaInput key={"before"+formVersion} side="before"/><MediaInput key={"after"+formVersion} side="after"/>
     <button className="button primary wide" type="submit" disabled={busy}>{busy?"Uploading...":"Upload & Publish"}</button>
   </form>{message&&<p className="status">{message}</p>}
   <p>For safety, keep copies of your original photos on your phone or another storage service. The CSV backup below contains job details and photo links, not the actual image files.</p><button type="button" className="button" onClick={()=>{const rows=[["Title","Vehicle","Service","Before media URL","After media URL"],...jobs.map(j=>[j.title,j.vehicle,j.service,supabase.storage.from("job-photos").getPublicUrl(j.before_path).data.publicUrl,supabase.storage.from("job-photos").getPublicUrl(j.after_path).data.publicUrl])];const csv=rows.map(row=>row.map(value=>`"${String(value).replace(/"/g,'""')}"`).join(",")).join("\r\n");const blob=new Blob([csv],{type:"text/csv;charset=utf-8"});const link=document.createElement("a");link.href=URL.createObjectURL(blob);link.download="jebby-carz-job-backup.csv";link.click();URL.revokeObjectURL(link.href)}}>Download job list backup (CSV)</button>
   <div className="adminJobs">{jobs.map(j=><div key={j.id}><span><b>{j.title}</b><small>{j.vehicle} · {j.service}</small></span><button onClick={()=>remove(j)}>Delete</button></div>)}</div>
   </section>
 </main>
}
