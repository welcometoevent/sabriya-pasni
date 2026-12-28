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
