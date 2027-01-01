'use strict';
const state = {data: null, view: 'dashboard', search: '', detailTab: 'summary', regTab: 'plate', reportSearch:{}, plateSort:'asc', payLogs: []};
const icon = name => '<i aria-hidden="true">' + name + '</i>';
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('customer-orders-theme', theme);
  const button = $('theme-toggle');
  button.querySelector('i').textContent = theme === 'dark' ? 'light_mode' : 'dark_mode';
  button.title = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
}
function toggleTheme() { setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'); }
const $ = (id) => document.getElementById(id);
const money = (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => new Intl.DateTimeFormat('sv-SE',{ timeZone:'Asia/Kolkata' }).format(new Date());
const dateText = date => date && /^\d{4}-\d{2}-\d{2}$/.test(date)
  ? new Date(date + 'T00:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}) : date || '—';
const amount = n => money(n).replace(/\.00$/, '');
const issued = o => !!(o.invoiceIssued || o.invoiceNumber);
const numberText = value => esc(value || 'Not Issued');
const modal = $('modal-root');
let version = 0;
window.addEventListener('unhandledrejection', e => toast(e.reason?.message || 'Could not complete that action', true));

let loginPending;
function askLogin() {
  if (loginPending) return loginPending;
  loginPending = new Promise((resolve,reject)=>{
    const dialog = document.createElement('dialog');
    dialog.setAttribute('aria-label','Sign in');
    dialog.innerHTML = `<header class="modal-head"><h2>Customer Orders</h2></header>
      <form><div class="modal-body stack">
        <label>App password<input name="password" type="password" autocomplete="current-password" required autofocus></label>
        <small class="negative" role="alert" hidden></small></div>
        <footer class="form-actions"><button type="button" class="btn btn-secondary">Cancel</button>
        <button class="btn btn-primary">Sign in</button></footer></form>`;
    document.body.append(dialog);
    dialog.onclose=()=>{
      dialog.remove();
      loginPending=null;
      if (dialog.returnValue==='ok') resolve();
      else reject(new Error('Login cancelled'));
    };
    dialog.querySelector('.btn-secondary').onclick=()=>dialog.close();
    dialog.querySelector('form').onsubmit=async e=>{
      const field=e.target.elements.password, error=dialog.querySelector('[role=alert]');
      try {
        const r=await fetch('/api/login',{method:'POST', headers:{'Content-Type':'application/json'},body:JSON.stringify({password:field.value})});
        if(r.ok) return dialog.close('ok');
        error.textContent=(await r.json()).error || 'Incorrect password';
      } catch { error.textContent='Could not sign in. Try again.'; }
      error.hidden=false;
      field.value='';
      field.focus();
    };
    dialog.showModal();
  });
  return loginPending;
}
async function run(name, ...args) {
  const editing=name==='changeBookingAmount'||(name==='saveBooking'&&args[0].orderId);
  let actionPassword;
  if(name==='deleteCustomer')actionPassword=args.splice(1,1)[0];
  else if(['assignPlate','unlinkPlate','importInvoice'].includes(name))actionPassword=await confirmAction(name,true,args.pop());
  else if(name==='changeInvoiceLink')actionPassword=await confirmAction(args[0].action+'Invoice',true,args.pop());
  else if(name==='attachInvoiceCustomer')actionPassword=await confirmAction(name,true,'Create this customer and link the saved subsidy invoice?');
  else if(name==='deleteInvoice'){
    const effect=args[3]?
      'Plate No. and S/N will stay assigned to this customer. Payments and delivery details stay unchanged.':
      'Any Plate No. and S/N will stay reserved in Reports → Unlinked. Standalone buyer and bill details will be removed.';
    actionPassword=await confirmAction(name,true,`Permanently delete invoice ${args[2]} and its PDF? ${effect} Deleting an invoice never deletes a plate. To remove a plate and its S/N, use Reports → Plate No. → Delete separately.`);
  }
  else if(name==='changePlate'){
    const p=args[0];
    if(p.action==='delete')actionPassword=args.pop();
    else await confirmAction(name,false,'Replace the plate and S/N with the numbers shown?');
  }
  else if(name==='unlockBooking')actionPassword=await confirmAction(name,true);
  else if(!/^(get|suggest)/.test(name))await confirmAction(name);
  const r=await fetch('/api/rpc',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,args,actionPassword,confirmed:true,editGrant:editing?state.editGrant:undefined})});
  if (r.status === 401) { await askLogin(); if(actionPassword) throw new Error('Signed in. Please submit again.'); return run(name, ...args); }
  if(r.status===413)throw Error('Upload too large. Choose a PDF under 3 MB or take a photo.');
  const j = await r.json();
  if (!j.ok) throw new Error(j.error);
  if(j.result?.numberIndex)cacheNumbers(j.result.numberIndex);
  return j.result;
}
function toast(msg, isError = false) {
  const t = $('toast');
  (modal.open ? modal : document.body).append(t); t.textContent = msg; t.style.background = isError ? '#991b1b' : '#132a1d';
  t.classList.add('show'); clearTimeout(window._tt); window._tt = setTimeout(() => t.classList.remove('show'), 3200);
}
function editedBadge(flag) { return flag ? '<span class="edited-tag">edited</span>' : ''; }
function setModal(html, kind = '') {
  version++;
  modal.className = kind;
  document.body.append($('toast'));
  modal.innerHTML = html;
  modal.querySelectorAll('.mode-pill').forEach(b=>b.setAttribute('aria-pressed',String(b.classList.contains('active'))));
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
  modal.querySelector('.modal-body')?.scrollTo(0,0);
  modal.querySelector('.modal-head button')?.focus({preventScroll:true});
}
function closeModal() {
  version++;
  document.body.append($('toast'));
  modal.close();
  modal.replaceChildren();
}
// Keep all dialogs (including nested confirmations) open until an explicit action.
document.addEventListener('cancel',event=>{
  if(event.target.tagName==='DIALOG')event.preventDefault();
},true);
function header(title, subtitle = '', step = '') {
  return `<header class="modal-head"><div><h2 id="sheet-title">${esc(title)} ${step ? `<span class="step">${step}</span>` : ''}</h2>
    ${subtitle ? `<code>${esc(subtitle)}</code>` : ''}</div><button class="icon-btn" aria-label="Close" onclick="closeModal()">${icon('close')}</button></header>`;
}
function actions(label, back = 'closeModal()', cancel = 'Cancel', danger = false) {
  return `<footer class="form-actions"><button type="button" class="btn btn-secondary" onclick="${back}">${cancel}</button>
    <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}">${label}</button></footer>`;
}
function setContent(markup) {
  $('view').innerHTML = markup;
  document.body.classList.toggle('profile',state.view === 'profile');
  document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active', b.dataset.view === (state.view === 'profile' ? 'orders' : state.view)));
}
async function refreshApp(notify = false) {
  try {
    state.data = await run('getBootstrap');
    const name = state.data.settings.raw.HeaderName || state.data.settings.businessName || 'Siddharth Agro';
    $('brand-name').textContent = name === 'Siddharth Agriculture and Engineering Works' ? 'Siddharth Agro' : name;
    document.title=$('brand-name').textContent;
    $('brand-name').title = name;
    $('brand-mark').textContent = name.split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase();
    await showView(state.view, false);
    if (notify) toast('Updated');
  } catch (e) {
    if (!state.data) setContent(`<div class="empty">${esc(e.message)}<button class="btn btn-secondary" onclick="refreshApp()">Retry</button></div>`);
    toast(e.message,true);
  }
}
async function showView(view, reset = true) {
  if (!state.data) return;
  const request = ++version;
  if (view === 'settings') state.records = await run('getCustomerRecords');
  if (view === 'registries') state.registries = await run('getRegistries');
  if (view === 'payments') state.payLogs = await run('getPaymentLogs');
  if (view === 'profile') {
    const detail = await run('getOrderDetail',state.selected.order.orderId);
    if (request !== version) return;
    state.selected = detail;
  }
  if (request !== version) return;
  state.view = view;
  if (reset) window.scrollTo(0,0);
  const views = {dashboard:renderDashboard,orders:renderOrders,settings:renderSettingsView,payments:renderPaymentLogsView,registries:renderRegistriesView,profile:renderProfile};
  views[view]();
}
function badge(o) {
  return `<span class="status ${o.status === 'Delivered' ? 'delivered' : ''}">${esc(o.status)}</span>`;
}
function menu(o, profile=false) {
  const id = esc(o.orderId);
  return `<details class="menu">
    <summary aria-label="Actions for ${esc(o.customerName)}">${icon('more_vert')}</summary>
    <div class="popover">
      <button onclick="editOrder('${id}')">${icon('edit')}Edit Booking</button>
      ${issued(o) ? `<button onclick="printInvoice('${id}')">${icon('receipt_long')}View Invoice</button>`
       : `<button onclick="openInvoiceModal('${id}')">${icon('receipt_long')}Create Invoice</button>`}
      ${profile?`<button onclick="customerReceipt()">${icon('receipt_long')}Booking receipt</button>`:''}
      <button onclick="showUpload('${id}')">${icon('photo_camera')}Upload Photo</button>
      ${profile ? `<button onclick="selectTab('audit')">${icon('history')}History</button>` : ''}
      <button class="negative" onclick="deleteOrderPrompt('${id}')">${icon('delete')}Delete Customer</button>
    </div></details>`;
}
document.addEventListener('click', e => {
  document.querySelectorAll('.menu[open]').forEach(m => {
    if (!m.querySelector('summary').contains(e.target)) m.open=false;
  });
});
document.addEventListener('toggle', e => {
  const menu = e.target;
  if (!menu.matches('.menu') || !menu.open) return;
  const rect = menu.getBoundingClientRect();
  const height = menu.querySelector('.popover').offsetHeight + 10;
  const footer = document.querySelector('nav').getBoundingClientRect();
  const bottom = footer.top > 0 && footer.bottom >= innerHeight - 1 ? footer.top : innerHeight;
  menu.classList.toggle('above', rect.bottom + height > bottom && rect.top > height + 64);
}, true);
document.addEventListener('keydown',e=>{
  if (e.key === 'Escape') document.querySelectorAll('.menu[open]').forEach(m=>m.open=false);
});
function orderCard(o, open=false) {
  const delivered = o.status === 'Delivered', id = esc(o.orderId);
  const missing=incompleteFields(o);
  const date = esc(dateText(delivered ? o.deliveryDate : o.expectedDeliveryDate));
  return `<article class="card customer-row">
    ${menu(o)}
    <details class="booking" ${open ? 'open':''}>
      <summary>
        <span class="row"><code class="chip">${esc(o.customerId)}</code>${editedBadge(o.edited)}${badge(o)}${icon('expand_more')}</span>
        <strong class="name" title="${esc(o.customerName)}">${esc(o.customerName)}</strong>
        <span class="machine">${esc(o.machine)}</span>
        ${missing.length?`<span class="incomplete">Incomplete · ${missing.join(', ')}</span>`:''}
        <span class="row compact"><span>${icon('event')} ${date}</span><b class="${o.balanceDue>0?'negative':'positive'}">Due: ${amount(o.balanceDue)}</b></span>
      </summary>
      <div class="expanded">
        <div class="row inset"><span>${icon('event')} ${delivered?'Delivered':'Expected Delivery'}</span><b>${date}</b></div>
        <div class="inset amounts"><div><small>Paid</small><b class="positive">${amount(o.totalPaid)}</b></div>
          <div><small>Total</small><b>${amount(o.totalBill)}</b></div>
          <div><small>Balance Due</small><b class="negative">${amount(o.balanceDue)}</b></div></div>
        <div class="numbers inset">
          <span title="Invoice">${icon('receipt_long')} ${numberText(o.invoiceNumber)}</span>
          <span title="Plate number">${icon('tag')} ${numberText(o.plateNumber)}</span>
          <span>S/N ${numberText(o.serialNumber)}</span>
        </div>
        <div class="pair"><button class="btn btn-secondary" onclick="openOrder('${id}')">View Profile</button>
        <button class="btn btn-primary" onclick="openDelivery('${id}')">${icon('local_shipping')}${delivered?'Edit Delivery':'Deliver'}</button></div>
      </div>
    </details></article>`;
}
function newButton() {
  return `<button class="btn btn-primary mobile" onclick="openAddMenu()">${icon('add')}Add</button>`;
}
function renderDashboard() {
  const {summary:d,orders,suggestions:s} = state.data;
  const upcoming=orders.filter(o=>o.status!=='Delivered').slice(0,6);
  setContent(`<header class="dashboard-head">
    <div class="page-title"><div><h1>Dashboard</h1><p>Today’s overview</p></div>${newButton()}</div>
    ${backupButton()}
    <div class="inset next"><span>Next Inv: <code>${esc(s.invoiceNumber||"Custom")}</code></span><span>Next Plate: <code>${esc(s.plateNumber||(state.data.settings.plateOptions.mode==='custom'?'Custom':'None available'))}</code></span></div>
    </header>
    <div class="overview">
      <section class="card finance">
        <div class="pair"><div><small>Total Collected</small><strong class="positive">${money(d.totalCollected)}</strong></div>
        <div><small>Total Pending</small><strong class="negative">${money(d.outstanding)}</strong></div></div>
        <div class="row"><small>Total Orders (${d.totalOrders})</small><b>${money(orders.reduce((s,o)=>s+o.totalBill,0))}</b></div>
      </section>
      <section class="counts">${['Bookings','Pending','Delivered'].map((label,i)=>`<div class="card"><strong>${[d.totalOrders,d.pending,d.delivered][i]}</strong><small>${label}</small></div>`).join('')}</section>
    </div>
    <div class="row section-title"><h2>Upcoming Deliveries</h2><button class="link" onclick="state.search='';showView('orders')">All Orders ${icon('chevron_right')}</button></div>
    <div class="order-list">${upcoming.map((o,i)=>orderCard(o,i===0)).join('') || '<div class="empty">No matching bookings.</div>'}</div>`);
}
function renderOrders() {
  setContent(`<div class="page-title"><h1>Orders</h1>${newButton()}</div>
    ${backupButton()}
    <div class="filters"><div class="order-search">
      <input id="order-query" type="search" role="combobox" aria-label="Search orders" aria-expanded="false" aria-autocomplete="list" aria-controls="order-fields" autocomplete="off" placeholder="Search orders or type / for fields" value="${esc(state.search)}">
      <div id="order-fields" role="listbox" aria-label="Search by field" hidden></div>
    </div>
    ${quickInvoiceButton()}</div><div class="order-layout orders-page">${filterPanel()}<section><p id="match-count"></p><div class="order-list" id="orders"></div></section></div>`);
  setupOrderSearch();
  filterOrders();
}
function setupOrderSearch(){
  const input=$('order-query'),menu=$('order-fields');
  let active=-1;
  function close(){
    active=-1;
    menu.hidden=true;
    input.setAttribute('aria-expanded','false');
    input.removeAttribute('aria-activedescendant');
  }
  function choose(id){
    input.value='/'+id+' ';
    input.focus();
    close();
    state.search=input.value;
    filterOrders();
  }
  function suggest(){
    close();
    const q=input.value.trimStart().toLowerCase();
    if(!/^\/[a-z]*$/.test(q))return;
    const matches=orderSearchFields.filter(([id])=>('/'+id).startsWith(q));
    if(!matches.length)return;
    menu.innerHTML=matches.map(([id,label])=>`<div role="option" id="field-${id}" data-field="${id}" aria-selected="false"><code>/${id}</code>${label}</div>`).join('');
    menu.scrollTop=0;
    menu.hidden=false;
    input.setAttribute('aria-expanded','true');
  }
  menu.onmousedown=e=>e.preventDefault();
  menu.onclick=e=>{
    const option=e.target.closest('[data-field]');
    if(option)choose(option.dataset.field);
  };
  input.onblur=close;
  input.onfocus=suggest;
  input.oninput=()=>{state.search=input.value;suggest();filterOrders();};
  input.onkeydown=e=>{
    if(menu.hidden||e.isComposing)return;
    if(e.key==='Escape'){e.preventDefault();close();return;}
    const options=menu.children;
    if(e.key==='Enter'){e.preventDefault();choose(options[Math.max(active,0)].dataset.field);return;}
    if(!['ArrowDown','ArrowUp'].includes(e.key))return;
    e.preventDefault();
    if(active>=0)options[active].setAttribute('aria-selected','false');
    active=active<0?(e.key==='ArrowDown'?0:options.length-1):(active+(e.key==='ArrowDown'?1:-1)+options.length)%options.length;
    const current=options[active];
    current.setAttribute('aria-selected','true');
    input.setAttribute('aria-activedescendant',current.id);
    current.scrollIntoView({block:'nearest'});
  };
}
function filterOrders() {
  const items=searchOrders(state.data.orders,state.search);
  applyFilters(items);
  $('orders').innerHTML = items.map(o=>orderCard(o)).join('') || '<div class="empty">No matching orders.</div>';
}

