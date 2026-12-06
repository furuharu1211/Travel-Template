/* All amounts are integer minor units; JPY is the accounting currency. */
(function(root){
"use strict";
function allocate(total, ids){
 if(!Number.isSafeInteger(total)||total<0||!ids.length||new Set(ids).size!==ids.length)throw Error("Invalid allocation");
 const q=Math.floor(total/ids.length),r=total%ids.length;
 return Object.fromEntries(ids.map((id,i)=>[id,q+(i<r?1:0)]));
}
function yen(amount,currency,rates){
 const n=Number(amount),r=currency==="JPY"?1:Number(rates[currency]);
 if(!["JPY","USD","INR"].includes(currency)||!Number.isFinite(n)||n<=0||!Number.isFinite(r)||r<=0)throw Error("金額・レートを確認してください");
 const v=Math.round(n*r);if(!Number.isSafeInteger(v)||v<=0)throw Error("換算額が不正です");return v;
}
function balances(ids,expenses,payments=[]){
 const out=Object.fromEntries(ids.map(id=>[id,{paid:0,advanced:0,sent:0,received:0,owed:0,net:0}]));
 for(const e of expenses){if(!out[e.payer])throw Error("Unknown payer");out[e.payer].advanced+=e.yen;for(const [id,v] of Object.entries(e.shares)){if(!out[id])throw Error("Unknown member");out[id].owed+=v;}}
 for(const p of payments){out[p.from].sent+=p.yen;out[p.to].received+=p.yen;}
 for(const x of Object.values(out)){x.paid=x.advanced+x.sent;x.net=x.paid-x.received-x.owed;}
 return out;
}
// Exact minimum number of transfers via maximum zero-sum partition.
// O(3^n) time, O(2^n) memory; limited to 16 nonzero balances.
function settle(net){
 const a=Object.entries(net).filter(([,v])=>v!==0);
 if(a.some(([,v])=>!Number.isSafeInteger(v))||a.reduce((s,[,v])=>s+v,0)!==0)throw Error("収支が一致しません");
 const n=a.length;if(n>16)throw Error("最適化は収支が残る16名まで対応");
 const N=1<<n, sums=new Float64Array(N),dp=new Int8Array(N),pick=new Int32Array(N);dp.fill(-100);dp[0]=0;
 for(let m=1;m<N;m++){const bit=m&-m; sums[m]=sums[m^bit]+a[31-Math.clz32(bit)][1];}
 for(let m=1;m<N;m++){if(sums[m]!==0)continue;const first=m&-m;for(let s=m;s;s=(s-1)&m){if(!(s&first)||sums[s]!==0)continue;const v=1+dp[m^s];if(v>dp[m]){dp[m]=v;pick[m]=s;}}}
 const result=[];for(let m=N-1;m;){const s=pick[m];if(!s)throw Error("精算計算に失敗しました");const debt=[],credit=[];for(let i=0;i<n;i++)if(s&(1<<i)){const [id,v]=a[i];(v<0?debt:credit).push({id,v:Math.abs(v)});}
 let i=0,j=0;while(i<debt.length&&j<credit.length){const v=Math.min(debt[i].v,credit[j].v);result.push({from:debt[i].id,to:credit[j].id,yen:v});debt[i].v-=v;credit[j].v-=v;if(!debt[i].v)i++;if(!credit[j].v)j++;}m^=s;}
 return result;
}

function settlementBalances(net,currency,rate){
 if(currency==="JPY")return {...net};
 if(!["USD","INR"].includes(currency)||!Number.isFinite(rate)||rate<=0)throw Error("為替レートを設定してください");
 const result=Object.fromEntries(Object.keys(net).map(n=>[n,0]));
 const total=Object.values(net).filter(v=>v>0).reduce((a,b)=>a+b,0), target=Math.round(total/rate*100);
 if(!Number.isSafeInteger(target))throw Error("換算額が大きすぎます");
 for(const sign of [1,-1]){
 const rows=Object.entries(net).filter(([,v])=>v*sign>0).map(([n,v],i)=>{const raw=Math.abs(v)/rate*100;return {n,i,v:Math.floor(raw),frac:raw-Math.floor(raw)};});
 let left=target-rows.reduce((s,r)=>s+r.v,0);
 if(left<0||left>rows.length)throw Error("換算端数が不正です");
 rows.sort((a,b)=>b.frac-a.frac||a.i-b.i);
 for(const r of rows)result[r.n]=sign*(r.v+(left-->0?1:0));
 }
 return result;
}
function mergeState(base,draft,latest){
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const out={...latest};
 for(const key of ["expenses","payments"]){
 const before=new Map(base[key].map(x=>[x.id,x])),after=new Map(draft[key].map(x=>[x.id,x])),current=new Map(latest[key].map(x=>[x.id,x]));
 for(const id of new Set([...before.keys(),...after.keys()])){
 const a=before.get(id),b=after.get(id),c=current.get(id);
 if(same(a,b))continue;
 if(!same(a,c)&&!same(b,c))throw Error("同じ記録が他の参加者に変更されました。入力内容を確認してから画面を開き直してください。");
 if(b===undefined)current.delete(id);else current.set(id,b);
 }
 out[key]=[...current.values()];
 }
 for(const key of ["rates","settlementCurrency"]){
 if(same(base[key],draft[key]))continue;
 if(!same(base[key],latest[key])&&!same(draft[key],latest[key]))throw Error("設定が他の参加者に変更されました。画面を開き直してください。");
 out[key]=draft[key];
 }
 // A settlement confirmation is valid only for the balance snapshot it was computed from.
 if(!same(base.payments,draft.payments)&&(!same(base.expenses,latest.expenses)||!same(base.payments,latest.payments)||!same(base.rates,latest.rates)||!same(base.settlementCurrency,latest.settlementCurrency)))throw Error("精算内容が変わりました。最新の精算ルートを確認してください。");
 return out;
}
root.TravelExpenses={allocate,yen,balances,settle,settlementBalances,mergeState};
})(typeof window!=="undefined"?window:globalThis);
