// Shared, original invitation renderer. All organizer text uses textContent.
export const templates=Object.freeze([
 {id:'classic',collection:'Classic',label:'Ivory Botanicals',description:'Artistic • ivory and gold stationery',accent:'#a57d48',font:'serif'},
 {id:'classic-minimal',collection:'Classic',label:'Ivory Letterpress',description:'Simple • timeless elegance',accent:'#86536b',font:'serif'},
 {id:'summit',collection:'Summit',label:'Teal Architecture',description:'Artistic • geometric design',accent:'#155b66',font:'sans'},
 {id:'summit-minimal',collection:'Summit',label:'Editorial',description:'Simple • modern professional',accent:'#155b66',font:'sans'},
 {id:'garden',collection:'Garden',label:'Watercolor Garden',description:'Artistic • botanical design',accent:'#426b51',font:'serif'},
 {id:'garden-minimal',collection:'Garden',label:'Sage Linen',description:'Simple • natural elegance',accent:'#426b51',font:'serif'},
 {id:'celebration',collection:'Celebration',label:'Confetti Party',description:'Artistic • festive ribbons',accent:'#b34c27',font:'modern'},
 {id:'celebration-minimal',collection:'Celebration',label:'Peach Pop',description:'Simple • playful typography',accent:'#b34c27',font:'modern'},
 {id:'midnight',collection:'Midnight',label:'Midnight Botanicals',description:'Artistic • champagne botanical stationery',accent:'#c9b581',font:'modern'},
 {id:'midnight-minimal',collection:'Midnight',label:'Evening Formal',description:'Simple • dark elegance',accent:'#b3a0e5',font:'modern'},
 {id:'heritage',collection:'Heritage',label:'Marigold & Lotus',description:'Artistic • cultural celebrations',accent:'#9b4a28',font:'serif'},
 {id:'heritage-minimal',collection:'Heritage',label:'Warm Ivory',description:'Simple • traditional elegance',accent:'#9b4a28',font:'serif'}
]);
export const fontKeys=['serif','sans','modern'];
export function designOf(x={}){
 const t=templates.find(t=>t.id===x.template_id)||templates[0];
 return {template_id:t.id,accent_color:typeof x.accent_color==='string'&&/^#[0-9a-f]{6}$/i.test(x.accent_color)?x.accent_color:t.accent,font_key:fontKeys.includes(x.font_key)?x.font_key:t.font};
}
function partsAt(date,zone){
 const map={};for(const p of new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date))map[p.type]=p.value;
 return map;
}
export function localField(instant,zone){
 const p=partsAt(new Date(instant),zone);
 return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute;
}
export function utcFromLocal(local,zone){
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local))throw Error('Choose an event date and time.');
 const base=Date.parse(local+':00Z');
 if(!Number.isFinite(base)||new Date(base).toISOString().slice(0,16)!==local)throw Error('Invalid date.');
 const offsets=new Set();
 // Sample around the requested day to identify both offsets during DST shifts.
 for(const hours of [-36,-24,-12,0,12,24,36]){
  const point=base+hours*3600000;const displayed=Date.parse(localField(point,zone)+':00Z');offsets.add(displayed-point);
 }
 const matches=[...offsets].map(offset=>base-offset).filter(t=>localField(t,zone)===local);
 if(matches.length!==1)throw Error('This local time is unavailable or ambiguous due to a clock change. Choose a different time.');
 return new Date(matches[0]).toISOString();
}
export function eventLabel(starts,zone){
 if(!starts)return 'Date and time to be announced';
 try{return new Intl.DateTimeFormat(undefined,{timeZone:zone,weekday:'long',month:'long',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(new Date(starts))}catch{return 'Date and time to be announced'}
}
export function themeMotion(templateId){
 return ({classic:'reveal',summit:'slide',garden:'bloom',celebration:'celebrate',midnight:'glow',heritage:'reveal'})[templateId]||null;
}
export function renderInvitation(root,event,{image=null,greeting='',motion=true}={}){
 const d=designOf(event);root.className='invitation-card template-'+d.template_id+' font-'+d.font_key;
 root.style.setProperty('--event-accent',d.accent_color);
 root.replaceChildren();
 const content=document.createElement('div');content.className='invitation-content';const effect=motion&&themeMotion(d.template_id);if(effect)content.classList.add('theme-motion','motion-'+effect);
 const kicker=document.createElement('p');kicker.className='invitation-kicker';kicker.textContent="You're invited";
 const heading=document.createElement('h1');heading.textContent=event.title||'Your event title';
 const when=document.createElement('p');when.className='invitation-date';when.textContent=eventLabel(event.starts_at,event.timezone);
 content.append(kicker,heading,when);
 if(event.venue){const p=document.createElement('p');p.className='invitation-venue';p.textContent=event.venue;content.append(p)}
 if(image){const img=document.createElement('img');img.className='invitation-photo';img.src=image;img.alt='Event cover';img.referrerPolicy='no-referrer';root.append(img)}
 if(greeting){const p=document.createElement('p');p.textContent=greeting;content.append(p)}
 if(event.description){const p=document.createElement('p');p.className='invitation-description';p.textContent=event.description;content.append(p)}
 root.append(content);
}
export const mediaTypes=Object.freeze({'image/jpeg':'jpg','image/png':'png','image/webp':'webp'});
export function validateMedia(file){
 if(!file||!Object.hasOwn(mediaTypes,file.type)||!Number.isFinite(file.size)||file.size<=0||file.size>5*1024*1024)throw Error('Choose a JPG, PNG or WebP image of at most 5 MB.');
 return mediaTypes[file.type];
}
export function newCapability(){return Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('')}
export function parseInvitationFragment(fragment){
 const token=fragment.replace(/^#/,'');const shared=token.startsWith('s-');const value=shared?token.slice(2):token;
 if(!/^[a-f0-9]{64}$/.test(value))return null;return {shared,token:value};
}
export function sharedInviteLink(token,origin=location.origin){
 if(!/^[a-f0-9]{64}$/.test(token))throw Error('Invalid share link.');
 return new URL('/invite/#s-'+token,origin).href;
}