async function openOrder(id, tab='summary') {
  const request = ++version;
  const detail = await run('getOrderDetail',id);
  if (request !== version) return;
  if (state.view !== 'profile') {
    state.previous=state.view;
    state.scroll=window.scrollY;
  }
  state.selected=detail;
  state.view='profile';
  state.detailTab=tab;
  window.scrollTo(0,0);
  renderProfile();
}
async function backFromProfile() {
  await showView(state.previous || 'orders');
  window.scrollTo(0,state.scroll || 0);
}
async function afterSave(detail, tab='summary') {
  closeModal();
  if(state.view !== 'profile') {
    state.previous=state.view;
    state.scroll=window.scrollY;
  }
  state.view='profile';
  state.selected=detail;
  state.detailTab=tab;
  renderProfile();
  window.scrollTo(0,0);
  state.data=await run('getBootstrap');
}
async function selectTab(tab) {
  const d=state.selected;
  if (tab==='audit' && !d.audit) d.audit=await run('getOrderAudit',d.order.orderId);
  if (state.view !== 'profile' || state.selected!==d) return;
  state.detailTab=tab;
  renderProfile();
}
function renderProfile() {
  const d=state.selected, {order:o,customer:c,totals:t}=d, id=esc(o.orderId);
  const percent=o.totalBill ? Math.round(t.totalPaid/o.totalBill*100) : 0;
  const tel=esc(String(c.Mobile).replace(/[^+0-9]/g,''));
  const count=d.payments.filter(p=>Number(p.TotalAmount)>0).length;
  const tabs=[['summary','Details'],['payments',`Payments (${count})`],['documents',`Docs (${d.documents.length})`]];
  const breakdown=[['Initial Advance',t.advanceInitial],['Other Payments',t.otherPayments],['Total Advance',t.totalAdvance]];
  if(o.status==="Delivered") breakdown.push(['Delivery Payment',t.deliveryPayment]);
  setContent(`<header class="profile-head">
      <button class="icon-btn" aria-label="Back" onclick="backFromProfile()">${icon('arrow_back')}</button>
      <div><h2>Customer Profile</h2><code>Order ${esc(o.customerId)}</code></div>
      <div class="profile-actions">
        <button class="btn btn-secondary" ${issued(o)?'disabled title="Invoice already issued"':''} onclick="openInvoiceModal('${id}')">${icon('receipt_long')}Invoice</button>
        <button class="btn btn-secondary" onclick="openPayment()">${icon('add')} Payment</button>
        <button class="btn btn-primary" onclick="openDelivery('${id}')">${icon('local_shipping')}${o.status==='Delivered'?'Edit Delivery':'Deliver'}</button>
      </div>${menu(o,true)}
    </header>
    <div class="profile-grid">
      <div class="stack">
        <section class="hero"><h1>${esc(c.Name||o.customerId)}</h1><p>${esc(o.machine)}</p>
          <div class="row">${badge(o)}${tel?`<a class="call" href="tel:${tel}">${icon('call')} Call</a>`:''}</div></section>
        ${incompleteFields(o).length?`<div class="incomplete">Incomplete · Missing ${incompleteFields(o).join(', ')}</div>`:''}
        <section class="card finance breakdown">
          <div class="pair"><div><small>Balance Due</small><strong class="negative">${money(t.balanceDue)}</strong></div>
          <div><small>Total Bill</small><strong>${money(o.totalBill)}</strong></div></div>
          <div class="row">
            <small>${d.invoice?.Source==='Uploaded PDF'?'Uploaded invoice · '+money(d.invoice.TotalBill):issued(o)?'Invoice issued':'This booking only'}</small>
            <button class="link" onclick="editBookingAmount()">${icon('edit')} Change amount</button>
          </div>
          <div class="payment-progress">
          <progress max="100" value="${Math.min(100,Math.max(0,percent))}" aria-label="Payment progress"></progress>
          <div class="row"><small class="positive">${money(t.totalPaid)} paid (${percent}%)</small><small>${count} payment${count===1?'':'s'}</small></div>
          </div>
          ${o.legacy?'':`<details class="gst-details">
            <summary><span>GST breakdown</span><span>${money(o.cgstAmount+o.sgstAmount)} ${icon('expand_more')}</span></summary>
            ${billBreakdown(o)}
          </details>`}
          <div class="lines">${breakdown.map(([label,val])=>`<div class="row ${label==='Total Advance'?'emphasis':''}"><span>${label}</span><span>${money(val)}</span></div>`).join('')}</div>
        </section>
      </div>
      <div class="stack">
        <div class="tabs">${tabs.map(([tab,label])=>`<button class="${state.detailTab===tab?'active':''}" onclick="selectTab('${tab}')">${label}</button>`).join('')}</div>
        ${profilePanel(d,tel)}
      </div>
    </div>`);
}
function historyDate(value){
  const date=new Date(value);
  return Number.isNaN(date.getTime())?value:date.toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'medium',timeZone:'Asia/Kolkata'})+' IST';
}
function openHistory(index){
  const entry=state.selected.audit[index];
  const {rows,created,deleted}=historyDetails(entry,state.selected.audit.slice(index+1));
  const single=created||deleted;
  const render=row=>`<div class="history-field">
    <b>${esc(row.label)}</b>
    ${created?'':`<span>${esc(row.before)}</span>`}
    ${deleted?'':`<span class="${row.changed?'positive':''}">${esc(row.after)}</span>`}
  </div>`;
  const section=(title,items)=>items.length?`<section class="card history-values ${single?'single':''}">
    <h3>${title}</h3><div class="history-head">
    ${created?'':'<small>Before</small>'}${deleted?'':'<small>After</small>'}</div>
    ${items.map(render).join('')}</section>`:'';
  const content=single?section(created?'Saved details':'Deleted details',rows):
    section('Changes',rows.filter(r=>r.changed))+
    section('Partial records',rows.filter(r=>r.missing))+
    section('Unchanged details',rows.filter(r=>!r.changed&&!r.missing));
  setModal(header(entry.Action,historyDate(entry.CreatedAt))+`<div class="modal-body stack">
    <p>${esc(state.selected.order.customerId)} · ${esc(state.selected.order.customerName)}</p>
    ${content||'<p>No field details were recorded for this action.</p>'}
    ${rows.some(r=>r.missing)?'<small>Not recorded means this log lacks the value. Previous log shows the last entry for reference. Empty means the field was blank.</small>':''}
    </div><footer class="form-actions"><button class="btn btn-primary" onclick="closeModal()">Close</button></footer>`,'grouped');
}
function profilePanel(d,tel) {
  const o=d.order,c=d.customer,id=esc(o.orderId);
  const panel=(title,action,body)=>`<section class="panel card"><header class="row"><h3>${title}</h3>${action}</header>${body}</section>`;
  if (state.detailTab==='payments') {
    return panel('Payment History',`<button class="link" onclick="openPayment()">${icon('add')}Add Payment</button>`,
      d.payments.map(p=>`<button class="item" title="Payment details" onclick="paymentDetails('${esc(p.PaymentId)}')">
        ${icon('check_circle')}<span>${esc(p.PaymentType==='Advance'?'Initial Advance':p.PaymentType)} ${editedBadge(p.Edited==='Yes')}
        <small>${esc(dateText(p.PaymentDate))} · ${p.lines.map(l=>esc(l.Mode)).join(' / ')}</small>
        ${p.Note ? `<small>${esc(p.Note)}</small>`:''}</span><b class="positive">${money(p.TotalAmount)}</b>${icon('chevron_right')}</button>`).join('') || '<div class="empty">No payments yet.</div>');
  }
  if(state.detailTab==='documents') {
    const upload=(!issued(o)&&o.voucher==='Yes'?'<button class="link" onclick="invoiceUpload(state.selected.order)">Upload invoice</button>':'')+`<button class="btn btn-secondary btn-sm" onclick="showUpload('${id}')">${icon('upload_file')}Upload Document</button>`;
    if (!d.documents.length) return `<section class="card empty">${icon('description')}<h3>No documents uploaded</h3><p>Upload delivery photos, signed invoices, or customer ID proofs here.</p>${upload}</section>`;
    return panel('Documents',upload,d.documents.map(doc=>`<a class="item" target="_blank" rel="noopener" href="${documentLink(doc)}">${icon('description')}<span>${esc(doc.FileName)}<small>${esc(doc.Category)}</small></span>${icon('chevron_right')}</a>`).join(''));
  }
  if(state.detailTab==='audit') return panel('History','',(d.audit || []).map((a,i)=>`<button class="item" onclick="openHistory(${i})">${icon('history')}<span>${esc(a.Action)}<small>${esc(historyDate(a.CreatedAt))}</small></span>${icon('chevron_right')}</button>`).join('') || '<div class="empty">No history yet.</div>');
  const entries=[
    ['call','Mobile Number',c.Mobile,`<a href="tel:${tel}" class="call">Call</a>`],
    ['event','Expected Delivery',dateText(o.expectedDeliveryDate)],
    ['local_shipping','Actual Delivery Date',o.deliveryDate?dateText(o.deliveryDate):'Not delivered yet'],
    ['confirmation_number','Voucher Applied',o.voucher],
    ['location_on','Address',[c.Address,c.PinCode].filter(Boolean).join(' · ')],
    ['receipt_long','Invoice No.',o.invoiceNumber || 'Not Issued',issued(o)?`<button class="link" onclick="printInvoice('${id}')">View Invoice</button>`:
      o.voucher==='Yes'?'<button class="link" onclick="invoiceUpload(state.selected.order)">Upload invoice</button>':''],
    ...(d.invoice?.InvoiceDate?[['event','Invoice date',dateText(d.invoice.InvoiceDate)]]:[]),
    ...(issued(o)?[['receipt_long','Invoice actions','Manage invoice',invoiceActions(d.invoice||{OrderId:o.orderId,InvoiceNumber:o.invoiceNumber,CustomerId:o.customerId})]]:[]),
    ['tag','Plate No.',o.plateNumber || 'Not Issued',issued(o)?'':o.plateNumber?
      `<button class="link" onclick="unlinkCustomerPlate('${id}')">Unlink</button>`:
      '<button class="link" onclick="plateForm(state.selected.order)">Add plate no.</button>'],['tag','Serial No.',o.serialNumber || 'Not Issued'],
    ['event','Date of Visit',dateText(o.dateOfVisit)],['person','Reference',c.Reference],
    ['notes','Remarks',o.remarks],['notes','Delivery Remarks',o.deliveryRemarks]
  ];
  return panel('Booking Details',`<button class="link" onclick="editOrder('${id}')">${icon('edit')} Edit</button>`,
    entries.filter(x=>x[2]).map(([symbol,label,value,action])=>`<div class="item">${icon(symbol)}<span><small>${label}</small>${esc(value)}</span>${action||''}</div>`).join(''));
}

