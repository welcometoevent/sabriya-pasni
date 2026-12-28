// All encoding and decoding occurs in the browser. Never send ticket codes or images to a QR service.
const pattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function encodeTicket(code){if(typeof code!=='string'||!pattern.test(code))throw Error('Invalid ticket code');return 'WTE:TICKET:1:'+code.toLowerCase()}
export function decodeTicket(value){if(typeof value!=='string'||!value.startsWith('WTE:TICKET:1:'))return null;const code=value.slice(13);return pattern.test(code)?code.toLowerCase():null}
let encoder,decoder;
async function getEncoder(){return encoder??=import('https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/+esm').then(m=>m.default).catch(e=>{encoder=null;throw e})}
async function getDecoder(){return decoder??=import('https://cdn.jsdelivr.net/npm/jsqr@1.4.0/+esm').then(m=>m.default).catch(e=>{decoder=null;throw e})}
export async function drawTicket(canvas,code){
 const qr=(await getEncoder())(0,'M');qr.addData(encodeTicket(code));qr.make();
 const count=qr.getModuleCount(),scale=6,quiet=4;canvas.width=canvas.height=(count+quiet*2)*scale;
 const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.fillStyle='#000';
 for(let y=0;y<count;y++)for(let x=0;x<count;x++)if(qr.isDark(y,x))context.fillRect((x+quiet)*scale,(y+quiet)*scale,scale,scale);
 canvas.dataset.ready="true";
}
export async function readTicketImage(source,width,height){
 if(!width||!height||width>16000||height>16000)throw Error('Invalid image dimensions');
 const scale=Math.min(1,1000/Math.max(width,height)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
 const context=canvas.getContext('2d',{willReadFrequently:true});context.drawImage(source,0,0,canvas.width,canvas.height);const {data}=context.getImageData(0,0,canvas.width,canvas.height);
 const qr=(await getDecoder())(data,canvas.width,canvas.height,{inversionAttempts:'attemptBoth'});return qr?decodeTicket(qr.data):null;
}
