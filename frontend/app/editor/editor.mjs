import {connect,el} from '../runtime.mjs';
import {templates,designOf,localField,utcFromLocal,renderInvitation,themeMotion,validateMedia} from '../design.mjs';
let db,user,event,selected,existingImage=null,localImage=null,file=null,remove=false,saving=false,photoVersion=0,photoChecking=false;
const id=new URLSearchParams(location.search).get('event');
const notice=(message,error=false)=>{el('notice').textContent=message;el('notice').className=error?'error':''};
const validId=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function markTemplates(){for(const b of el('templates').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.id===selected))}
function fields(){
 return {title:el('title').value.trim(),venue:el('venue').value.trim(),description:el('description').value.trim(),starts_at:utcFromLocal(el('date').value,el('timezone').value.trim()),timezone:el('timezone').value.trim(),template_id:selected,accent_color:el('accent').value,font_key:el('font').value,access_mode:el('access').value,shared_max_guests:Number(el('limit').value)}
}
function preview(motion=false){
 let e;try{e=fields()}catch{e={title:el('title').value,venue:el('venue').value,description:el('description').value,template_id:selected,accent_color:el('accent').value,font_key:el('font').value}}
 el('sharedSettings').hidden=el('access').value!=='shared_link';el('limit').disabled=el('sharedSettings').hidden;
 renderInvitation(el('preview'),e,{image:remove?null:localImage||existingImage,motion:motion===true});
 el('replayMotion').hidden=!themeMotion(selected);

}
function photoClear(){if(localImage)URL.revokeObjectURL(localImage);localImage=null;file=null;el('photo').value=''}
async function signature(file){
 const bytes=new Uint8Array(await file.slice(0,12).arrayBuffer());
 if(file.type==='image/jpeg')return bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
 if(file.type==='image/png')return [137,80,78,71,13,10,26,10].every((b,i)=>bytes[i]===b);
 return String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP';
}
async function initialize(){
 try{
 if(!id||!validId.test(id))throw Error('Choose an event from My events.');
 db=await connect();const auth=await db.auth.getUser();if(!auth.data.user)throw Error('Sign in from My events first.');user=auth.data.user;
 db.auth.onAuthStateChange((authEvent,session)=>{if(authEvent==='PASSWORD_RECOVERY'||session?.user?.id!==user?.id){event=null;user=null;photoVersion++;el('workspace').hidden=true;el('guestLink').hidden=true;el('editor').reset();el('preview').replaceChildren();photoClear();existingImage=null;notice('Session changed. Return to My events and sign in again.',true)}});
 const result=await db.from('events').select('id,title,venue,description,starts_at,timezone,status,access_mode,template_id,accent_color,font_key,cover_path,shared_max_guests').eq('id',id).eq('owner_id',user.id).maybeSingle();
 if(result.error||!result.data)throw Error('Event not found or unavailable.');const current=await db.auth.getUser();if(!user||current.data.user?.id!==user.id)throw Error('Session changed.');event=result.data;
 if(['archived','cancelled'].includes(event.status))throw Error('This event is no longer active.');
 el('cancelEvent').hidden=event.status!=='published';
 const d=designOf(event);selected=d.template_id;
 for(const key of ['title','venue','description','timezone'])el(key).value=event[key]||'';
 el('date').value=localField(event.starts_at,event.timezone);el('accent').value=d.accent_color;el('font').value=d.font_key;el('access').value=event.access_mode;el('limit').value=event.shared_max_guests;
 const zones=['UTC',...Intl.supportedValuesOf('timeZone')];if(!zones.includes(event.timezone))zones.push(event.timezone);
 for(const z of zones){const option=document.createElement('option');option.value=z;el('zones').append(option)}
 let currentCollection='',choices;
 for(const t of templates){if(t.collection!==currentCollection){currentCollection=t.collection;const group=document.createElement('div');group.className='template-collection';const heading=document.createElement('h3');heading.textContent=currentCollection;choices=document.createElement('div');choices.className='template-choices';group.append(heading,choices);el('templates').append(group)}const b=document.createElement('button');b.type='button';b.className='template-choice';b.dataset.id=t.id;const swatch=document.createElement('span');swatch.className='template-thumbnail invitation-card template-'+t.id+' font-'+t.font;swatch.style.setProperty('--event-accent',t.accent);swatch.setAttribute('aria-hidden','true');const sample=document.createElement('span');sample.className='invitation-content';const lettering=document.createElement('span');lettering.className='thumbnail-lettering';lettering.textContent='You’re invited';sample.append(lettering);swatch.append(sample);const name=document.createElement('span');name.textContent=t.label;const desc=document.createElement('small');desc.textContent=t.description;b.append(swatch,name,desc);b.onclick=()=>{selected=t.id;el('accent').value=t.accent;el('font').value=t.font;markTemplates();preview(true)};choices.append(b)}
 if(event.cover_path){const signed=await db.storage.from('event-covers').createSignedUrl(event.cover_path,600);existingImage=signed.error?null:signed.data.signedUrl}
 if(!event)throw Error('Session changed.');markTemplates();preview();el('workspace').hidden=false;el('guestLink').href='../invitations/?event='+encodeURIComponent(id);el('guestLink').hidden=false;notice(event.status==='published'?'Published event · saved changes will be visible to guests.':'Draft event · not visible to guests.');
 }catch(e){notice(e.message,true)}
}
el('editor').addEventListener('input',()=>preview());
el('replayMotion').onclick=()=>preview(true);
el('photo').onchange=async()=>{
 const version=++photoVersion,next=el('photo').files[0];photoClear();if(!next){photoChecking=false;preview();return}
 photoChecking=true;el('save').disabled=true;try{validateMedia(next);const valid=await signature(next);if(version!==photoVersion)return;if(!valid)throw Error('The image content does not match its file type.');file=next;remove=false;localImage=URL.createObjectURL(file);preview()}catch(e){if(version===photoVersion){notice(e.message,true);preview()}}finally{if(version===photoVersion){photoChecking=false;el('save').disabled=saving}}
};
el('removePhoto').onclick=()=>{photoVersion++;photoChecking=false;photoClear();el('save').disabled=saving;remove=true;preview()};
for(const mode of ['desktop','mobile'])el(mode).onclick=()=>{el('previewWidth').classList.toggle('mobile',mode==='mobile');el('desktop').setAttribute('aria-pressed',String(mode==='desktop'));el('mobile').setAttribute('aria-pressed',String(mode==='mobile'))};
el('editor').onsubmit=async e=>{
 e.preventDefault();if(saving||photoChecking||!event)return;saving=true;el('save').disabled=true;el('archive').disabled=true;el('cancelEvent').disabled=true;
 let newlyUploaded=null;
 try{
  const values=fields();if(!values.title)throw Error('Enter an event title.');
  if(file&&!remove){
   const ext=validateMedia(file);newlyUploaded=id+'/'+crypto.randomUUID()+'.'+ext;
   const upload=await db.storage.from('event-covers').upload(newlyUploaded,file,{contentType:file.type,upsert:false});
   if(upload.error)throw Error('Cover upload failed. Try again.');values.cover_path=newlyUploaded;
  }else if(remove)values.cover_path=null;
  const {data,error}=await db.from('events').update(values).eq('id',id).eq('owner_id',user.id).in('status',['draft','published']).select('id,cover_path').maybeSingle();
  if(error||!data||!event)throw Error('Unable to save event. Reopen the editor and verify your changes before retrying.');
  // Do not delete a prior object automatically: another editor may still need it.
  // Orphaned/private media cleanup is a separate retention task.
  event={...event,...values};
  if(remove){existingImage=null;remove=false}
  if(newlyUploaded){const signed=await db.storage.from('event-covers').createSignedUrl(newlyUploaded,600);existingImage=signed.error?null:signed.data.signedUrl}
  photoClear();preview();notice('Event saved.');
 }catch(e){notice(e.message+(newlyUploaded?' Uploaded media may remain private until cleanup.':''),true)}
 finally{saving=false;el('save').disabled=false;el('archive').disabled=false;el('cancelEvent').disabled=false}
};
el('archive').onclick=async()=>{
 if(saving||!event||!confirm('Archive this event? Guests will no longer be able to access it.'))return;
 saving=true;el('save').disabled=true;el('archive').disabled=true;el('cancelEvent').disabled=true;
 try{const {data,error}=await db.from('events').update({status:'archived'}).eq('id',id).eq('owner_id',user.id).eq('status',event.status).select('id').maybeSingle();if(error||!data)throw Error('Could not archive event.');location.href='../'}catch(e){notice(e.message,true);saving=false;el('save').disabled=false;el('archive').disabled=false;el('cancelEvent').disabled=false}
};
el('cancelEvent').onclick=async()=>{
 if(saving||event?.status!=='published'||!confirm('Cancel this event? Guest access will stop and opted-in guests will be queued for simulated cancellation notices. No real messages will be sent.'))return;
 saving=true;el('save').disabled=true;el('archive').disabled=true;el('cancelEvent').disabled=true;
 try{const {data,error}=await db.from('events').update({status:'cancelled'}).eq('id',id).eq('owner_id',user.id).eq('status','published').select('id').maybeSingle();if(error||!data)throw Error('Could not cancel event.');location.href='../'}catch(e){notice(e.message,true);saving=false;el('save').disabled=false;el('archive').disabled=false;el('cancelEvent').disabled=false}
};
initialize();