function startNewBooking() {
  if (!state.data) return;
  state.bookingDraft = { step: 1, customerId: state.data.nextCustomerId || 'C26001', machine: state.data.settings.machines[0] || '', dateOfVisit: state.data.settings.requiredCustomerFields.includes('dateOfVisit')?today():'', voucher: 'No', totalBill: state.data.settings.defaultTotalBill ?? 149000 };
  renderBookingView();
}

async function editOrder(orderId) {
  state.editGrant=await run("unlockBooking",orderId);
  const request=++version;
  const d = await run('getOrderDetail', orderId);
  if (request!==version) return;
  state.bookingDraft = {
    step: 1, orderId, customerId: d.customer.CustomerId, machine: d.order.machine, dateOfVisit: d.order.dateOfVisit,
    customerName: d.customer.Name, reference: d.customer.Reference, mobile: d.customer.Mobile, pinCode: d.customer.PinCode,
    address: d.customer.Address, expectedDeliveryDate: d.order.expectedDeliveryDate, voucher: d.order.voucher, invoiceLinked:issued(d.order),
    totalBill: d.order.baseAmount, remarks: d.order.remarks
  };
  renderBookingView();
}

function group(title, body, hint='') {
  return `<section class="card stack"><div class="row group-title"><h3>${title}</h3><small>${hint}</small></div>${body}</section>`;
}
function input(label,name,value='',attributes='',type='text') {
  return `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${attributes}></label>`;
}
function noteBox(name,value,placeholder) {
  return `<label>${name==='address'?'Address *':name==='deliveryRemarks'?'Delivery Remarks':'Remarks'}
    <textarea name="${name}" placeholder="${placeholder}" ${name==='address'?'required':''}>${esc(value)}</textarea></label>`;
}
function renderBookingView() {
  const d=state.bookingDraft, editing=!!d.orderId, settings=state.data.settings;
  const machines=[...new Set([...settings.machines,d.machine].filter(Boolean))];
  const schedule=group('Machine &amp; Schedule',`
    <label>Machine *<select name="machine" required>${machines.map(m=>`<option ${m===d.machine?'selected':''}>${esc(m)}</option>`).join('')}</select></label>
    ${input('Customer ID *<small class="hint">Auto-assigned</small>','customerId',d.customerId,'readonly')}
    <div class="pair">${bookingDates(d)}</div>`,'* Required');
  const customer=customerDetails(d,settings.requiredCustomerFields);
  const voucher=group('Voucher &amp; Remarks',`
    <div><label>Voucher Applied *</label><div class="pair voucher">${['No','Yes'].map(v=>`<label><input type="radio" name="voucher" value="${v}" ${v===d.voucher?'checked':''}><span>${v}</span></label>`).join('')}</div></div>
    ${noteBox('remarks',d.remarks,'Delivery notes or special instructions (optional)')}`);
  setModal(header(editing?'Edit Booking':'New Booking','Customer ID · '+d.customerId,editing?'':'Step 1 of 2')+`
    <form onsubmit="return submitStep1(event)">
      <div class="modal-body split">${schedule}${customer}${voucher}</div>
      ${actions(editing?'Save Changes':'Next: Advance Payment '+icon('arrow_forward'))}
    </form>`,'wide');
  const form=modal.querySelector('form');
  setupBooking(form);
  if(d.invoiceLinked&&d.voucher==='Yes'){
    const no=form.querySelector('[name=voucher][value=No]');
    const warning=document.createElement('p');
    warning.className='inset negative';
    warning.setAttribute('role','alert');
    warning.hidden=true;
    no.closest('.voucher').after(warning);
    no.addEventListener('change',()=>{
      if(!no.checked)return;
      form.elements.voucher.value='Yes';
      warning.hidden=false;
      warning.textContent='This customer has a linked invoice. Delete the invoice before changing Voucher Applied to No.';
      warning.scrollIntoView({block:'nearest'});
    });
  }
}
async function submitStep1(e) {
  e.preventDefault();
  const fd=Object.fromEntries(new FormData(e.target));
  const d=state.bookingDraft;
  if(d.orderId) {
    const result=await run('saveBooking',{...fd,orderId:d.orderId});
    state.editGrant=null;
    await afterSave(result);
    return toast('Booking updated');
  }
  Object.assign(d,fd);
  const locked=state.data.settings.lockTotalBill;
  setModal(header('Advance Payment','Customer ID · '+d.customerId,'Step 2 of 2')+`
    <form onsubmit="return submitNewWithAdvance(event)">
      <div class="modal-body stack">
        ${contextStrip(d)}
        <div class="pair">${input('Before GST (₹) *','totalBill',d.totalBill,'oninput="previewGST(this.form)" min="0" step="0.01" required '+(locked?'readonly':''),'number')}
        ${input('Advance Date *','advanceDate',d.advanceDate || today(),'required','date')}</div>
        <div class="tax-preview"></div>
        ${payWidgetHtml('adv',d.advance || {},'advanceNote',d.advanceNote,true)}
      </div>
      ${actions('Save Booking &amp; Advance','backToBooking()','Back')}
    </form>`);
  previewGST(modal.querySelector('form'));
  updatePayWidget('adv');
}
function backToBooking() {
  const f=modal.querySelector('form');
  Object.assign(state.bookingDraft,Object.fromEntries(new FormData(f)),{advance:paymentInit(readPayWidget('adv').map(l=>({
    Mode:l.mode, Amount:l.amount, UpiAccount:l.upiAccount, ChequeNumber:l.chequeNumber,BankName:l.bankName
  })))});
  renderBookingView();
}
async function submitNewWithAdvance(e) {
  e.preventDefault();
  const {advance,step,...data}=state.bookingDraft;
  const payload={...data,...Object.fromEntries(new FormData(e.target)),advanceLines:readPayWidget('adv')};
  const created=await run('saveBooking',payload);
  await afterSave(created);
  await customerReceipt(created);
}
function billBreakdown(o){
  if(o.legacy)return '';
  return `<div class="bill-tax inset">
    <div class="row"><span>Before GST</span><b>${money(o.baseAmount)}</b></div>
    <div class="row"><span>CGST (${o.cgst}%)</span><b>${money(o.cgstAmount)}</b></div>
    <div class="row"><span>SGST (${o.sgst}%)</span><b>${money(o.sgstAmount)}</b></div>
    <div class="row positive"><strong>Total with GST</strong><strong>${money(o.totalBill)}</strong></div>
  </div>`;
}
function previewGST(form){
  const f=form.elements,s=state.data.settings;
  const value=(f.DefaultTotalBill||f.totalBill).value;
  const base=Math.round(Number(form.id==='standalone'&&!value&&!invoiceRequired('rate')?s.defaultTotalBill:value)*100);
  const cgst=Number(f.CGST?.value??s.cgst),sgst=Number(f.SGST?.value??s.sgst);
  const tax=n=>Math.round(base*Math.round(n*100)/10000);
  form.querySelector('.tax-preview').innerHTML=billBreakdown({baseAmount:base/100,cgst,sgst,cgstAmount:tax(cgst)/100,sgstAmount:tax(sgst)/100,totalBill:(base+tax(cgst)+tax(sgst))/100});
}
function contextStrip(o) {
  return `<div class="row inset context"><span>${esc(o.customerName)}</span><small>${esc(o.machine)}</small></div>`;
}
function payWidgetHtml(p, init = {}, noteName='note', note='', optional=false) {
  const upiOpts = [...new Set([...(state.data.settings.upiAccounts||[]),init.upiAccount].filter(Boolean))].map(a => `<option value="${esc(a)}" ${a === init.upiAccount ? 'selected' : ''}>${esc(a)}</option>`).join('');
  return `<div class="stack payment" id="${p}-pw">
    <div><label>Payment Mode ${optional ? "(optional)" : "*"}</label>
    <div class="mode-pills">
      <button type="button" class="mode-pill ${!init.upi && !init.cheque || init.cash ? 'active' : ''}" data-m="Cash" onclick="togglePM('${p}','Cash',this)">Cash</button>
      <button type="button" class="mode-pill ${init.upi ? 'active' : ''}" data-m="UPI" onclick="togglePM('${p}','UPI',this)">UPI</button>
      <button type="button" class="mode-pill ${init.cheque ? 'active' : ''}" data-m="Cheque" onclick="togglePM('${p}','Cheque',this)">Cheque</button>
    </div></div>
    <div id="${p}-b-Cash" class="mode-box" style="${!init.upi && !init.cheque || init.cash ? '' : 'display:none'}"><label>Cash Amount *</label><span class="currency"><input id="${p}-ca" type="number" min="0" step="0.01" value="${init.cash || ''}" oninput="updatePayWidget('${p}')"></span></div>
    <div id="${p}-b-UPI" class="mode-box" style="${init.upi ? '' : 'display:none'}"><div class="form-grid"><div><label>UPI Amount *</label><span class="currency"><input id="${p}-ua" type="number" min="0" step="0.01" value="${init.upi || ''}" oninput="updatePayWidget('${p}')"></span></div><div><label>UPI Account *</label><select id="${p}-uacct"><option value="">Select…</option>${upiOpts}</select></div></div></div>
    <div id="${p}-b-Cheque" class="mode-box" style="${init.cheque ? '' : 'display:none'}"><div class="form-grid"><div><label>Cheque No. *</label><input id="${p}-cn" value="${esc(init.chequeNumber || '')}"></div><div><label>Cheque Amount *</label><span class="currency"><input id="${p}-qa" type="number" min="0" step="0.01" value="${init.cheque || ''}" oninput="updatePayWidget('${p}')"></span></div><div class="full"><label>Bank Name (optional)</label><input id="${p}-bk" value="${esc(init.bankName || '')}"></div></div></div>
    ${noteName ? input("Note",noteName,note,'placeholder="Booking advance or instalment note (optional)"') : ""}
    <div class="live-bar"><small>Total Payment</small><strong id="${p}-tot">₹0.00</strong></div>
  </div>`;
}
function togglePM(p, m, b) {
  const active = b.classList.toggle('active');
  b.setAttribute('aria-pressed',String(active));
  const box = $(`${p}-b-${m}`);
  box.style.display = active ? '' : 'none';
  box.querySelectorAll('input,select').forEach(control => control.disabled = !active);
  updatePayWidget(p);
}
function readPayWidget(p) {
  const pw = $(`${p}-pw`), ms = [...pw.querySelectorAll('.mode-pill.active')].map(x => x.dataset.m), out = [];
  if (ms.includes('Cash') && Number($(`${p}-ca`).value) > 0) out.push({ mode: 'Cash', amount: $(`${p}-ca`).value });
  if (ms.includes('UPI') && Number($(`${p}-ua`).value) > 0) out.push({ mode: 'UPI', amount: $(`${p}-ua`).value, upiAccount: $(`${p}-uacct`).value });
  if (ms.includes('Cheque') && Number($(`${p}-qa`).value) > 0) out.push({ mode: 'Cheque', amount: $(`${p}-qa`).value, chequeNumber: $(`${p}-cn`).value, bankName: $(`${p}-bk`).value });
  return out;
}
function updatePayWidget(p) { const tot = readPayWidget(p).reduce((s, x) => s + Number(x.amount || 0), 0); $(`${p}-tot`).textContent = money(tot); }

