window.TravelPages=window.TravelPages||{};
window.TravelPages.expenses=function(main,c){
"use strict";
const E=window.TravelExpenses, names=(window.TRIP_DATA?.members||[]).map(m=>m.name), api=window.EXPENSE_CONFIG?.apiUrl?.replace(/\/$/,"");
const el=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!=null)n.textContent=txt;if(cls)n.className=cls;return n;};
const app=el("section",null,"expense-app");main.append(app);
let state=null,tab="収支",busy=false,editing=false,loading=false,loadError="";
const fmt=n=>"¥"+n.toLocaleString("ja-JP");
function card(parent=app){const n=el("section",null,"ex-card");parent.append(n);return n;}
function button(parent,label,fn,primary=false){const b=el("button",label,primary?"ex-primary":"");b.type="button";b.disabled=busy;b.onclick=fn;parent.append(b);return b;}
function field(parent,label,type="text",value=""){const l=el("label",label),i=el("input");i.type=type;i.value=value;l.append(i);parent.append(l);return i;}
function select(parent,label,values,value){const l=el("label",label),s=el("select");for(const v of values){const o=el("option",v);o.value=v;s.append(o);}s.value=value||values[0];l.append(s);parent.append(l);return s;}
function line(parent,a,b,cls=""){const r=el("div",null,"ex-row ex-line");r.append(el("span",a),el("strong",b,cls));parent.append(r);return r;}
async function request(method="GET",body){const r=await fetch(api+"/trips/"+encodeURIComponent(c.id),{method,...(body?{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});if(!r.ok){const j=await r.json().catch(()=>({}));const e=Error(j.error||"通信エラー "+r.status);e.status=r.status;throw e;}return r.json().then(x=>({...x,settlementCurrency:x.settlementCurrency||"JPY",history:visibleHistory(x.history,x.payments,x.expenses)}));}
// Show history only for active records, matched by immutable ID.
function visibleHistory(history,payments,expenses){
 const activePayments=new Set((payments||[]).map(p=>p.id));
 const activeExpenses=new Set((expenses||[]).map(e=>e.id));
 return (Array.isArray(history)?history:[]).filter(h=>{
  if(h.action==="送金削除"||h.action==="立替削除")return false;
  if(h.action==="送金登録"||h.action==="送金編集")return activePayments.has(h.after?.id||h.before?.id);
  if(h.action==="立替登録"||h.action==="立替編集")return activeExpenses.has(h.after?.id||h.before?.id);
  return true;
 });
}
function error(e){const n=el("p",e.message||String(e),"ex-error");app.prepend(n);}
async function load(){if(busy||loading||editing||tab==="設定")return;loading=true;try{const next=await request();if(busy||editing||tab==="設定")return;const changed=!state||next.version!==state.version;state=next;loadError="";if(changed)render();}catch(e){if(!state){loadError=e.message;render();}}finally{loading=false;}}
async function save(next){
 if(busy)return;busy=true;const base=state;app.querySelectorAll("button").forEach(b=>b.disabled=true);
 try{let draft=next,version=base.version;for(let attempt=0;attempt<4;attempt++){try{state=await request("PUT",{...draft,version});if(tab==="設定")tab="収支";render();return;}catch(e){if(e.status!==409)throw e;const latest=await request();draft=E.mergeState(base,next,latest);version=latest.version;}}throw Error("同時更新が続いています。少し時間をおいて再度登録してください。");}
 catch(e){error(e);}finally{busy=false;app.querySelectorAll("button").forEach(b=>b.disabled=false);}
}
function render(){
 editing=false;app.replaceChildren();
 if(!api){const p=card();p.append(el("h2","共有機能の準備中"),el("p","Cloudflare接続後、全員で立替を登録できます。現時点では入力・保存はできません。"));return;}
 if(!state){const p=card();p.append(el("h2",loadError?"接続できません":"共有データを読み込み中"));if(loadError)p.append(el("p",loadError+"。自動で再接続します。","ex-error"));return;}
 const top=el("div",null,"ex-toolbar");app.append(top);
 const tabs=el("div",null,"ex-tabs");top.append(tabs);for(const t of ["収支","立替履歴","最終精算"]){const b=button(tabs,t,()=>{tab=t;render();});b.setAttribute("aria-selected",String(tab===t));}const settings=button(top,"⚙",()=>{tab="設定";render();});settings.className="ex-settings";settings.setAttribute("aria-label","為替設定");settings.title="為替設定";
 const p=tab==="立替履歴"&&state.expenses.length?null:card(), bal=E.balances(names,state.expenses,state.payments);
 if(tab==="設定"){p.append(el("h2","為替レート（日本円基準）"),el("p","過去の立替には登録時のレートが適用されます。"));const u=field(p,"1 USD = JPY","number",state.rates.USD??""),i=field(p,"1 INR = JPY","number",state.rates.INR??"");u.step=i.step="any";const sc=select(p,"最終精算通貨",["JPY","USD","INR"],state.settlementCurrency);button(p,"保存",()=>{try{const rates={USD:Number(u.value),INR:Number(i.value)};if(Object.values(rates).some(x=>!Number.isFinite(x)||x<=0))throw Error("正のレートを入力してください");save({...state,rates,settlementCurrency:sc.value});}catch(e){error(e);}},true);return;}
 if(tab==="収支"){const total=state.expenses.reduce((s,e)=>s+e.yen,0);p.append(el("p","旅行総支出"),el("div",fmt(total),"ex-total"));for(const cur of ["JPY","USD","INR"]){const subtotal=state.expenses.filter(e=>e.currency===cur).reduce((s,e)=>s+Number(e.amount),0);if(subtotal>0)line(p,cur,subtotal.toLocaleString("ja-JP",{maximumFractionDigits:2}));}const q=card();q.append(el("h2","メンバー別収支"));for(const name of names){const b=bal[name];const row=el("div",null,"ex-member");const left=el("div"),right=el("div",null,"ex-member-net");left.append(el("strong",name),el("p","支払済 "+fmt(b.paid)+" ／ 負担 "+fmt(b.owed),"ex-muted"));if(b.received>0)left.append(el("p","受取済 "+fmt(b.received),"ex-muted"));right.append(el("p",b.net>0?"受取予定":b.net<0?"支払予定":"精算不要","ex-muted"),el("strong",fmt(Math.abs(b.net)),b.net>0?"ex-positive":b.net<0?"ex-negative":""));row.append(left,right);q.append(row);}}
 if(tab==="立替履歴"){if(!state.expenses.length)p.append(el("p","まだ立替はありません"));for(const e of [...state.expenses].reverse()){const q=card();line(q,e.item,fmt(e.yen));q.append(el("p",e.payer+" ／ "+e.date+(e.currency!=="JPY"?" ／ "+e.amount+" "+e.currency:"")+(e.perPerson!=null?" ／ 1人 "+e.perPerson.toLocaleString("ja-JP")+" "+e.currency+" × "+Object.keys(e.shares).length+"人":"")),el("p",new Set(Object.values(e.shares)).size===1?Object.keys(e.shares).join("、"):Object.entries(e.shares).map(([n,v])=>n+" "+fmt(v)).join("、"),"ex-muted"));const actions=el("div",null,"ex-row ex-record-actions");q.append(actions);button(actions,"編集",()=>edit(e));button(actions,"削除",()=>{if(confirm("この立替を削除しますか？関連する変更履歴も消え、収支が再計算されます。登録済みの送金は残ります。"))save({...state,expenses:state.expenses.filter(x=>x.id!==e.id)});});}}
 if(tab==="最終精算"){const sc=state.settlementCurrency||"JPY",sr=sc==="JPY"?1:state.rates[sc];const quote=y=>sc==="JPY"?fmt(y):(Math.round(y/sr*100)/100).toLocaleString("ja-JP",{minimumFractionDigits:2,maximumFractionDigits:2})+" "+sc;p.append(el("h2","最小送金ルート（"+sc+"）"));if(sc!=="JPY")p.append(el("p","円建て残高を設定レートで換算。送金ごとに小数第2位に丸め、精算記録は対応する円残高を消し込みます。","ex-muted"));try{if(!Number.isFinite(sr)||sr<=0)throw Error("為替設定で精算通貨のレートを登録してください");const routes=E.settle(Object.fromEntries(names.map(n=>[n,bal[n].net])));p.append(el("p",routes.length?routes.length+"回の送金で精算できます":"すべて精算済み"));for(const r of routes){line(p,r.from+" → "+r.to,quote(r.yen));if(sc!=="JPY")p.append(el("p",fmt(r.yen)+" 相当","ex-muted"));button(p,"送金済みにする",()=>{if(sc!=="JPY"&&Math.round(r.yen/sr*100)===0){error(Error("この残高は選択した通貨の最小単位未満です。JPYに切り替えて精算してください。"));return;}if(confirm(r.from+" → "+r.to+" "+quote(r.yen)+" の送金を記録しますか？"))save({...state,payments:[...state.payments,{...r,currency:sc,amount:sc==="JPY"?r.yen:Math.round(r.yen/sr*100)/100,rate:sr,id:crypto.randomUUID(),date:new Date().toISOString()}]});});}}catch(e){p.append(el("p",e.message,"ex-error"));}if(state.payments.length){const q=card();q.append(el("h2","送金履歴"));for(const r of state.payments){line(q,r.from+" → "+r.to,r.currency&&r.currency!=="JPY"?r.amount+" "+r.currency+"（"+fmt(r.yen)+"）":fmt(r.yen));button(q,"記録を取り消す",()=>{if(confirm("送金記録を取り消しますか？変更履歴からも消え、未精算額に戻ります。実際の送金は取り消されません。"))save({...state,payments:state.payments.filter(x=>x.id!==r.id)});});}}}
 if(tab==="立替履歴"&&state.history.length){
 const h=card();h.classList.add("ex-history");const outer=el("details"),heading=el("summary",null,"ex-history-heading");heading.append(el("strong","変更履歴"),el("span",state.history.length+"件","ex-muted"));outer.append(heading);h.append(outer);
 const dateFormat=new Intl.DateTimeFormat("ja-JP",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23",timeZone:"Asia/Tokyo"});
 function snapshot(parent,label,v){const section=el("div",null,"ex-history-snapshot");section.append(el("span",label,"ex-muted"));if(v.item){section.append(el("strong",v.item),el("p",v.payer+" ・ "+v.amount+" "+v.currency+"（"+fmt(v.yen)+"）"),el("p",Object.entries(v.shares||{}).map(([name,share])=>name+" "+fmt(share)).join("、"),"ex-muted"));}else if(v.from){section.append(el("p",v.from+" → "+v.to),el("strong",v.currency&&v.currency!=="JPY"?v.amount+" "+v.currency+"（"+fmt(v.yen)+"）":fmt(v.yen)));}else{section.append(el("p","USD "+(v.rates?.USD??"未設定")+" / INR "+(v.rates?.INR??"未設定")),el("p","精算通貨 "+(v.settlementCurrency||"JPY")));}parent.append(section);}
 const records=[...state.history].reverse();const list=el("div",null,"ex-history-list");outer.append(list);let shown=0;
 function more(){for(const x of records.slice(shown,shown+10)){const d=el("details",null,"ex-history-entry"),s=el("summary",null,"ex-history-summary"),left=el("span",null,"ex-history-main"),tag=el("span",x.action,"ex-history-tag");left.append(tag,el("strong",x.label));const dt=new Date(x.date);s.append(left,el("time",Number.isNaN(dt.getTime())?"":dateFormat.format(dt),"ex-muted"));d.append(s);const body=el("div",null,"ex-history-body");if(x.before)snapshot(body,"変更前",x.before);if(x.after)snapshot(body,x.before?"変更後":"登録内容",x.after);d.append(body);list.append(d);}shown=Math.min(shown+10,records.length);moreButton.hidden=shown>=records.length;}
 const moreButton=button(outer,"さらに表示",more);moreButton.classList.add("ex-history-more");more();outer.append(el("p","日時は日本時間。操作した本人の特定は行いません。","ex-muted"));
 }
 if(tab==="収支"||tab==="立替履歴"){const actions=el("div",null,"ex-actions");app.append(actions);button(actions,"＋ 立替を追加",()=>edit(),true);}
}
function edit(old){
 editing=true;app.replaceChildren();const p=card();p.append(el("h2",old?"立替編集":"立替を追加"));
 const payer=select(p,"立替した人",names,old?.payer),item=field(p,"支払内容","text",old?.item||""),date=field(p,"支払日","date",old?.date||new Date().toLocaleDateString("sv-SE")),cur=select(p,"通貨",["JPY","USD","INR"],old?.currency);
 const count=old?Object.keys(old.shares).length:0;
 const legacy=old&&old.perPerson==null;
 const amount=field(p,"1人あたりの立替額","number",old?.perPerson??(old&&old.mode==="均等割り"&&count?Number((old.amount/count).toFixed(2)):""));amount.min="0";amount.step="1";
 if(legacy)p.append(el("p","旧形式の登録です。保存すると選択した全員に同じ単価が適用されます。金額を確認してください。","ex-muted"));
 const grid=el("div",null,"ex-grid");p.append(el("p","誰の分を立替した？"),grid);
 const checks=[];for(const n of names){const l=el("label",n),ch=el("input");ch.type="checkbox";ch.checked=!!old&&Object.hasOwn(old.shares,n);l.prepend(ch);grid.append(l);checks.push(ch);ch.onchange=preview;}
 const controls=el("div",null,"ex-row");p.insertBefore(controls,grid);button(controls,"全員選択",()=>{checks.forEach(ch=>ch.checked=true);preview();});button(controls,"全解除",()=>{checks.forEach(ch=>ch.checked=false);preview();});
 const result=el("div",null,"ex-card");p.append(result);
 function calculate(){const ids=names.filter((n,i)=>checks[i].checked);if(!ids.length)throw Error("立替対象を選択してください");const perPerson=Number(amount.value),currency=cur.value,scale=currency==="JPY"?1:100;const minor=Math.round(perPerson*scale);if(!Number.isFinite(perPerson)||perPerson<=0||!Number.isSafeInteger(minor)||Math.abs(perPerson*scale-minor)>1e-6)throw Error("有効な1人あたりの金額を入力してください");const total=minor*ids.length/scale;const rate=currency==="JPY"?1:old&&currency===old.currency?old.rate:state.rates[currency];if(!Number.isFinite(rate)||rate<=0)throw Error("為替設定で"+currency+"のレートを登録してください");const yen=E.yen(total,currency,{[currency]:rate});return {ids,perPerson,total,rate,yen,shares:E.allocate(yen,ids)};}
 function preview(){amount.step=cur.value==="JPY"?"1":"0.01";result.replaceChildren();const n=checks.filter(ch=>ch.checked).length;result.append(el("p","対象 "+n+" 人"));try{const x=calculate();result.append(el("p",x.perPerson.toLocaleString()+" "+cur.value+" × "+n+" 人"),el("strong",x.total.toLocaleString()+" "+cur.value,"ex-total"));if(cur.value!=="JPY")result.append(el("p","日本円換算 "+fmt(x.yen)));if(checks[names.indexOf(payer.value)]?.checked)result.append(el("p","支払者本人の負担も含みます。本人への返済は発生しません。","ex-muted"));}catch(e){result.append(el("p",e.message,"ex-muted"));}}
 cur.onchange=amount.oninput=preview;preview();
 button(p,old?"保存":"登録",()=>{try{if(!item.value.trim()||!date.value)throw Error("支払内容と日付を入力してください");const x=calculate();const e={id:old?.id||crypto.randomUUID(),payer:payer.value,item:item.value.trim(),date:date.value,currency:cur.value,amount:x.total,perPerson:x.perPerson,rate:x.rate,yen:x.yen,shares:x.shares,mode:"均等割り"};tab="立替履歴";save({...state,expenses:[...state.expenses.filter(v=>v.id!==e.id),e]});}catch(e){error(e);}},true);button(p,"戻る",render);
}

 render();if(api){load();setInterval(()=>{if(!document.hidden)load();},15000);window.addEventListener("focus",load);document.addEventListener("visibilitychange",()=>{if(!document.hidden)load();});}
};