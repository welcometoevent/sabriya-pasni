// Only clones the site's original sample cards; no user data or new network calls.
const dialog=document.getElementById('templateDialog');
const art=document.getElementById('templateDialogArt');
const heading=document.getElementById('templateDialogTitle');
let opener;
for(const button of document.querySelectorAll('.collection-choice')){
 button.addEventListener('click',()=>{
  const card=button.querySelector('.invitation-card');
  if(!card||!dialog||typeof dialog.showModal!=='function')return;
  opener=button;heading.textContent=button.dataset.previewLabel;
  art.replaceChildren(card.cloneNode(true));
  dialog.showModal();
  document.getElementById('closeTemplateDialog').focus();
 });
}
for(const id of ['closeTemplateDialog','backToTemplates'])document.getElementById(id).addEventListener('click',()=>dialog.close());
dialog.addEventListener('close',()=>{art.replaceChildren();opener?.focus()});

// A single compact row with a discrete style switch and one-collection navigation.
const track=document.getElementById('collectionTrack');
const previous=document.getElementById('galleryPrev');
const next=document.getElementById('galleryNext');
const position=document.getElementById('galleryPosition');
const tiles=[...track.querySelectorAll('.collection-tile')];
const styleButtons=[...document.querySelectorAll('[data-gallery-style]')];
function refreshGallery(){
 const left=track.getBoundingClientRect().left;
 const right=left+track.clientWidth;
 const visible=tiles.map((tile,index)=>({index,rect:tile.getBoundingClientRect()})).filter(({rect})=>rect.right>left+2&&rect.left<right-2);
 previous.disabled=track.scrollLeft<=2;
 next.disabled=track.scrollLeft>=track.scrollWidth-track.clientWidth-2;
 if(visible.length)position.textContent=(visible[0].index+1)+(visible.length>1?'–'+(visible.at(-1).index+1):'')+' of '+tiles.length;
}
function slide(direction){
 const step=tiles.length>1?tiles[1].offsetLeft-tiles[0].offsetLeft:track.clientWidth;
 track.scrollBy({left:direction*step,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
}
previous.addEventListener('click',()=>slide(-1));
next.addEventListener('click',()=>slide(1));
for(const control of styleButtons)control.addEventListener('click',()=>{
 const style=control.dataset.galleryStyle;
 for(const button of styleButtons)button.setAttribute('aria-pressed',String(button===control));
 for(const choice of track.querySelectorAll('.collection-choice'))choice.hidden=choice.dataset.style!==style;
 refreshGallery();
});
track.addEventListener('scroll',refreshGallery,{passive:true});
window.addEventListener('resize',refreshGallery);
refreshGallery();