function paymentInit(lines) {
  const init = { cash: 0, upi: 0, cheque: 0, upiAccount: '', chequeNumber: '', bankName: '' };
  lines.forEach(l => {
    if (l.Mode === 'Cash') init.cash += Number(l.Amount);
    if (l.Mode === 'UPI') { init.upi += Number(l.Amount); init.upiAccount = l.UpiAccount; }
    if (l.Mode === 'Cheque') { init.cheque += Number(l.Amount); init.chequeNumber = l.ChequeNumber; init.bankName = l.BankName; }
  });
  return init;
}
function openEditPayment(id) {
  openPayment(state.selected.payments.find(p=>p.PaymentId===id));
}
function openPayment(p) {
  const o=state.selected.order, type=p?.PaymentType || 'Other payment';
  setModal(header(p?'Edit Payment':'Add Payment',`Order ${o.customerId} · ${type==='Advance'?'Initial Advance':type}`)+`
    <form id="payment-form">
      <div class="modal-body stack">
        ${contextStrip(o)}
        ${input('Date *','paymentDate',p?.PaymentDate || today(),'required','date')}
        ${payWidgetHtml('pay',paymentInit(p?.lines || []),'note',p?.Note)}
      </div>
      ${actions(icon('check')+(p?'Save Changes':'Save Payment'))}
    </form>`,'payment-sheet');
  updatePayWidget('pay');
  $('payment-form').onsubmit=async e=>{
    e.preventDefault();
    const payload={...Object.fromEntries(new FormData(e.target)),paymentType:type,orderId:o.orderId,paymentId:p?.PaymentId,lines:readPayWidget('pay')};
    await afterSave(await run(p&&!p.placeholder?'updatePayment':'savePayment',payload),'payments');
    toast('Payment saved');
  };
}

const customerFields={customerName:'Full Name',mobile:'Mobile No.',pinCode:'Pin Code',address:'Address',reference:'Reference',dateOfVisit:'Date of Visit',expectedDeliveryDate:'Expected Delivery'};
function bookingDates(d={}){
  return ['dateOfVisit','expectedDeliveryDate'].map(k=>{
    const required=state.data.settings.requiredCustomerFields.includes(k);
    return input(customerFields[k]+(required?' *':''),k,d[k]||'',required?'required':'','date');
  }).join('');
}
function customerDetails(d,required){
  function control(key,placeholder,type='text'){
    const must=required.includes(key);
    const label=customerFields[key]+(must?' *':'');
    const extra=(must?'required ':'')+'placeholder="'+placeholder+'"'+(key==='pinCode'?' inputmode="numeric"':'');
    if(key==='address')return `<label>${label}<textarea name="address" ${extra}>${esc(d.address)}</textarea></label>`;
    return input(label,key,d[key],extra,type);
  }
  return group('Customer Details',`
    ${control('customerName','First, middle &amp; last name')}
    <div class="pair">${control('mobile','10-digit number','tel')}${control('pinCode','6-digit PIN')}</div>
    <div id="locations" aria-live="polite"></div>
    ${control('address','Village, taluka or nearby landmark')}
    ${control('reference','Referred by')}`,required.length?'* Required':'All optional');
}
function customerOptions(settings){
  return `<p>Choose which customer details must be filled in when booking or editing. Other fields stay optional.</p>
    <div class="choices">${Object.entries(customerFields).map(([key,label])=>`<label class="tick">
      <input type="checkbox" class="customer-required" value="${key}" ${settings.requiredCustomerFields.includes(key)?'checked':''}>${label}</label>`).join('')}</div>
    <label class="tick"><input id="strict-date" type="checkbox" role="switch" ${settings.raw.StrictDelivery==='Yes'?'checked':''}>Require expected delivery after visit day when both dates are filled</label>`;
}
function plateSettings(settings){
  const p=settings.plateOptions;
  const modes=[
    ['increment','Automatic · sequence','Start at your chosen number and fill available gaps.'],
    ['list','Automatic · from list','Use the first available number in the order you enter.'],
    ['custom','Custom','Enter the last digits when issuing the invoice.']
  ];
  return `<div class="plate-config stack" oninput="platePreview(this)" onchange="platePreview(this)">
    <div class="pair">
      ${input('Plate / UCC prefix','PlatePrefix',settings.platePrefix,'required maxlength="20"')}
      ${input('Year','PlateYear',settings.plateYear,'required pattern="[0-9]{4}" inputmode="numeric" maxlength="4"')}
    </div>
    <fieldset><legend>Allocation mode</legend>
    ${modes.map(([id,label,description])=>`<label class="mode-choice">
      <input type="radio" name="PlateMode" value="${id}" ${id===p.mode?'checked':''}>
      <span><b>${label}</b><small>${description}</small></span></label>`).join('')}
    </fieldset>
    <div id="sequence-config">${input('Starting number','PlateStart',p.start,'min="1" max="999999" step="1"','number')}</div>
    <label id="list-config">Plate numbers
      <textarea name="PlateList" rows="5" placeholder="144, 810, 235">${p.list.join('\n')}</textarea>
      <small>Paste last digits separated by commas, spaces or new lines. Repeated numbers are counted once.</small>
    </label>
    <div class="inset" id="plate-preview" aria-live="polite"></div>
    <small>Plates already assigned in any mode are skipped. Both XLS files use six digits after the year.</small>
  </div>`;
}
function platePreview(box){
  const f=box.closest('form').elements,mode=f.PlateMode.value,preview=$('plate-preview');
  const p=state.data.settings.plateOptions;
  box.closest('details').querySelector('summary small').textContent=box.querySelector('input:checked').nextElementSibling.querySelector('b').textContent;
  $('sequence-config').hidden=f.PlateStart.disabled=mode!=='increment';
  $('list-config').hidden=f.PlateList.disabled=mode!=='list';
  f.PlateStart.required=mode==='increment';
  f.PlateList.required=mode==='list';
  const parts=/^([A-Z]{2})\/(\d{1,5})\/(\d{1,4})$/.exec(f.PlatePrefix.value.trim().toUpperCase());
  if(!parts||!/^\d{4}$/.test(f.PlateYear.value)){preview.textContent='Enter a prefix like GJ/08552/0193 and a four-digit year.';return;}
  const base=parts[1]+'/'+parts[2].padStart(5,'0')+'/'+parts[3].padStart(4,'0')+'/'+f.PlateYear.value+'/';
  const used=new Set(p.taken);
  let n=144,note='';
  if(mode!=='custom'&&base!==p.base){preview.textContent='Series changed. Save settings to check availability for this series.';return;}
  if(mode==='increment'){
    n=Number(f.PlateStart.value);
    if(!Number.isInteger(n)||n<1||n>999999){preview.textContent='Enter a starting number from 1 to 999999.';return;}
    while(used.has(n))n++;
  }else if(mode==='list'){
    const entries=f.PlateList.value.split(/[\s,;]+/).filter(Boolean);
    const list=new Set();
    for(const entry of entries){
      const digits=entry.split('/').pop();
      if(!/^\d{1,6}$/.test(digits)||!Number(digits)){preview.textContent='Check entry: '+entry;return;}
      list.add(Number(digits));
    }
    const available=[...list].filter(x=>!used.has(x));
    n=available[0];
    const skipped=[...list].filter(x=>used.has(x));
    note=`<small>${available.length} available · ${skipped.length} already assigned</small>`;
    if(skipped.length)note+=`<small>Skipped · ${skipped.slice(0,10).join(', ')}${skipped.length>10?'…':''}</small>`;
  }
  preview.innerHTML=note+(!n||n>999999?'No available numbers. Add numbers or change mode.':
    `<span>${mode==='custom'?'Example for 144':'Next available'}</span><code>${esc(base+displaySerial(n))}</code>`);
}
let numberIndex={invoices:[],plates:[]},numberIndexTime=0,numberRefresh;
function cacheNumbers(index){
  numberIndex=index;
  numberIndexTime=Date.now();
}
function checkNumber(field,kind,base='',preview){
  const report=()=>{
    const message=duplicateNumberMessage(numberIndex,kind,field.value,base);
    field.setCustomValidity(message);
    field.setAttribute('aria-invalid',String(!!message));
    const warning=field.form.querySelector('[data-warning="'+kind+'"]');
    warning.textContent=message;
    warning.hidden=!message;
    if(preview)preview.hidden=!!message;
  };
  report();
  // Recheck long-running forms on a pause, without querying on every keystroke.
  clearTimeout(numberRefresh);
  if(Date.now()-numberIndexTime<15000)return;
  numberRefresh=setTimeout(async()=>{
    if(!field.isConnected)return;
    const previous=numberIndex;
    try{
      const latest=await run('getNumberIndex');
      if(previous===numberIndex)cacheNumbers(latest);
      if(field.isConnected)field.form.querySelectorAll('[data-number-check]').forEach(el=>el.refreshNumber());
    }catch{ /* Keep the local result. The server checks again on save. */ }
  },450);
}
function watchNumber(field,kind,base='',preview){
  if(field.dataset.numberCheck)return;
  field.dataset.numberCheck=kind;
  const warning=document.createElement('small');
  warning.hidden=true;
  warning.dataset.warning=kind;
  warning.id=kind+'-warning';
  warning.setAttribute('role','alert');
  field.setAttribute('aria-describedby',warning.id);
  field.after(warning);
  field.refreshNumber=()=>checkNumber(field,kind,base,preview);
  field.addEventListener('input',field.refreshNumber);
  field.addEventListener('focus',field.refreshNumber);
  field.refreshNumber();
}
function customPlate(field){
  const p=state.data.settings.plateOptions;
  const n=Number(field.value);
  const valid=/^\d{1,6}$/.test(field.value)&&n>0;
  $('custom-code').textContent=valid?p.base+displaySerial(n):p.base+'…';
  field.form.elements.serialNumber.value=valid?displaySerial(n):'';
}
function fieldOn(key,normal=false){
  const s=state.data.settings;
  return (normal?s.normalConfig:s.invoiceFieldConfig)[key]?.show!==false;
}
function invoiceRequired(key,normal=false){
  const s=state.data.settings;
  const cfg=(normal?s.normalConfig:s.invoiceFieldConfig)[key];
  return cfg.show&&cfg.required;
}
function invoiceWarning(o){
  if(!fieldOn('mobile')||invoiceMobile(o.mobile))return '';
  return `<p class="inset">${invoiceRequired('mobile')?'Edit Booking and enter a 10-digit mobile number before issuing.':'Missing or incomplete mobile number. This invoice will leave it blank. Edit Booking to include it.'}</p>`;
}
function invoiceControls(form,normal=false){
  const names=['invoiceNumber','invoiceDate','plateNumber','serialNumber','customerName','address','customerGstin','mobile','pinCode','machine','accountNumber','ifsc','accountHolder','bankAndBranch','totalBill'];
  for(const name of names){
    const el=form.elements[name];
    if(!el)continue;
    const show=(normal||name!=='customerGstin')&&fieldOn(name==='totalBill'?'rate':name,normal)&&!(normal&&['totalBill','machine','plateNumber','serialNumber'].includes(name));
    el.disabled=el.closest('label').hidden=!show;
    el.required=show&&!el.readOnly&&invoiceRequired(name==='totalBill'?'rate':name,normal);
    const label=el.closest('label').firstChild;
    if(label.nodeType===3)label.textContent=label.textContent.replace(/\s*\*\s*$/,'')+(el.required?' *':'');
    if(show&&!el.readOnly){
      if(name==='invoiceNumber')watchNumber(el,'invoice');
      if(name==='plateNumber')watchNumber(el,'plate',state.data.settings.plateOptions.base,$('custom-code'));
    }
    if(name==='serialNumber')el.onblur=()=>{el.value=displaySerial(el.value);};
    if(name==='mobile'){
      el.maxLength=20;
      el.pattern='.*';
      el.oninput=()=>el.setCustomValidity(el.value.trim()&&!invoiceMobile(el.value)?'Enter a 10-digit mobile number.':'');
      el.oninput();
    }
  }
  const loc=form.querySelector('#locations');
  if(loc)loc.hidden=!fieldOn('address',normal);
  const suggestions=form.querySelector('.place-list');
  if(suggestions)suggestions.hidden=!fieldOn('address',normal);
  if(loc&&!fieldOn('address',normal))loc.querySelector('details')?.removeAttribute('open');
  const bank=form.querySelector('#normal-items details');
  if(bank)bank.hidden=!['accountNumber','accountHolder','bankAndBranch','ifsc'].some(k=>fieldOn(k,true));
}
function numberFields(o,invoice=false){
  const s=state.data.suggestions,locked=issued(o),p=state.data.settings.plateOptions;
  const plateLocked=locked||!!o.plateNumber;
  const custom=!plateLocked&&p.mode==='custom';
  const plate=plateLocked?o.plateNumber:s.plateNumber;
  const serial=plateLocked?o.serialNumber:custom?'':s.serialNumber;
  const serialInput=input('Serial No. *','serialNumber',serial,plateLocked?'readonly':'required');
  return `<div class="pair">
    ${input('Invoice No. *','invoiceNumber',locked?o.invoiceNumber:s.invoiceNumber,locked||state.data.settings.raw.InvoiceMode!=='custom'?'readonly':'required maxlength="32" placeholder="Enter unique number"')}
    ${invoice?input('Invoice Date *','invoiceDate',o.deliveryDate||today(),'required','date'):serialInput}
    </div>
    ${custom?`<label>Plate No. / UCC · last digits *
      <input name="plateNumber" inputmode="numeric" pattern="[0-9]{1,6}" maxlength="6" required placeholder="144" oninput="customPlate(this)">
      <small id="custom-code" aria-live="polite">${esc(p.base)}…</small></label>`:
      input('Plate No. / UCC','plateNumber',plate,'readonly')}
    ${invoice?serialInput:''}`;
}
function allocationBlocked(o){
  if(o.plateNumber||!invoiceRequired('plateNumber')||issued(o)||o.voucher!=='Yes'||state.data.settings.plateOptions.mode==='custom'||state.data.suggestions.plateNumber)return false;
  setModal(header('No available plates',o.customerId)+`<div class="modal-body"><p>Add available numbers or switch allocation mode in Settings.</p></div>
    <footer class="form-actions"><button class="btn btn-secondary" onclick="closeModal()">Cancel</button>
    <button class="btn btn-primary" onclick="closeModal();showView('settings')">Plate settings</button></footer>`);
  return true;
}
function settingsGroup(label,hint,body,open=false){
  return `<details class="card settings-group" ${open?'open':''}><summary><span>${label}<small>${hint}</small></span>${icon('expand_more')}</summary>
    <div class="stack settings-body">${body}</div></details>`;
}

