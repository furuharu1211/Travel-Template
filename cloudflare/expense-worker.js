// Cloudflare Worker: bind D1 as DB and set TRIP_ACCESS JSON (members and origins). Public read/write; no authentication. CORS is not an access-control boundary.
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
export default {async fetch(req,env){
 const origin=req.headers.get("Origin")||"";
 const url=new URL(req.url), match=url.pathname.match(/^\/trips\/([a-zA-Z0-9_-]{1,80})$/);
 let cfg;try{cfg=match&&JSON.parse(env.TRIP_ACCESS||"{}")[match[1]];}catch{}
 const allowed=cfg&&Array.isArray(cfg.origins)&&cfg.origins.includes(origin);
 const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","Vary":"Origin",...(allowed?{"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Methods":"GET, PUT, OPTIONS","Access-Control-Allow-Headers":"Content-Type"}:{})};
 const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers});
 if(!allowed)return reply({error:"Access denied"},403);
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 const id=match[1], names=cfg.members;
 if(!Array.isArray(names)||!names.length||new Set(names).size!==names.length)return reply({error:"Member configuration invalid"},500);
 try{
 await env.DB.prepare("INSERT OR IGNORE INTO expense_trips (trip_id) VALUES (?)").bind(id).run();
 const row=await env.DB.prepare("SELECT version,payload FROM expense_trips WHERE trip_id=?").bind(id).first();
 if(req.method==="GET"){const saved=JSON.parse(row.payload);return reply({...saved,history:visibleHistory(saved.history,saved.payments,saved.expenses),version:row.version});}
 if(req.method!=="PUT")return reply({error:"Method not allowed"},405);
 if(!req.body)return reply({error:"Body required"},400);
 const reader=req.body.getReader();let size=0;const chunks=[];for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>500000){await reader.cancel();return reply({error:"データ容量上限"},413);}chunks.push(value);}
 const bytes=new Uint8Array(size);let off=0;for(const x of chunks){bytes.set(x,off);off+=x.length;}
 let data;try{data=JSON.parse(new TextDecoder().decode(bytes));}catch{return reply({error:"Invalid JSON"},400);}
 const prior=JSON.parse(row.payload);
 const valid=()=>{const {rates,expenses,payments,version}=data||{};const positive=n=>Number.isFinite(n)&&n>0;const integer=n=>Number.isSafeInteger(n)&&n>0&&n<=1000000000;const member=n=>names.includes(n);const str=(s,max)=>typeof s==="string"&&s.length>0&&s.length<=max;const unique=a=>new Set(a.map(x=>x.id)).size===a.length;
 if(!["JPY","USD","INR"].includes(data.settlementCurrency||"JPY")||((data.settlementCurrency||"JPY")!=="JPY"&&!positive(rates?.[data.settlementCurrency]))||!Number.isSafeInteger(version)||!rates||typeof rates!=="object"||Array.isArray(rates)||Object.keys(rates).some(k=>!["USD","INR"].includes(k)||!positive(rates[k]))||!Array.isArray(expenses)||!Array.isArray(payments)||expenses.length>1000||payments.length>1000)return false;
 for(const e of expenses){if(!e||!str(e.id,80)||!member(e.payer)||!str(e.item,200)||!str(e.date,10)||!/^\d{4}-\d{2}-\d{2}$/.test(e.date)||!["JPY","USD","INR"].includes(e.currency)||!positive(e.amount)||!positive(e.rate)||e.currency==="JPY"&&e.rate!==1||!integer(e.yen)||Math.round(e.amount*e.rate)!==e.yen||!e.shares||typeof e.shares!=="object"||Array.isArray(e.shares)||!Object.keys(e.shares).length||!["均等割り","個別指定"].includes(e.mode))return false;const shares=Object.entries(e.shares);if(shares.some(([n,v])=>!member(n)||!Number.isSafeInteger(v)||v<0)||shares.reduce((s,[,v])=>s+v,0)!==e.yen)return false; if(e.perPerson==null&&!prior.expenses.some(x=>x.id===e.id&&JSON.stringify(x)===JSON.stringify(e)))return false; if(e.perPerson!=null){const scale=e.currency==="JPY"?1:100,minor=Math.round(e.perPerson*scale);if(!positive(e.perPerson)||!Number.isSafeInteger(minor)||Math.abs(e.perPerson*scale-minor)>1e-6||Math.abs(e.amount-minor*shares.length/scale)>1e-8||e.mode!=="均等割り")return false;const q=Math.floor(e.yen/shares.length),r=e.yen%shares.length;if(shares.some(([,v])=>v!==q&&v!==q+1)||shares.filter(([,v])=>v===q+1).length!==r)return false;} }
 for(const p of payments){if(!p||!str(p.id,80)||!member(p.from)||!member(p.to)||p.from===p.to||!integer(p.yen)||!str(p.date,40))return false;if(p.currency!=null&&(!["JPY","USD","INR"].includes(p.currency)||!positive(p.rate)||!Number.isFinite(p.amount)||p.amount<0||(p.currency==="JPY"?(p.rate!==1||p.amount!==p.yen):p.amount!==Math.round(p.yen/p.rate*100)/100)))return false;}
 return unique(expenses)&&unique(payments);};
 if(!valid())return reply({error:"入力データが不正です"},400);
 if(data.version!==row.version)return reply({error:"他の参加者が更新しました。最新データを取得して再試行してください。"},409);
 const history=Array.isArray(prior.history)?prior.history.slice():[];
 const date=new Date().toISOString(),same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 for(const key of ["expenses","payments"]){const before=new Map((prior[key]||[]).map(x=>[x.id,x])),after=new Map(data[key].map(x=>[x.id,x]));for(const id of new Set([...before.keys(),...after.keys()])){const a=before.get(id),b=after.get(id);if(same(a,b))continue;if(!b)continue;const x=b||a;history.push({date,action:(key==="expenses"?"立替":"送金")+(a&&b?"編集":b?"登録":"削除"),label:key==="expenses"?x.item:x.from+" → "+x.to,before:a||null,after:b||null});}}
 if(!same(prior.rates,data.rates)||(prior.settlementCurrency||"JPY")!==(data.settlementCurrency||"JPY"))history.push({date,action:"設定変更",label:"為替・精算通貨",before:{rates:prior.rates,settlementCurrency:prior.settlementCurrency||"JPY"},after:{rates:data.rates,settlementCurrency:data.settlementCurrency||"JPY"}});
 const payload=JSON.stringify({rates:data.rates,expenses:data.expenses,payments:data.payments,settlementCurrency:data.settlementCurrency||"JPY",history:visibleHistory(history,data.payments,data.expenses).slice(-100)});
 const result=await env.DB.prepare("UPDATE expense_trips SET payload=?,version=version+1 WHERE trip_id=? AND version=?").bind(payload,id,data.version).run();
 if(result.meta.changes!==1)return reply({error:"他の参加者が更新しました。更新して再入力してください。"},409);
 return reply({...JSON.parse(payload),version:data.version+1});
 }catch(e){console.error("Expense API operation failed");return reply({error:"サーバーエラー"},500);}
}};
