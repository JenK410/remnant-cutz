const $=s=>document.querySelector(s);
const safe=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dayNames=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const timeLabel=t=>{if(!t)return'';const[h,m]=t.split(':').map(Number);return`${h%12||12}:${String(m).padStart(2,'0')} ${h<12?'AM':'PM'}`};
const localToday=()=>{const d=new Date(),off=d.getTimezoneOffset()*60000;return new Date(d-off).toISOString().slice(0,10)};
let serviceData=[];

async function loadServices(){
  const grid=$('#service-grid'),serviceSelect=$('#service');
  if(!grid&&!serviceSelect)return;
  try{
    const r=await fetch('/api/services'),services=await r.json();
    if(!r.ok)throw new Error('Services are temporarily unavailable.');
    serviceData=services;
    if(grid){
      const pics={'haircut-beard':'/images/haircut.jpg','bald-beard':'/images/bald-beard.jpg','cutz':'/images/cutz.jpg'},labels=['THE FULL LOOK','THE REFINED FINISH','THE CUT'];
      grid.innerHTML=services.map((s,i)=>`<article class="service-card"><img src="${pics[s.id]||pics.cutz}" alt="${safe(s.name)} at Remnant Cutz"><div class="service-info"><span class="service-index">0${i+1} / ${labels[i]||'THE SERVICE'}</span><h3>${safe(s.name)}</h3><p>${safe(s.description)}</p><div class="service-foot"><span>Starting at <b>$${Number(s.starting_price).toFixed(0)}</b></span><a href="https://jonthebarber4.booksy.com/a/" aria-label="Request a ${safe(s.name)} appointment"></a></div></div></article>`).join('');
    }
    if(serviceSelect){
      for(const s of services){const o=document.createElement('option');o.value=s.id;o.textContent=`${s.name} · from $${Number(s.starting_price).toFixed(0)}`;serviceSelect.append(o)}
      const requested=new URLSearchParams(location.search).get('service');if(services.some(s=>s.id===requested))serviceSelect.value=requested;
      syncPrice();serviceSelect.addEventListener('change',syncPrice);
    }
  }catch(e){if(grid)grid.innerHTML='<p class="field-hint">The service menu is temporarily unavailable. Please check back shortly.</p>'}
}
function syncPrice(){const select=$('#service'),note=$('#service-price-note');if(!select||!note)return;const s=serviceData.find(x=>x.id===select.value);note.textContent=s?`Starting at $${Number(s.starting_price).toFixed(0)} · final price confirmed during consultation.`:'Starting prices are confirmed during your consultation.'}

async function loadHours(){const list=$('#hours-list');if(!list)return;try{const r=await fetch('/api/hours'),rows=await r.json();if(!r.ok)throw new Error('Hours unavailable');list.innerHTML='<h3>Business hours</h3>'+rows.map(row=>`<div class="hours-row"><span class="hours-day">${dayNames[row.day_of_week]}</span><span class="hours-time ${row.windows.length?'':'closed'}">${row.windows.length?row.windows.map(w=>`${timeLabel(w[0])} – ${timeLabel(w[1])}`).join('<br>'):'Closed'}</span></div>`).join('')}catch{list.innerHTML='<p class="field-hint">Please contact us for current hours.</p>'}}

async function loadOpenDates(dateInput){dateInput.innerHTML='<option value="">Checking available dates…</option>';dateInput.disabled=true;try{const r=await fetch('/api/calendar?days=60'),data=await r.json();if(!r.ok)throw new Error(data.error);dateInput.innerHTML='<option value="">Select an available date</option>';for(const day of data.dates||[]){const o=document.createElement('option');o.value=day.date;o.textContent=day.label;dateInput.append(o)}}catch(e){dateInput.innerHTML='<option value="">Live availability unavailable</option>';dateInput.title=e.message}finally{dateInput.disabled=false}}
async function loadSlots(dateInput,timeSelect){timeSelect.disabled=true;timeSelect.innerHTML='<option value="">Checking availability…</option>';if(!dateInput.value){timeSelect.innerHTML='<option value="">Select a date first</option>';return}try{const r=await fetch(`/api/availability?date=${encodeURIComponent(dateInput.value)}`),data=await r.json();if(!r.ok)throw new Error(data.error);timeSelect.innerHTML='<option value="">'+(data.slots?.length?'Choose a start time':'No available appointments on this date')+'</option>';for(const slot of data.slots||[]){const o=document.createElement('option');o.value=slot.value;o.textContent=slot.label;timeSelect.append(o)}timeSelect.disabled=!data.slots?.length}catch(e){timeSelect.innerHTML=`<option value="">${safe(e.message||'Availability could not be loaded')}</option>`}}

async function initBooking(){
  const form=$('#booking-form'),dateInput=$('#date'),timeSelect=$('#time');if(!form||!dateInput||!timeSelect)return;
  try{const r=await fetch('/api/booking-status'),state=await r.json();if(r.ok&&state.enabled===false){const notice=document.createElement('div');notice.className='booking-paused-notice';notice.innerHTML='<b>Online booking is temporarily paused.</b><p>Please check back soon or contact Jun directly.</p>';form.prepend(notice);form.querySelectorAll('input,select,textarea,button').forEach(el=>el.disabled=true);return}}catch{}
  dateInput.min=localToday();dateInput.addEventListener('change',()=>loadSlots(dateInput,timeSelect));
  loadOpenDates(dateInput);form.addEventListener('submit',async e=>{e.preventDefault();const msg=$('#form-message'),submit=form.querySelector('button[type=submit]');msg.textContent='Sending your request…';msg.classList.remove('error');submit.disabled=true;const data=Object.fromEntries(new FormData(form));data.policyAccepted=form.elements.policyAccepted.checked;data.startsAt=data.time;try{const r=await fetch('/api/appointments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const body=await r.json();if(!r.ok)throw new Error(body.error||'Please check your information and try again.');msg.textContent=body.message;form.reset();dateInput.min=localToday();timeSelect.innerHTML='<option value="">Select a date first</option>';timeSelect.disabled=true;syncPrice()}catch(err){msg.textContent=err.message||'Please try again shortly.';msg.classList.add('error')}finally{submit.disabled=false}})
}

document.addEventListener('DOMContentLoaded',()=>{
  const footer=document.querySelector('footer');
  if(footer&&!footer.querySelector('.footer-contact')){
    const links=document.createElement('div');
    links.className='footer-contact';
    links.innerHTML='<a href="https://www.instagram.com/snipsnips777/" target="_blank" rel="noopener noreferrer">@snipsnips777</a><a href="mailto:remnantcutz@gmail.com">remnantcutz@gmail.com</a>';
    footer.insertBefore(links,footer.querySelector(':scope > span'));
  }
  const menu=$('.menu-toggle'),nav=$('.navigation');if(menu&&nav){menu.addEventListener('click',()=>{const open=nav.classList.toggle('open');menu.setAttribute('aria-expanded',String(open))});nav.querySelectorAll('a').forEach(a=>a.addEventListener('click',()=>{nav.classList.remove('open');menu.setAttribute('aria-expanded','false')}))}
  loadServices();loadHours();initBooking();
});