async function getFormOrder(id) {
  const request=++version;
  const s=await run('getBootstrap');
  if(request!==version) return;
  state.data=s;
  const order = s.orders.find(o=>o.orderId===id);
  if(!order) throw new Error('This order is no longer available. Refresh the list.');
  return order;
}
async function openDelivery(orderId) {
  const o=await getFormOrder(orderId);
  if(!o) return;
  const request=version;
  const d=await run('getOrderDetail',orderId);
  if(request!==version)return;
  const editing=o.status==='Delivered',canIssue=issued(o)||o.voucher==='Yes';
  const p=d.payments.find(x=>x.PaymentType==='Delivery payment'&&!x.placeholder);
  const delivery=group('Delivery Details',`
    ${input('Delivery Date *','deliveryDate',o.deliveryDate || today(),'required','date')}
    ${noteBox('deliveryRemarks',o.deliveryRemarks,'Delivery notes (optional)')}`);
  const numbers=`<label class="card row bill-switch"><span>Handover Invoice?<small>${issued(o)?'Use existing subsidy invoice '+esc(o.invoiceNumber):canIssue?'Issue a subsidy invoice':'Voucher Yes is required for invoicing'}</small></span>
    <input type="checkbox" role="switch" id="handover" ${d.handover?'checked':''} ${canIssue?'':'disabled'}></label>
    <fieldset class="plain-fields" id="handover-fields" hidden disabled>${issued(o)?'':invoiceWarning(o)}${group('Subsidy invoice',numberFields(o))}</fieldset>`;
  const payment=group('Delivery Payment',input('Payment date','paymentDate',p?.PaymentDate||o.deliveryDate||today(),'required','date')+payWidgetHtml('delp',paymentInit(p?.lines||[]),'paymentNote',p?.Note,true));
  setModal(header(editing?'Edit Delivery':'Deliver Machine','Order '+o.customerId)+`
    <form id="delivery-form"><div class="modal-body stack">${contextStrip(o)}
        ${billBreakdown(o)}
        <div class="delivery-layout"><div class="stack">${delivery}${numbers}</div>${payment}</div>
      </div>${actions(icon('local_shipping')+(editing?'Save Changes':'Confirm Delivery'))}
    </form>`,'grouped wide');
  const form=$('delivery-form'),h=$('handover'),box=$('handover-fields');
  h.onchange=()=>{
    if(h.checked&&!o.plateNumber&&invoiceRequired('plateNumber')&&!issued(o)&&state.data.settings.plateOptions.mode!=='custom'&&!state.data.suggestions.plateNumber){
      toast('No plates available. Update plate settings first.',true);h.checked=false;
    }
    box.disabled=box.hidden=!h.checked;
  };
  h.onchange();
  invoiceControls(form);
  updatePayWidget('delp');
  const initial=JSON.stringify(readPayWidget('delp'));
  if(!p)form.elements.deliveryDate.onchange=()=>form.elements.paymentDate.value=form.elements.deliveryDate.value;
  form.onsubmit=async e=>{
    e.preventDefault();
    const lines=readPayWidget('delp');
    const payload={orderId,isEdit:editing,handover:h.checked,...Object.fromEntries(new FormData(form)),
      payment:{lines,paymentId:p?.PaymentId,updatedAt:p?.UpdatedAt,changed:initial!==JSON.stringify(lines)}};
    await afterSave(await run('saveDelivery',payload));
    toast(editing?'Delivery updated':'Delivered!');
  };
}
function invoiceActions(x,report=false){
  const link=x.InvoiceId&&x.Source!=='Normal bill'?`<button class="link" data-id="${esc(x.InvoiceId)}"
    onclick="manageInvoiceLink(this)">${report?icon(x.CustomerId?'link_off':'link'):''}${x.CustomerId?'Unlink':'Link customer'}</button>`:'';
  const buttons=link+deleteInvoiceButton(x,report);
  if(!report)return link?`<div class="plate-actions invoice-links">${buttons}</div>`:buttons;
  return reportMenu('invoice '+x.InvoiceNumber,buttons);
}
function reportMenu(label,buttons){
  return `<details class="menu">
    <summary aria-label="Actions for ${esc(label)}">${icon('more_vert')}</summary>
    <div class="popover">${buttons}</div>
  </details>`;
}
async function manageInvoiceLink(button){
  const inv=state.view==='profile'?state.selected.invoice:state.registries.invoices.find(x=>x.InvoiceId===button.dataset.id);
  if(!inv||inv.InvoiceId!==button.dataset.id)return toast('Refresh and try again.',true);
  const link=!inv.CustomerId;
  async function apply(o){
    if(!o)throw Error('Refresh to load the customer.');
    const label=inv.InvoiceNumber+' ('+inv.CustomerName+')';
    const target=o.customerId+' · '+o.customerName+' · '+o.machine;
    const message=link?`Link invoice ${label} to ${target}? ${inv.Source==='Uploaded PDF'?`Booking total ${money(o.totalBill)} stays unchanged. PDF total ${money(inv.TotalBill)}.`:`Booking total ${money(o.totalBill)} will use the invoice total ${money(inv.TotalBill)} while linked.`} Check the buyer and machine before confirming. Payments and the original PDF stay unchanged.`:
      `Unlink invoice ${label} from ${target}? The PDF, plate and S/N stay with the standalone bill in Reports. Payments stay with the booking. Its original price and current tax settings apply again. Invoice handover will be cleared.`;
    await run('changeInvoiceLink',{action:link?'link':'unlink',invoiceId:inv.InvoiceId,from:inv.OrderId,
      number:inv.InvoiceNumber,fileId:inv.FileId,updatedAt:inv.UpdatedAt,orderId:o.orderId,
      name:o.customerName,customerId:o.customerId,orderUpdatedAt:o.updatedAt},message);
    if(link)closeModal();
    await refreshApp();
    toast(link?'Invoice linked to '+o.customerId:'Unlinked. Saved under Reports · Subsidy bill');
  }
  if(!link)return apply(state.view==='profile'?state.selected.order:state.data.orders.find(o=>o.orderId===inv.OrderId));
  setModal(header('Link customer','Invoice #'+inv.InvoiceNumber)+`<div class="modal-body stack">
    <div class="inset"><b>${esc(inv.CustomerName)} · ${money(inv.TotalBill)}</b>
      <p>${esc([inv.buyerMobile,inv.buyerMachine,dateText(inv.InvoiceDate)].filter(Boolean).join(' · '))}</p></div>
    <label>Find a booking<input type="search" id="link-search" placeholder="Name, ID, phone, village or reference"></label>
    <p>Only Voucher Yes bookings without an invoice, plate or S/N can be linked.</p>
    <div id="link-results"></div></div>`);
  const search=$('link-search'),list=$('link-results');
  const eligible=state.data.orders.filter(o=>o.voucher==='Yes'&&!issued(o)&&!o.plateNumber&&!o.serialNumber);
  search.oninput=()=>{
    const terms=search.value.toLowerCase().trim().split(/\s+/);
    const matches=eligible.filter(o=>terms.every(t=>Object.values(o).join(' ').toLowerCase().includes(t)));
    list.innerHTML=matches.map(o=>`<button type="button" class="item"><span><b>${esc(o.customerName)} · ${esc(o.customerId)}</b>
      <small>${esc([o.mobile,o.machine,o.address,amount(o.totalBill)].filter(Boolean).join(' · '))}</small></span>${icon('chevron_right')}</button>`).join('')||
      '<p class="empty">No matching eligible bookings. To create a customer, tap the invoice, then choose Add customer.</p>';
    list.querySelectorAll('button').forEach((b,i)=>b.onclick=()=>apply(matches[i]));
  };
  search.oninput();
  search.focus();
}
function deleteInvoiceButton(x,report=false){
  return `<button class="link negative" data-order="${esc(x.OrderId)}" data-customer="${esc(x.CustomerId)}" data-id="${esc(x.InvoiceId)}" data-number="${esc(x.InvoiceNumber)}" onclick="removeInvoice(this)">${report?icon('delete'):''}Delete invoice</button>`;
}
async function removeInvoice(button){
  const {order,id,number,customer}=button.dataset;
  await run('deleteInvoice',order,id,number,customer);
  await refreshApp();
  toast('Invoice deleted. Plate No. and S/N were not deleted.');
}
function backupButton(){
  return `<button class="link backup" onclick="downloadBackup(this)">${icon('download')}Download customers PDF</button>`;
}
async function downloadBackup(button){
  await confirmAction('getBackup',false,'Include all customers, archived bookings and individual payments. Store this private PDF securely.');
  button.disabled=true;
  try{
    const bytes=Uint8Array.from(atob(await run('getBackup')),c=>c.charCodeAt(0));
    download(bytes,'Customers-'+today()+'.pdf','application/pdf');
  }finally{button.disabled=false;}
}
function recordSummary(o) {
  return `Bookings (${o.orderIds.length}) · Archived (${o.archived}) · Invoices (${o.invoices}) · Payments (${o.payments}) · Docs (${o.documents})`;
}
async function deleteOrderPrompt(id) {
  const request=++version;
  const records=await run('getCustomerRecords');
  if (request!==version) return;
  const record=records.find(x=>x.orderIds.includes(id));
  if(!record) return toast('This booking is no longer available. Refresh the list.',true);
  confirmCustomerRemoval(record);
}
function confirmCustomerRemoval(o) {
  setModal(header('Delete Customer','Customer ID · '+o.customerId)+`
    <form id="delete-form"><div class="modal-body stack">
      <p>Deleting <b>${esc(o.customerName)}</b> permanently removes all their bookings, invoices, payments, documents, serial and plate numbers.</p>
      <div class="inset">${recordSummary(o)}</div>
      ${input('App password','password','','autocomplete="current-password" required','password')}
    </div>${actions('Delete Customer','closeModal()','Cancel',true)}</form>`);
  $('delete-form').onsubmit=async e=>{
    e.preventDefault();
    await run('deleteCustomer',o.customerId,e.target.password.value,o.revision);
    closeModal();
    if(state.view==='profile') state.view='orders';
    state.selected=null;
    state.bookingDraft=null;
    state.records=[];
    state.registries=null;
    state.payLogs=[];
    await refreshApp();
    toast('Customer deleted');
  };
}
async function shrinkImage(file,logo=false,forceJPEG=false){
  if(!forceJPEG && file.size<=150000 && /^(image\/(jpeg|png|webp))$/.test(file.type))return file;
  let bmp;
  try{bmp=await createImageBitmap(file);}
  catch{throw new Error('This image cannot be read. Choose a JPEG, PNG or WebP.');}
  try{
    const cv=document.createElement('canvas'),g=cv.getContext('2d');
    const type=logo?'image/png':'image/jpeg';
    let scale=Math.min(1,(logo?960:1920)/Math.max(bmp.width,bmp.height));
    for(let step=0;step<16;step++,scale*=.8){
      cv.width=Math.max(1,Math.round(bmp.width*scale));
      cv.height=Math.max(1,Math.round(bmp.height*scale));
      if(!logo){g.fillStyle='#fff';g.fillRect(0,0,cv.width,cv.height);}
      g.imageSmoothingQuality='high';
      g.drawImage(bmp,0,0,cv.width,cv.height);
      for(const quality of logo?[1]:[.86,.77,.68,.58]){
        const blob=await new Promise(resolve=>cv.toBlob(resolve,type,quality));
        if(blob?.size&&blob.size<=150000)return new File([blob],file.name.replace(/\.\w+$/,'')+(logo?'.png':'.jpg'),{type});
      }
    }
    throw new Error('Could not compress this image below 150 KB.');
  }finally{bmp.close();}
}
function showUpload(id) {
  const o=state.data.orders.find(x=>x.orderId===id);
  if(!o) return;
  const photo=state.detailTab!=='documents' || state.view!=='profile';
  setModal(header(photo?'Upload Photo':'Upload Document','Order '+o.customerId)+`
    <form id="upload-form"><div class="modal-body stack">${contextStrip(o)}
      <label>Category<select id="doc-cat">${['Delivery photo','Aadhaar','Subsidy form','Invoice','Other'].map(x=>`<option>${x}</option>`).join('')}</select></label>
      <small>Images are compressed to 150 KB or less. PDFs up to 3 MB.</small>
      <label>File *<input type="file" id="doc-file" accept="image/*,application/pdf" required></label>
    </div>${actions(icon('upload_file')+'Upload')}</form>`);
  $('upload-form').onsubmit=async e=>{
    e.preventDefault();
    let file=$('doc-file').files[0];
    const category=$('doc-cat').value;
    file=await compressDocument(file);
    if(file.size>3145728) throw new Error('After compression the file must be under 3 MB.');
    const base64=await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result.split(',')[1]);
      reader.onerror=()=>reject(reader.error);
      reader.readAsDataURL(file);
    });
    await afterSave(await run('uploadDocument',{orderId:id,category,fileName:file.name,mimeType:file.type,base64}),'documents');
    toast('Saved · '+Math.ceil(file.size/1000)+' KB');
  };
}
function openAddMenu(){
  if(!state.data)return;
  setModal(header('Add')+`<div class="modal-body stack add-menu">
    <button class="card row" onclick="openQuickInvoiceModal()">${icon('receipt_long')}<span>Issue Invoice<small>Earlier booking or existing customer</small></span>${icon('chevron_right')}</button>
    <button class="card row" onclick="startNewBooking()">${icon('person')}<span>Create Customer<small>New booking and advance payment</small></span>${icon('chevron_right')}</button>
  </div>`);
}
function quickInvoiceButton(){
  return `<button class="btn btn-secondary" onclick="openQuickInvoiceModal()">${icon('receipt_long')}Invoice</button>`;
}
function searchInvoiceCustomers(){
  const q=$('buyer-query').value.trim().toLowerCase();
  const terms=q.split(/\s+/);
  const results=state.data.orders.filter(o=>{
    const values=Object.values(o).join(' ').toLowerCase();
    const extra=[dateText(o.dateOfVisit),dateText(o.expectedDeliveryDate),dateText(o.deliveryDate),
      o.plateNumber?.replace(/\/(\d+)$/,(_,n)=>'/'+n.padStart(6,'0')),money(o.totalBill),money(o.balanceDue)].join(' ').toLowerCase();
    return terms.every(t=>values.includes(t)||extra.includes(t));
  });
  $('buyer-options').innerHTML=results.map(o=>{
    const status=issued(o)?'Issued · '+o.invoiceNumber:o.voucher==='Yes'?'Issue invoice':'Voucher No';
    const info=[o.customerId,o.machine,o.mobile,o.reference,o.address,o.serialNumber&&'S/N '+o.serialNumber].filter(Boolean);
    return `<button type="button" class="item" onclick="selectInvoiceCustomer('${esc(o.orderId)}')">
      <span><b>${esc(o.customerName)}</b><small>${esc(info.join(' · '))}</small></span>
      <small class="${o.voucher==='Yes'&&!issued(o)?'positive':''}">${esc(status)}</small>${icon('chevron_right')}</button>`;
  }).join('')||'<p class="empty">No matching bookings. Use the form below for an earlier booking.</p>';
}
async function selectInvoiceCustomer(id){
  closeModal();
  await openOrder(id);
  if(state.view!=='profile'||state.selected.order.orderId!==id)return;
  if(issued(state.selected.order))return toast('Already issued. Use View Invoice in the profile.');
  await openInvoiceModal(id);
}
const lineKeys=['name','hsn','quantity','rate','cgst','sgst'];
function lineFields(defaults=false){
  const s=state.data.settings;
  const values=JSON.parse(s.raw.NormalDefaults||'null')||{name:'',hsn:s.hsn,quantity:1,rate:s.defaultTotalBill||'',cgst:s.cgst,sgst:s.sgst};
  const labels=['Item description','HSN / SAC','Quantity','Rate before GST (₹)','CGST (%)','SGST (%)'];
  return `<div class="form-grid">${lineKeys.map((k,i)=>{
    const required=defaults?!['name','rate','hsn'].includes(k):invoiceRequired(itemFields[k],true);
    const attrs=i<2?'maxlength="'+(i===0?120:20)+'"':`step="0.01" min="${i<4?'0.01':'0'}" max="${[999999,9999999999,100,100][i-2]}"`;
    return input(labels[i]+(required?' *':''),(defaults?'default_':'item_')+k,values[k],attrs+(required?' required':''),i<2?'text':'number');
  }).join('')}</div>`;
}
function addLine(){
  const list=$('line-items');
  if(list.children.length>=100)return toast('Maximum 100 items',true);
  list.insertAdjacentHTML('beforeend',`<section class="card stack"><div class="row"><h3></h3>
    <button class="link negative" type="button" onclick="this.closest('section').remove();lineTotals()">Remove</button></div>
    ${lineFields()}<small></small></section>`);
  lineTotals();
}
function readItems(){
  return [...$('line-items').children].map(row=>Object.fromEntries(lineKeys.map(k=>[k,row.querySelector('[name=item_'+k+']').value])));
}
function previewItem(row){
  const s=state.data.settings;
  return resolveItem(row,s.normalConfig,s);
}
function lineTotals(){
  const separate=$('different-taxes').checked;
  for(const key of ['name','hsn','quantity','rate']){
    for(const el of $('line-items').querySelectorAll('[name=item_'+key+']')){
      const hidden=!fieldOn(key==='name'?'machine':key,true);
      el.disabled=el.closest('label').hidden=hidden;
      if(hidden&&!el.value)el.value=({name:'Item',quantity:1,rate:state.data.settings.defaultTotalBill,hsn:''})[key];
    }
  }
  for(const k of ['cgst','sgst']){
    const inputs=$('line-items').querySelectorAll('[name=item_'+k+']');
    inputs.forEach((el,i)=>{
      const shared=!separate&&i>0;
      el.closest('label').hidden=el.disabled=shared||!fieldOn(k+'Rate',true);
      if(shared){
        el.dataset.individual??=el.value;
        el.value=inputs[0].value;
      }else if(separate&&el.dataset.individual!==undefined){
        el.value=el.dataset.individual;
        delete el.dataset.individual;
      }
    });
  }
  const items=readItems();
  [...$('line-items').children].forEach((row,i)=>{
    row.querySelector('h3').textContent='Item '+(i+1);
    row.querySelector('button').hidden=items.length===1;
    const note=row.querySelector('small');
    try{
      const t=normalBill([previewItem(items[i])]);
      note.textContent=`CGST ${t.cgst}% · ${money(t.cgstAmount)} / SGST ${t.sgst}% · ${money(t.sgstAmount)} · Total ${money(t.totalBill)}`;
    }catch{note.textContent='Complete item details';}
  });
  try{
    const t=normalBill(items.map(previewItem));
    $('line-total').innerHTML=`<span>${items.length} item(s) · GST ${money(t.cgstAmount+t.sgstAmount)}</span><strong>${money(t.totalBill)}</strong>`;
  }catch(e){$('line-total').textContent=e.message;}
}
function setBillType(form){
  const subsidy=$('subsidy-toggle').checked;
  const blocked=subsidy&&form.dataset.blocked==='true';
  form.querySelector('.buyer-picker').hidden=!subsidy;
  $('plate-warning').hidden=!blocked;
  $('direct-fields').hidden=blocked;
  form.querySelector('.form-actions .btn-primary').hidden=blocked;
  for(const field of form.querySelectorAll('[name=serialNumber],[name=plateNumber]')){
    field.disabled=!subsidy;
    field.closest('label').hidden=!subsidy;
  }
  if(subsidy&&form.dataset.prefilled){
    const defaults=JSON.parse(state.data.settings.raw.NormalDefaults||'{}');
    for(const k of ['customerName','address','pinCode','mobile']){
      if(form.elements[k].value===defaults[k])form.elements[k].value='';
    }
    form.elements.pinCode.dispatchEvent(new Event("input"));
    delete form.dataset.prefilled;
  }
  if(!subsidy&&!form.dataset.prefilled){
    const defaults=JSON.parse(state.data.settings.raw.NormalDefaults||'{}');
    for(const k of ['customerName','address','pinCode','mobile']){
      if(!form.elements[k].value&&defaults[k])form.elements[k].value=defaults[k];
    }
    form.elements.pinCode.dispatchEvent(new Event("input"));
    form.dataset.prefilled='yes';
  }
  $('tax-choice').hidden=subsidy||(!fieldOn('cgstRate',true)&&!fieldOn('sgstRate',true));
  $('normal-items').hidden=$('normal-items').disabled=subsidy;
  for(const key of ['machine','totalBill']){
    const el=form.elements[key];
    el.disabled=!subsidy;el.closest('label').hidden=!subsidy;
  }
  form.querySelector('.tax-preview').hidden=form.querySelector('.subsidy-hsn').hidden=!subsidy;
  if(!subsidy&&!$('line-items').children.length)addLine();
  invoiceControls(form,!subsidy);
  form.querySelector('.subsidy-hsn').hidden=!subsidy||!fieldOn('hsn');
  $('bill-kind').textContent=subsidy?'Yes · Subsidy':'No · Normal';
  $('bill-note').textContent=subsidy?'Direct subsidy bills count as Voucher Yes. Existing bookings use their saved voucher status.':'Saved only in Reports → Invoices. No customer profile or booking will be created.';
}
async function openQuickInvoiceModal(){
  const request=++version;
  const data=await run('getBootstrap');
  if(request!==version)return;
  state.data=data;
  const s=data.settings;
  const blocked=invoiceRequired('plateNumber')&&s.plateOptions.mode!=='custom'&&!data.suggestions.plateNumber;
  const picker=`<details class="card buyer-picker">
    <summary>${icon('list_alt')}Select from existing ${icon('expand_more')}</summary>
    <input id="buyer-query" aria-label="Search existing customers" type="search" placeholder="Name, ID, village, reference, S/N, mobile…" oninput="searchInvoiceCustomers()">
    <div id="buyer-options"></div>
  </details>`;
  const body=`<div id="direct-fields" class="stack">
    <div class="invoice-columns">
    ${group('Bill to',`
      ${input('Full name *','customerName','','required autocomplete="off"')}
      <div class="pair">${input('Mobile *','mobile','','required inputmode="numeric" pattern="[0-9]{10}" maxlength="10" placeholder="10 digits"','tel')}
      ${input('PIN code *','pinCode','','required inputmode="numeric" pattern="[0-9]{6}" maxlength="6" placeholder="6 digits"')}</div>
      <div id="locations"></div>
      ${noteBox('address','','Village, taluka and district')}
      ${input('Customer GSTIN','customerGstin','','autocomplete="off" autocapitalize="characters" maxlength="15" pattern="[A-Za-z0-9]{15}" placeholder="15-character GSTIN" oninput="this.value=this.value.toUpperCase()"')}
      <label>Machine *<input name="machine" required list="invoice-machines" placeholder="Select or type machine">
        <datalist id="invoice-machines">${s.machines.map(m=>`<option value="${esc(m)}"></option>`).join('')}</datalist></label>
    `)}
    ${group('Invoice details',`
      ${numberFields({},true)}
      ${input('Before GST (₹) *','totalBill',s.defaultTotalBill,'min="0.01" max="9999999999.99" required step="0.01" oninput="previewGST(this.form)" '+(s.lockTotalBill?'readonly':''),'number')}
      <small class="subsidy-hsn">HSN / SAC · ${esc(s.hsn)}</small>
      <div class="tax-preview"></div>
    `)}
    </div>
    <fieldset id="normal-items" class="plain-fields stack" disabled hidden>
      <div id="line-items" class="stack" oninput="lineTotals()"></div>
      <button type="button" class="btn btn-secondary" onclick="addLine()">+ Add item</button>
      <div id="line-total" class="live-bar" aria-live="polite"></div>
      <details class="card"><summary>Bank details for this bill</summary><div class="form-grid">
        ${input('Account holder *','accountHolder',s.raw.AccountHolder)}
        ${input('Bank and branch *','bankAndBranch',s.raw.BankAndBranch)}
        ${input('Account number *','accountNumber',s.raw.AccountNumber)}
        ${input('IFSC *','ifsc',s.raw.IFSC)}
      </div></details>
    </fieldset></div>`;
  setModal(header('Issue Invoice')+`<form id="standalone" data-blocked="${blocked}">
    <div class="modal-body stack">
      <label class="card row bill-switch"><span>Subsidy bill?<small id="bill-kind"></small></span>
        <input type="checkbox" role="switch" aria-label="Subsidy bill?" id="subsidy-toggle" checked onchange="setBillType(this.form)">
      </label>
      <label id="tax-choice" class="tick" hidden><input type="checkbox" id="different-taxes" onchange="lineTotals()">Different taxes?</label>
      <p id="bill-note"  aria-live="polite"></p>${picker}
      <div class="card" hidden id="plate-warning">No plates available for subsidy bills. Add numbers or change mode in Settings.</div>${body}
    </div>
    ${actions('Issue Invoice')}
  </form>`,'wide');
  searchInvoiceCustomers();
  $('buyer-query').onkeydown=e=>{if(e.key==='Enter')e.preventDefault();};
  const form=$('standalone');
  form.addEventListener('invalid',e=>{const box=e.target.closest('details');if(box)box.open=true;},true);
  setBillType(form);

  previewGST(form);
  setupBooking(form);
  invoiceControls(form);
  form.onsubmit=async e=>{
    e.preventDefault();
    const p=Object.fromEntries(new FormData(form));
    if(!$('subsidy-toggle').checked){p.groupTaxes=$('different-taxes').checked;p.items=readItems();normalBill(p.items.map(previewItem));}
    const result=await run('issueStandalone',{...p,billType:$('subsidy-toggle').checked?'subsidy':'normal',cgst:s.cgst,sgst:s.sgst,hsn:s.hsn});
    showSavedInvoice(result,!result.normal);
    await refreshApp();
  };
}

function showSavedInvoice(r,ask=false){
  const url='/api/file?id='+encodeURIComponent(r.fileId);
  const buyer=r.standalone;
  const question=buyer?`<div class="save-buyer inset">
    <b>Add ${esc(buyer.Name)} as a new customer?</b>
    <p>The invoice is already saved under Reports → Invoices.</p>
    <div class="pair"><button class="btn btn-secondary" id="skip-buyer">No, invoice only</button>
    <button class="btn btn-primary" id="link-buyer">Yes, add customer</button></div>
  </div>`:'';
  setModal(header('Invoice #'+r.invoiceNumber,r.normal?'Normal bill · Saved in Reports':buyer?'Saved in Reports':'Saved in Docs')+`<div class="modal-body stack">
    ${ask?question:''}
    <iframe title="Invoice PDF" src="${url}" style="width:100%;height:${ask?'40':'60'}vh;border:none"></iframe></div>
    <footer class="form-actions invoice-actions">
      ${buyer&&!ask?'<button class="link" id="link-buyer">Add customer</button>':''}
      <a class="btn btn-secondary" target="_blank" rel="noopener" href="${url}">Open / Print</a>
      <a class="btn btn-primary" href="${url}" download="Invoice-${esc(r.invoiceNumber)}.pdf">Download PDF</a></footer>`,'print-sheet');
  if(buyer){
    $('link-buyer').onclick=()=>addInvoiceCustomer(r);
    if(ask)$('skip-buyer').onclick=()=>showSavedInvoice(r);
  }
}

function addInvoiceCustomer(r){
  const b=r.standalone,keys=state.data.settings.requiredCustomerFields,required=keys.includes('reference');
  const missing=[['Name','customerName'],['Mobile','mobile'],['PinCode','pinCode'],['Address','address'],['Machine','machine']]
    .filter(([prop])=>!b[prop]).map(([,key])=>{
      const must=key==='machine'||keys.includes(key);
      return input((customerFields[key]||'Machine')+(must?' *':''),key,'',must?'required':'');
    }).join('');
  setModal(header('Create Customer','Invoice #'+r.invoiceNumber)+`<form id="link-customer">
    <div class="modal-body stack">
      <div class="inset"><b>${esc(b.Name)}</b><p>${esc(b.Mobile)} · ${esc(b.Machine)}</p>
        <p>${esc(b.Address)} · ${esc(b.PinCode)}</p></div>
      ${missing}<p>The invoice will be linked to a new booking. Balance due starts at ${money(b.totalBill)}. Record earlier payments from the profile.</p>
      <div class="pair">${bookingDates()}</div>
      ${input('Reference'+(required?' *':''),'reference','',required?'required':'')}
      ${noteBox('remarks','','Booking notes (optional)')}
    </div>${actions('Create Customer','closeModal()','Back')}
  </form>`);
  const form=$('link-customer');
  form.querySelector('.btn-secondary').onclick=()=>showSavedInvoice(r,true);
  if(state.data.settings.raw.StrictDelivery==='Yes'){
    form.elements.dateOfVisit.oninput=()=>form.elements.expectedDeliveryDate.min=form.elements.dateOfVisit.value?plusDays(form.elements.dateOfVisit.value,1):'';
  }
  form.onsubmit=async e=>{
    e.preventDefault();
    const detail=await run('attachInvoiceCustomer',b.OrderId,Object.fromEntries(new FormData(form)));
    await afterSave(detail,'documents');
    await customerReceipt(detail);
  };
}

async function openInvoiceModal(orderId) {
  const o=await getFormOrder(orderId);
  if(!o) return;
  if(issued(o)) {
    closeModal();
    await openOrder(orderId);
    return toast('Invoice already issued. Use View Invoice.');
  }
  if(o.voucher!=='Yes'){
    setModal(header('Voucher required',o.customerName)+`<div class="modal-body stack">
      <p>Voucher Applied is set to No. Edit this booking, change it to Yes and save before issuing an invoice.</p>
    </div><footer class="form-actions"><button class="btn btn-secondary" onclick="closeModal()">Cancel</button>
    <button class="btn btn-primary" onclick="editOrder('${esc(o.orderId)}')">${icon('edit')}Edit Booking</button></footer>`);
    return;
  }
  const missing=['customerName','mobile','address','pinCode'].filter(k=>invoiceRequired(k)&&!String(k==='customerName'?o.customerName===o.customerId?'':o.customerName:o[k]||'').trim());
  if(invoiceRequired('mobile')&&o.mobile&&!invoiceMobile(o.mobile))missing.push('mobile');
  if(invoiceRequired('pinCode')&&o.pinCode&&!/^\d{6}$/.test(o.pinCode))missing.push('pinCode');
  if(missing.length){
    setModal(header('Complete customer details',o.customerId)+`<div class="modal-body">Please enter ${missing.map(k=>k==='mobile'?'a 10-digit mobile number':k==='pinCode'?'a 6-digit PIN':customerFields[k]).join(', ')} before issuing this invoice.</div>
      <footer class="form-actions"><button class="btn btn-secondary" onclick="closeModal()">Cancel</button><button class="btn btn-primary" onclick="editOrder('${esc(orderId)}')">Edit Booking</button></footer>`);
    return;
  }
  if(allocationBlocked(o))return;
  setModal(header('Create Invoice','Order '+o.customerId)+`
    <form id="invoice-form"><div class="modal-body stack">
      ${contextStrip(o)}
      ${billBreakdown(o)}
      ${fieldOn('hsn')?`<small>HSN / SAC · ${esc(o.hsn)}</small>`:''}
      ${invoiceWarning(o)}${group('Invoice Details',numberFields(o,true),'* Required')}
      <p>Change a plate and its serial number later in Reports → Plate No.</p>
    </div>${actions(icon('receipt_long')+'Issue Invoice')}</form>`,'grouped');
  invoiceControls($('invoice-form'));
  $('invoice-form').onsubmit=async e=>{
    e.preventDefault();
    try {
      const d=await run('generateInvoice',orderId,Object.fromEntries(new FormData(e.target)));
      await afterSave(d);
      await printInvoice(orderId);
    } catch(error) {
      if (/already issued/i.test(error.message)) {closeModal();await refreshApp();}
      toast(error.message,true);
    }
  };
}

function renderSettingsView() {
  const s = state.data.settings.raw || {};
  const fields = state.data.settings.invoiceFields || [];
  const fcfg = state.data.settings.invoiceFieldConfig || {};
  const buyerDefaults=JSON.parse(s.NormalDefaults||'{}');
  const archived = state.records.map((record,index)=>({record,index})).filter(({record})=>record.archived===record.orderIds.length);
  const settings=state.data.settings;
  const mode={increment:'Automatic sequence',list:'From list',custom:'Custom entry'}[settings.plateOptions.mode];
  setContent(`<div class="page-title"><div><h1>Settings</h1><p>Choose a section to edit, then save your changes.</p></div></div>
    <form class="stack preferences" onsubmit="return submitSettings(event)">
      ${settingsGroup('Plate numbers &amp; UCC',mode,plateSettings(settings),true)}
      ${settingsGroup('Customer details','Required fields and delivery dates',customerOptions(settings))}
      ${settingsGroup('Billing &amp; GST','Base amount, tax rates and HSN / SAC',`<div class="form-grid">
      <div><label>Default Total Bill Amount (₹) · Before GST</label><input name="DefaultTotalBill" required min="0" step="0.01" oninput="previewGST(this.form)" type="number" value="${esc(s.DefaultTotalBill || '149000')}"></div>
      <div><label>Lock Total Bill on Form?</label><select name="LockTotalBill"><option value="Yes" ${(s.LockTotalBill || 'Yes') === 'Yes' ? 'selected' : ''}>Yes (Settings only)</option><option value="No" ${s.LockTotalBill === 'No' ? 'selected' : ''}>No</option></select></div>
      <section class="stack config full">
        <h3>GST &amp; invoice total</h3>
        <div class="pair">
          ${input('CGST (%)','CGST',state.data.settings.cgst,'required min="0" max="100" step="0.01" oninput="previewGST(this.form)"','number')}
          ${input('SGST (%)','SGST',state.data.settings.sgst,'required min="0" max="100" step="0.01" oninput="previewGST(this.form)"','number')}
        </div>
        ${input('HSN / SAC','HSN',state.data.settings.hsn,'maxlength="20"')}
        <div class="tax-preview" aria-live="polite"></div>
        <small>Rates apply to bookings without an invoice. Issued totals stay fixed. CSV totalBill is before GST.</small>
      </section>
      </div>`)}
      ${settingsGroup('Invoice numbering','Shared by normal and subsidy bills',`
        <div class="choices">${['increment','custom'].map(m=>`<label class="tick"><input name="InvoiceMode" type="radio" value="${m}" ${(s.InvoiceMode||'increment')===m?'checked':''}>${m==='increment'?'Auto increment · first available':'Custom · enter each number'}</label>`).join('')}</div>
      <div><label>Invoice Starting Number</label><input name="InvoiceStartNumber" required min="1" max="999999999999" type="number" value="${esc(s.InvoiceStartNumber || '470')}"></div>
      `)}
      ${settingsGroup('Subsidy invoice setup','Template, logo and fields',`${settingsExtras(s,fields,fcfg)}`)}
      ${settingsGroup('Normal invoice setup','Default item, GST, template and fields',`<h3>Prefill each item</h3>${lineFields(true)}
        <details><summary>Optional buyer defaults</summary><div class="form-grid">
        ${input('Name','default_customerName',buyerDefaults.customerName)}
        ${input('Mobile','default_mobile',buyerDefaults.mobile,'pattern="[0-9]{10}"')}
        ${input('Address','default_address',buyerDefaults.address)}
        ${input('PIN','default_pinCode',buyerDefaults.pinCode,'pattern="[0-9]{6}"')}
        </div></details>`+settingsExtras(s,settings.normalFields,settings.normalConfig,true))}
      ${settingsGroup('Bank details','Account printed on the invoice',`
        <div class="form-grid">
          ${input('Account holder','AccountHolder',s.AccountHolder)}
          ${input('Bank and branch','BankAndBranch',s.BankAndBranch)}
          ${input('Account number','AccountNumber',s.AccountNumber)}
          ${input('IFSC','IFSC',s.IFSC)}
        </div>
      `)}
      ${settingsGroup('Business &amp; booking options','Address, machines and UPI accounts',`<div class="form-grid">
      ${input('App header name','HeaderName',s.HeaderName,'maxlength="60" placeholder="Use business name"')}
      <div><label>Business Name</label><input name="BusinessName" value="${esc(s.BusinessName || '')}"></div>
      <div><label>Business Address</label><input name="BusinessAddress" value="${esc(s.BusinessAddress || '')}"></div>
      <div><label>Machines (one per line)</label><textarea name="Machines">${esc(s.Machines || '')}</textarea></div>
      <div><label>UPI Accounts (one per line)</label><textarea name="UPIAccounts">${esc(s.UPIAccounts || '')}</textarea></div>
      </div>`)}
      <div class="form-actions"><button class="btn btn-primary">${icon('check')} Save Settings</button></div>
    </form>
    <h2 class="records-title">Customer records</h2>
    ${csvSection()}
    <section class="panel card" style="margin-bottom:16px">
      <header><h3>Customers (${state.records.length})</h3><small>Archived (${archived.length})</small></header>
      ${archived.map(({record,index})=>`<div class="item">
        <span><code>${esc(record.customerId)}</code> · ${esc(record.customerName)}<small>${recordSummary(record)}</small></span>
        <button type="button" class="negative" aria-label="Delete archived customer ${esc(record.customerId)}" onclick="confirmCustomerRemoval(state.records[${index}])">${icon('delete')}Delete</button>
      </div>`).join('')}
    </section>`);
  const form=document.querySelector('.preferences');
  form.addEventListener('invalid',e=>{const section=e.target.closest('details');if(section)section.open=true;},true);
  platePreview(form.querySelector('.plate-config'));
  previewGST(document.querySelector('[name="DefaultTotalBill"]').form);
}

async function submitSettings(e) {
  e.preventDefault();
  const p = Object.fromEntries(new FormData(e.target).entries());
  p.NormalDefaults=JSON.stringify(Object.fromEntries([...lineKeys,'customerName','mobile','address','pinCode'].map(k=>[k,p['default_'+k]])));
  p.RequiredCustomerFields=JSON.stringify([...e.target.querySelectorAll('.customer-required:checked')].map(box=>box.value));
  p.StrictDelivery=$('strict-date').checked?'Yes':'No';
  for(const [name,selector] of [['InvoiceFieldConfig','.fld-show'],['NormalFieldConfig','.normal-show']]){
    p[name]=JSON.stringify(Object.fromEntries([...e.target.querySelectorAll(selector)].map(b=>[b.dataset.k,{
      show:b.checked,required:b.checked&&b.closest('.invoice-option').querySelector('.fld-required').checked
    }])));
  }
  await run('saveSettings',p,await readAssets()); await refreshApp(); toast('Settings saved!');
}

function paymentRows(logs) {
  return logs.map(p=>`
    <button class="item" onclick="openOrder('${esc(p.OrderId)}','payments')">
      ${icon('payments')}
      <span class="record-name"><b>${esc(p.customerName)}</b><small>${esc(p.customerId)} · ${esc(dateText(p.PaymentDate))}</small></span>
      <span class="payment-type">${esc(p.PaymentType)} ${editedBadge(p.Edited==='Yes')}
      <small>${p.lines.map(l=>esc(l.Mode)+' '+amount(l.Amount)).join(' + ')}</small></span>
      <b class="positive">${money(p.TotalAmount)}</b>
    </button>`).join('');
}
function renderPaymentLogsView(){
  setContent(`<div class="page-title"><h1>Payments</h1></div>
    <div class="order-layout">${filterPanel(true)}
      <section class="panel card logs"><header><h3>Payment History</h3><small id="payment-count"></small></header>
      <div id="filtered-payments"></div></section></div>`);
  filterPayments();
}
function plateEditor(button,remove){
  const old=state.registries.plateNumbers.find(x=>x.NumberId===button.dataset.numberId);
  const inv=state.registries.invoices.find(x=>x.OrderId===old.OrderId);
  const base=old.PlateNumber.slice(0,old.PlateNumber.lastIndexOf('/')+1);
  const list=state.data.settings.plateOptions;
  const available=list.mode==='list'?list.list.filter(n=>!list.taken.includes(n)):[];
  setModal(header(remove?'Delete plate & S/N':'Change plate & S/N',old.CustomerName)+`
    <form id="plate-edit"><div class="modal-body stack">
      <div class="inset">${esc(old.PlateNumber)}<small>${inv?'Invoice '+esc(inv.InvoiceNumber):esc(old.CustomerId)}</small></div>
      ${remove?`<p>Both numbers will be released. The invoice itself will remain.</p>
        ${input('App password','platePassword','','required autocomplete="off"','password')}`:`
        <label>New plate · last digits
          ${list.mode==='list'?`<select name="digits" required><option value="">${available.length?'Select an available number':'No available numbers'}</option>${available.map(n=>`<option value="${n}">${displaySerial(n)}</option>`).join('')}</select>`:
          '<input name="digits" required inputmode="numeric" pattern="[0-9]{1,6}" maxlength="6" placeholder="123">'}
        </label>
        <div class="inset" id="plate-preview" aria-live="polite"></div>`}
      <small>Any linked invoice PDF will be regenerated with current settings. Its number, date and tax totals stay the same. Previously downloaded files will not change.</small>
    </div>${actions(remove?'Delete plate & S/N':'Save changes','closeModal()','Cancel',remove)}</form>`);
  const form=$('plate-edit'),field=form.elements.digits;
  if(remove)form.elements.platePassword.focus();
  if(field){
    field.oninput=()=>{
      const n=Number(field.value);
      const valid=/^[0-9]{1,6}$/.test(field.value)&&n>0;
      $('plate-preview').textContent=valid?base+displaySerial(n)+' · S/N '+displaySerial(n):'Enter a number from 1 to 999999.';
    };
    field.oninput();
    watchNumber(field,'plate',base,$('plate-preview'));
  }
  form.onsubmit=async e=>{
    e.preventDefault();
    await run('changePlate',{numberId:old.NumberId,invoiceId:inv?.InvoiceId||'',customerId:old.CustomerId||'',action:remove?'delete':'change',digits:field?.value},...(remove?[form.elements.platePassword.value]:[]));
    closeModal();
    await refreshApp();
    toast(remove?'Plate and S/N removed':'Plate and S/N updated');
  };
}
function renderRegistriesView() {
  const r = state.registries;
  const exported = new Set(r.exportedPlateNumbers);
  const downloaded = x => exported.has(x.NumberId);
  const view=state.reportView||'All types',visible=reportView(r,view);
  const pending = visible.plate.filter(x => x.type!=='Unlinked' && x.Status === 'Assigned' && !downloaded(x)).length;
  const tabs = {
    plate:['Plate No.', visible.plate, 'PlateNumber'],
    serial:['S/N', visible.serial, 'SerialNumber'],
    inv:['Invoices', visible.inv, 'InvoiceNumber']
  };
  const [title] = tabs[state.regTab];
  const plate=state.regTab==='plate';
  setContent(`<div class="page-title"><div><h1>Reports</h1><p>Plate numbers, serial numbers and invoices</p></div>${quickInvoiceButton()}</div>
    <label class="report-select">View
      <select onchange="state.reportView=this.value;renderRegistriesView()">
        ${['All types','Sort by type',...visible.categories].map(v=>`<option ${view===v?'selected':''}>${v}</option>`).join('')}
      </select></label>
    <div class="tabs">${Object.entries(tabs).map(([id,[label,list]])=>`<button class="${id===state.regTab?'active':''}" onclick="state.regTab='${id}';renderRegistriesView()">${label} (${list.length})</button>`).join('')}</div>
    ${state.regTab==='serial'?'':`<div class="report-tools">
      <input type="search" aria-label="Search ${plate?'plates':'invoices'}" placeholder="${plate?'Plate no.':'Invoice no.'}, name or ID" value="${esc(state.reportSearch[state.regTab]||'')}" oninput="state.reportSearch[state.regTab]=this.value;renderReportRows()">
      ${plate?`<select aria-label="Sort plates" onchange="state.plateSort=this.value;renderReportRows()">
        ${Object.entries(plateSorts).map(([id,label])=>`<option value="${id}" ${id===state.plateSort?'selected':''}>${label}</option>`).join('')}
      </select>
      <button class="btn btn-secondary" onclick="choosePlateCustomer()">${icon('add')}Add plate no.</button>`:
      `<button class="btn btn-secondary" onclick="chooseInvoiceUpload()">${icon('upload_file')}Upload invoice</button>`}
    </div>`}
    <section class="card panel registry${state.regTab!=='serial'?' registry-menus':''}"><header><h3>${state.regTab==='serial'?'Serial No.':title}</h3>
    ${state.regTab==='plate' ? `<button class="btn btn-primary btn-sm" onclick="downloadPlateBatch(this)" ${pending?'':'disabled'}>${icon('download')}Download XLS (${pending})</button>` : ''}</header>
    <small id="report-count" role="status" hidden></small><div id="report-rows"></div></section>`);
  renderReportRows();
}
function renderReportRows(){
  const r=state.registries,tab=state.regTab;
  const exported=new Set(r.exportedPlateNumbers);
  const downloaded=x=>exported.has(x.NumberId);
  const records=reportView(r,state.reportView,state.plateSort,state.reportSearch)[tab];
  const key={inv:'InvoiceNumber',plate:'PlateNumber',serial:'SerialNumber'}[tab];
  const searching=!!state.reportSearch[tab]?.trim();
  const count=$('report-count');
  count.hidden=!searching;
  count.textContent=records.length+' match'+(records.length===1?'':'es')+(tab==='plate'?' · XLS includes all new plates in this view, regardless of search.':'');
  const byOrder=new Map(r.invoices.map(x=>[x.OrderId,x]));
  const rows=records.map(x=>{
    const invoice=state.regTab==='inv', plate=state.regTab==='plate';
    const linked=byOrder.get(x.OrderId);
    const free=x.type==='Unlinked';
    const action=free?'choosePlateCustomer':invoice||!x.CustomerId?'printInvoice':'openOrder';
    const target=free?r.plateNumbers.find(p=>p.OrderId===x.OrderId)?.NumberId:x.OrderId;
    const serialOnly=free&&!target;
    return `<div class="registry-entry"><button class="item" ${serialOnly?'disabled':`onclick="${action}('${esc(target)}')"`}>
      ${icon(invoice?'receipt_long':'tag')}
      <span><code>${esc(x[key])}</code><small class="ellipsis">${esc(x.type)}${x.CustomerId?' · '+esc(x.CustomerId):''}${x.CustomerName?' · '+esc(x.CustomerName):''}</small></span>
      ${invoice||serialOnly ? '' : free?'<small class="positive">Link customer</small>':plate && x.Status === 'Assigned' ?
        `<small class="${downloaded(x)?'':'positive'}">${downloaded(x)?'Downloaded':'New'}</small>` :
        `<small>${esc(x.Source)}</small>`}
    </button>${invoice?invoiceActions(x,true):plate&&x.Status==='Assigned'&&linked?.Source!=='Uploaded PDF'?reportMenu('plate '+x.PlateNumber,`
      ${free?`<button onclick="choosePlateCustomer('${esc(x.NumberId)}')">${icon('person')}Link customer</button>`:
        !linked?`<button onclick="unlinkCustomerPlate('${esc(x.OrderId)}')">${icon('person')}Unlink plate</button>`:''}
      <button class="link" data-number-id="${esc(x.NumberId)}" onclick="plateEditor(this,false)">${icon('edit')}Change</button>
      <button class="link negative" data-number-id="${esc(x.NumberId)}" onclick="plateEditor(this,true)">${icon('delete')}Delete</button>`):''}</div>`;
  }).join('');
  $('report-rows').innerHTML=rows||`<div class="empty">${searching?'No matches found.':'No numbers issued yet.'}</div>`;
}
async function downloadPlateBatch(button) {
  const {exportedPlateNumbers}=state.registries;
  const plateNumbers=reportView(state.registries,state.reportView).plate;
  const exported = new Set(exportedPlateNumbers);
  const ids = plateNumbers.filter(x => x.type!=='Unlinked' && x.Status === 'Assigned' && !exported.has(x.NumberId)).map(x => x.NumberId);
  if (!ids.length) return;
  try {
    button.disabled = true;
    await Promise.all([loadScript('/vendor/xlsx.js'),loadScript('/vendor/fflate.js')]);
    const values = await run('exportPlateBatch', ids);
    if (values.length) {
      saveBatch(values);
    } else {
      toast('No new plate numbers to download');
    }
    state.registries = await run('getRegistries');
    if (state.view === 'registries') renderRegistriesView();
  } catch (e) { toast(e.message, true); }
  finally { button.disabled = false; }
}

document.addEventListener('DOMContentLoaded', () => { setTheme(localStorage.getItem('customer-orders-theme') || 'light'); refreshApp(); });

async function printInvoice(orderId) {
  const r = await run('getInvoicePrintData', orderId), cols = 'ABCDEF'.split('');
  if(r.fileId)return showSavedInvoice(r);
  if(r.template) return customInvoice(r);
  let rows = '';
  for (let i = 1; i <= r.rows; i++) {
    rows += '<tr>' + cols.map(c => {
      if(i===2 && c==='A' && r.logo) return '<td rowspan="3"><img width="90" style="max-height:75px;object-fit:contain" src="/api/file?id='+encodeURIComponent(r.logo)+'"></td>';
      if(r.logo && c==='A' && [3,4].includes(i)) return '';
      const x = r.cells[c + i];
      const st = x ? 'padding:5px 8px;' + (x.b ? 'font-weight:700;' : '') + (x.big ? 'font-size:20px;' : '') + (x.h ? 'background:#e8f6ed;' : '') + (x.bd ? 'border:1px solid #333;' : '') : 'padding:5px 8px;';
      return '<td style="' + st + '">' + (x && x.t ? esc(x.t) : '&nbsp;') + '</td>';
    }).join('') + '</tr>';
  }
  setModal(header('Invoice #'+r.invoiceNumber)+`
    <div class="modal-body"><div id="inv-print"><table style="table-layout:fixed;min-width:720px">
      <colgroup>${r.widths.map(w=>`<col style="width:${w}px">`).join('')}</colgroup>${rows}</table></div></div>
    <footer class="form-actions"><button class="btn btn-secondary" onclick="toggleInvoiceZoom(this)">Zoom in</button>
    <button class="btn btn-primary" onclick="window.print()">${icon('print')}Print / Save as PDF</button></footer>`,'print-sheet');
  const preview = $('inv-print');
  const resize = new ResizeObserver(()=>{
    if (!preview.isConnected) return resize.disconnect();
    const scale = Math.min(1, preview.clientWidth / r.widths.reduce((sum,w)=>sum+w,0));
    preview.style.setProperty('--fit',scale);
    modal.querySelector('.form-actions .btn-secondary').hidden = scale >= 1;
  });
  resize.observe(preview);
}
function toggleInvoiceZoom(button) {
  const zoomed=$('inv-print').classList.toggle('zoomed');
  button.textContent=zoomed?'Fit page':'Zoom in';
}

// Only one save at a time, even on slow mobile connections.
document.addEventListener('submit', async event => {
  const form = event.target;
  if (!form.onsubmit) return;
  event.preventDefault();
  event.stopPropagation();
  if (form.dataset.busy) return;
  const button = form.querySelector('.form-actions .btn:last-child');
  form.dataset.busy = 'true';
  if (button) button.disabled=true;
  try {
    await form.onsubmit.call(form, event);
  } catch(error) {
    toast(error.message,true);
  } finally {
    delete form.dataset.busy;
    if (button) button.disabled=false;
  }
},true);
