/* ---------- Dados (trocar pela consulta ao banco depois) ---------- */
const UF_REGIAO={AC:'Norte',AM:'Norte',AP:'Norte',PA:'Norte',RO:'Norte',RR:'Norte',TO:'Norte',AL:'Nordeste',BA:'Nordeste',CE:'Nordeste',MA:'Nordeste',PB:'Nordeste',PE:'Nordeste',PI:'Nordeste',RN:'Nordeste',SE:'Nordeste',DF:'Centro-Oeste',GO:'Centro-Oeste',MT:'Centro-Oeste',MS:'Centro-Oeste',ES:'Sudeste',MG:'Sudeste',RJ:'Sudeste',SP:'Sudeste',PR:'Sul',RS:'Sul',SC:'Sul'};
const UF_NOME={AC:'Acre',AL:'Alagoas',AP:'Amapá',AM:'Amazonas',BA:'Bahia',CE:'Ceará',DF:'Distrito Federal',ES:'Espírito Santo',GO:'Goiás',MA:'Maranhão',MT:'Mato Grosso',MS:'Mato Grosso do Sul',MG:'Minas Gerais',PA:'Pará',PB:'Paraíba',PR:'Paraná',PE:'Pernambuco',PI:'Piauí',RJ:'Rio de Janeiro',RN:'Rio Grande do Norte',RS:'Rio Grande do Sul',RO:'Rondônia',RR:'Roraima',SC:'Santa Catarina',SP:'São Paulo',SE:'Sergipe',TO:'Tocantins'};
const TIPOS={col:'Colocation',hip:'Hiperescala',ent:'Corporativo',pub:'Órgão público'};
/* DADOS DE EXEMPLO: trocar pela consulta ao banco quando ele existir.
   Colunas: empresa  uf  tipo  MW  consumo(GWh/ano, parcelas CCEE)  PUE  WUE(L/kWh)
   "-" = sem dado. Como no levantamento real, só 4 operadoras (A, B, D, G) divulgam PUE/WUE. */
const RAW=`A SP col 32 180 1.42 0.38
A SP col 24 140 1.48 0.41
A RJ col 18 105 1.51 0.35
A CE col 12 70 1.55 0.30
A MT ent 2 12 1.89 0.55
B SP hip 60 380 1.28 0.22
B SP hip 48 300 1.31 0.25
B RS hip 30 190 1.33 0.18
B SP col 26 150 1.39 0.29
C SP col 14 85 - -
C PR col 9 55 - -
C SC col 6 36 - -
C SP col 11 66 - -
D RJ col 22 130 1.45 0.33
D CE col 16 95 1.49 0.27
D PE col 8 48 1.57 0.31
D ES col 6 36 1.54 0.32
E SP ent 4 - - -
E MG ent 3 18 - -
E DF pub 5 30 - -
F DF pub 7 42 - -
F GO pub 3 - - -
F BA pub 4 24 - -
G SP hip 40 250 1.25 0.28
G MG hip 20 125 1.36 0.31
G CE hip 35 220 1.30 0.24
H RS col 5 30 - -
H SP col 10 60 - -
H AM ent 2 12 - -
H PA ent 2 - - -`;
/* Intensidade média de carbono por região (g CO2/kWh), Electricity Maps, conforme o TCC.
   Sudeste ainda sem valor definido: fica de fora da estimativa de CO2 até ser preenchido. */
const INTENSIDADE={Norte:154,Nordeste:40,'Centro-Oeste':97,Sudeste:null,Sul:90};
const REGIOES=['Norte','Nordeste','Centro-Oeste','Sudeste','Sul'];
/* Cor fixa por região (paleta categórica validada, sempre na mesma ordem) */
const COR_REGIAO={Norte:'#257de0',Nordeste:'#f47230','Centro-Oeste':'#00b894',Sudeste:'#f2a600',Sul:'#ee7fac'};
const num=v=>v==='-'?null:+v;
const seq={};
const DCS=RAW.trim().split('\n').map((l,i)=>{
  const [e,uf,t,mw,gwh,pue,wue]=l.trim().split(/\s+/);
  const k=e+uf; seq[k]=(seq[k]||0)+1;
  const regiao=UF_REGIAO[uf], consumo=num(gwh), f=INTENSIDADE[regiao];
  /* GWh -> kWh (x1.000.000), x g/kWh = g, / 1.000.000 = t; ou seja, t = GWh x g/kWh */
  const co2=consumo!=null&&f!=null?consumo*f:null;
  return {id:i+1,nome:`${e}-${uf}${seq[k]}`,empresa:'Empresa '+e,uf,regiao,tipo:TIPOS[t],mw:+mw,consumo,co2,pue:num(pue),wue:num(wue)};
});

/* ---------- Utilidades ---------- */
const $=s=>document.querySelector(s);
const fmt=(v,d=2)=>v.toLocaleString('pt-BR',{minimumFractionDigits:d,maximumFractionDigits:d});
const fmtInt=v=>v.toLocaleString('pt-BR');
const has=(rows,key)=>rows.filter(r=>r[key]!=null);
const wavg=(rows,key)=>{const rs=has(rows,key),mw=rs.reduce((s,r)=>s+r.mw,0);return mw?rs.reduce((s,r)=>s+r[key]*r.mw,0)/mw:0};
const dash=(v,f)=>v==null?'<span class="na">—</span>':f(v);
const svgEl=(w,h,inner)=>`<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img">${inner}</svg>`;
const NAVY='#1E4466';

/* Tooltip compartilhado: qualquer elemento com data-tip dentro de .chart */
function attachTip(container){
  let tip=container.querySelector('.tip');
  if(!tip){tip=document.createElement('div');tip.className='tip';tip.hidden=true;container.appendChild(tip);}
  const show=e=>{
    const t=e.target.closest('[data-tip]'); if(!t){tip.hidden=true;return;}
    tip.innerHTML=t.dataset.tip; tip.hidden=false;
    const cb=container.getBoundingClientRect(), tb=t.getBoundingClientRect();
    let x=tb.left+tb.width/2-cb.left; const y=tb.top-cb.top;
    x=Math.max(70,Math.min(cb.width-70,x));
    tip.style.left=x+'px'; tip.style.top=y+'px';
  };
  container.onpointermove=show; container.onpointerdown=show;
  container.onpointerleave=()=>{tip.hidden=true};
}

/* ---------- Página Dados ---------- */
const state={regiao:'',tipo:'',metric:'pue',sortKey:'pue',sortDir:1};
function filtered(){return DCS.filter(d=>(!state.regiao||d.regiao===state.regiao)&&(!state.tipo||d.tipo===state.tipo));}

function renderKpis(rows){
  const c=has(rows,'consumo'), p=has(rows,'pue'), w=has(rows,'wue');
  const media=c.length?c.reduce((s,r)=>s+r.consumo,0)/c.length:null;
  const k=[
    [fmtInt(rows.length),'unidades mapeadas'],
    [media==null?'—':fmt(media,0)+' GWh','consumo médio por unidade, por ano*'],
    [p.length?fmt(wavg(rows,'pue')):'—',`PUE médio, ponderado pela capacidade (${p.length} de ${rows.length} unidades com dado)`],
    [w.length?fmt(wavg(rows,'wue')):'—',`WUE médio em L/kWh, ponderado pela capacidade (${w.length} de ${rows.length} unidades com dado)`]
  ];
  $('#kpis').innerHTML=k.map(([v,l])=>`<div class="kpi"><div class="v">${v}</div><div class="l">${l}</div></div>`).join('');
  $('#kpi-note').textContent=`* Considera só as parcelas de energia que cada unidade tem registradas na CCEE (mercado livre), não o consumo total do data center. ${c.length} de ${rows.length} unidades têm esse dado.`;
  $('#count').textContent=`Mostrando ${rows.length} de ${DCS.length} unidades`;
}

function renderRanking(rows){
  const el=$('#ranking'); const m=state.metric;
  const by={};
  has(rows,m).forEach(r=>{(by[r.empresa]=by[r.empresa]||[]).push(r)});
  const data=Object.entries(by).map(([empresa,rs])=>({empresa,n:rs.length,mw:rs.reduce((s,r)=>s+r.mw,0),val:wavg(rs,m)})).sort((a,b)=>a.val-b.val);
  if(!data.length){el.innerHTML='<p class="empty">Nenhuma operadora divulga esse indicador para as unidades com esses filtros. Troque a região ou o tipo.</p>';return;}
  const w=Math.max(280,el.clientWidth), labelW=86, valW=44, rowH=32, top=4, bottom=26;
  const plotW=w-labelW-valW, h=top+data.length*rowH+bottom;
  const max=m==='pue'?2.2:1.0, ticks=m==='pue'?[0,0.5,1,1.5,2]:[0,0.25,0.5,0.75,1];
  const x=v=>labelW+v/max*plotW;
  let g='';
  ticks.forEach(t=>{g+=`<line x1="${x(t)}" x2="${x(t)}" y1="${top}" y2="${h-bottom}" stroke="#E4E7E2"/><text x="${x(t)}" y="${h-8}" text-anchor="middle">${fmt(t,t%1?(m==='wue'?2:1):0)}</text>`});
  data.forEach((d,i)=>{
    const y=top+i*rowH, bw=Math.max(2,x(d.val)-labelW);
    const tip=`<b>${d.empresa}</b><br>${m.toUpperCase()} médio: ${fmt(d.val)}<br>${d.n} data center${d.n>1?'s':''}, ${fmtInt(d.mw)} MW`;
    g+=`<g data-tip='${tip}'>
      <rect x="0" y="${y}" width="${w}" height="${rowH}" fill="transparent"/>
      <text class="lbl" x="${labelW-10}" y="${y+rowH/2+4}" text-anchor="end">${d.empresa}</text>
      <rect x="${labelW}" y="${y+8}" width="${bw}" height="${rowH-16}" rx="3" fill="${NAVY}"/>
      <text class="lbl" x="${labelW+bw+6}" y="${y+rowH/2+4}">${fmt(d.val)}</text>
    </g>`;
  });
  el.innerHTML=svgEl(w,h,g); attachTip(el);
  $('#rank-sub').textContent=(m==='pue'?'PUE médio ponderado pela capacidade.':'WUE médio em L/kWh, ponderado pela capacidade.')+' Menor é melhor. Só aparecem operadoras que divulgam o indicador.';
}

/* Emissão estimada de CO2 por operadora, empilhada por região */
const roundRight=(x,y,w,h,r)=>{r=Math.min(r,w,h/2);return `M${x},${y}H${x+w-r}Q${x+w},${y} ${x+w},${y+r}V${y+h-r}Q${x+w},${y+h} ${x+w-r},${y+h}H${x}Z`};
function renderCo2(rows){
  const el=$('#co2');
  $('#co2-legend').innerHTML=REGIOES.map(r=>`<span class="key"><span class="sw" style="background:${COR_REGIAO[r]}"></span>${r}${INTENSIDADE[r]==null?' (sem fator ainda)':''}</span>`).join('');
  const by={};
  has(rows,'co2').forEach(r=>{const e=(by[r.empresa]=by[r.empresa]||{empresa:r.empresa,total:0,reg:{}});e.total+=r.co2;e.reg[r.regiao]=(e.reg[r.regiao]||0)+r.co2;});
  const data=Object.values(by).sort((a,b)=>b.total-a.total);
  if(!data.length){el.innerHTML='<p class="empty">Nenhuma unidade com consumo e fator de emissão para esses filtros. Troque a região ou o tipo.</p>';return;}
  const w=Math.max(280,el.clientWidth), labelW=86, valW=64, rowH=32, top=4, bottom=26, gap=2;
  const plotW=w-labelW-valW, h=top+data.length*rowH+bottom;
  const rawMax=Math.max(...data.map(d=>d.total)), stepT=Math.pow(10,Math.floor(Math.log10(rawMax)))*(rawMax/Math.pow(10,Math.floor(Math.log10(rawMax)))>5?2:1);
  const max=Math.ceil(rawMax/stepT)*stepT, x=v=>labelW+v/max*plotW;
  let g='';
  for(let t=0;t<=max+1e-9;t+=stepT)g+=`<line x1="${x(t)}" x2="${x(t)}" y1="${top}" y2="${h-bottom}" stroke="#E4E7E2"/><text x="${x(t)}" y="${h-8}" text-anchor="middle">${fmtInt(t)}</text>`;
  data.forEach((d,i)=>{
    const y=top+i*rowH+8, bh=rowH-16, segs=REGIOES.filter(r=>d.reg[r]);
    g+=`<text class="lbl" x="${labelW-10}" y="${y+bh/2+4}" text-anchor="end">${d.empresa}</text>`;
    let acc=0;
    segs.forEach((r,j)=>{
      const x0=x(acc), x1=x(acc+d.reg[r]); acc+=d.reg[r];
      const last=j===segs.length-1, sw=Math.max(1,x1-x0-(last?0:gap));
      const tip=`<b>${d.empresa}</b>, ${r}<br>${fmtInt(Math.round(d.reg[r]))} tCO₂eq por ano (${fmt(d.reg[r]/d.total*100,0)}% da operadora)`;
      g+=`<g data-tip='${tip}'><rect x="${x0}" y="${y-8}" width="${Math.max(sw,1)}" height="${rowH}" fill="transparent"/>${last?`<path d="${roundRight(x0,y,sw,bh,4)}" fill="${COR_REGIAO[r]}"/>`:`<rect x="${x0}" y="${y}" width="${sw}" height="${bh}" fill="${COR_REGIAO[r]}"/>`}</g>`;
    });
    g+=`<text class="lbl" x="${x(d.total)+6}" y="${y+bh/2+4}">${fmtInt(Math.round(d.total))} t</text>`;
  });
  el.innerHTML=svgEl(w,h,g); attachTip(el);
}

const COLS=[['nome','Data center'],['empresa','Empresa'],['uf','UF'],['tipo','Tipo'],['mw','Capacidade (MW)',1],['consumo','Consumo CCEE (GWh/ano)',1],['co2','CO₂ estimado (t/ano)',1],['pue','PUE',1],['wue','WUE (L/kWh)',1]];
function renderTable(rows){
  const k=state.sortKey, dir=state.sortDir;
  const sorted=[...rows].sort((a,b)=>{const A=a[k],B=b[k];if(A==null||B==null)return (A==null)-(B==null);return (A>B?1:A<B?-1:0)*dir;});
  const head='<thead><tr>'+COLS.map(([key,label,num])=>{
    const s=key===k?` aria-sort="${dir>0?'ascending':'descending'}"`:'';
    const arrow=key===k?(dir>0?' ▲':' ▼'):'';
    return `<th class="${num?'num':''}"${s}><button type="button" data-sort="${key}"${s}>${label}${arrow}</button></th>`;
  }).join('')+'</tr></thead>';
  const body='<tbody>'+(sorted.length?sorted.map(d=>`<tr><td>${d.nome}</td><td>${d.empresa}</td><td>${d.uf}</td><td>${d.tipo}</td><td class="num">${fmtInt(d.mw)}</td><td class="num">${dash(d.consumo,v=>fmtInt(v))}</td><td class="num">${dash(d.co2,v=>fmtInt(Math.round(v)))}</td><td class="num">${dash(d.pue,v=>fmt(v))}</td><td class="num">${dash(d.wue,v=>fmt(v))}</td></tr>`).join(''):`<tr><td colspan="9" class="empty">Nenhum data center com esses filtros. Troque a região ou o tipo.</td></tr>`)+'</tbody>';
  $('#dc-table').innerHTML=head+body;
}

function renderDados(){const r=filtered();renderKpis(r);renderRanking(r);renderCo2(r);renderTable(r);}

$('#f-regiao').onchange=e=>{state.regiao=e.target.value;renderDados()};
$('#f-tipo').onchange=e=>{state.tipo=e.target.value;renderDados()};
document.querySelectorAll('[data-metric]').forEach(b=>b.onclick=()=>{
  state.metric=b.dataset.metric;
  document.querySelectorAll('[data-metric]').forEach(o=>o.setAttribute('aria-pressed',o===b));
  renderRanking(filtered());
});
$('#dc-table').onclick=e=>{
  const b=e.target.closest('[data-sort]'); if(!b)return;
  const k=b.dataset.sort; state.sortDir=state.sortKey===k?-state.sortDir:1; state.sortKey=k; renderTable(filtered());
};

/* ---------- Página Mapa ---------- */
const POS={RR:[0,1],AP:[0,3],AM:[1,1],PA:[1,2],MA:[1,3],PI:[1,4],CE:[1,5],RN:[1,6],AC:[2,0],RO:[2,1],MT:[2,2],TO:[2,3],BA:[2,4],PE:[2,5],PB:[2,6],MS:[3,2],GO:[3,3],DF:[3,4],SE:[3,5],AL:[3,6],SP:[4,2],MG:[4,3],ES:[4,4],PR:[5,2],RJ:[5,3],SC:[6,2],RS:[7,2]};
const SEQ=['#E3ECF4','#B9CFE3','#86ABCD','#4F7FAD','#1E4466'];
const mstate={metric:'n',tipo:'',sel:null};
function ufStats(tipo){
  const out={};
  Object.keys(POS).forEach(uf=>{
    const rs=DCS.filter(d=>d.uf===uf&&(!tipo||d.tipo===tipo));
    out[uf]={rows:rs,n:rs.length,mw:rs.reduce((s,r)=>s+r.mw,0),pue:rs.length?wavg(rs,'pue'):0};
  });
  return out;
}
function binner(vals){
  const v=vals.filter(x=>x>0); if(!v.length)return {bin:()=>-1,edges:[]};
  const lo=Math.min(...v), hi=Math.max(...v), step=(hi-lo)/5||1;
  return {bin:x=>x<=0?-1:Math.min(4,Math.floor((x-lo)/step)),edges:[0,1,2,3,4].map(i=>[lo+i*step,lo+(i+1)*step])};
}
function fmtMetric(m,v){return m==='pue'?fmt(v):fmtInt(Math.round(v));}
function renderMapa(){
  const st=ufStats(mstate.tipo), m=mstate.metric;
  const {bin,edges}=binner(Object.values(st).map(s=>s[m]));
  $('#tilemap').innerHTML=Object.entries(POS).map(([uf,[r,c]])=>{
    const s=st[uf], b=bin(s[m]), bg=b<0?'#F1F2EF':SEQ[b];
    const val=s.n?fmtMetric(m,s[m]):'0';
    return `<button type="button" class="tile${b>=3?' dark':''}" style="grid-row:${r+1};grid-column:${c+1};background:${bg}" data-uf="${uf}" aria-pressed="${mstate.sel===uf}" aria-label="${UF_NOME[uf]}: ${val}"><span class="uf">${uf}</span><span class="val">${val}</span></button>`;
  }).join('');
  const unit={n:'data centers',mw:'MW',pue:'PUE médio'}[m];
  $('#legend').innerHTML=edges.length?`<span>${unit}:</span>`+edges.map(([a,b],i)=>`<span class="key"><span class="sw" style="background:${SEQ[i]}"></span>${fmtMetric(m,a)} a ${fmtMetric(m,b)}</span>`).join('')+`<span class="key"><span class="sw" style="background:#F1F2EF;border:1px solid #DADDD8"></span>sem dados</span>`:'';
  renderDetail(st);
}
function renderDetail(st){
  const el=$('#detail'), uf=mstate.sel;
  if(!uf){el.innerHTML='<h2 style="font-size:1.15rem">Escolha um estado</h2><p class="note" style="margin:0">Toque em um quadrado para ver os data centers daquele estado.</p>';return;}
  const s=st[uf];
  if(!s.n){el.innerHTML=`<h2 style="font-size:1.15rem">${UF_NOME[uf]} (${uf})</h2><p class="note" style="margin:0">Nenhum data center registrado${mstate.tipo?' com o tipo '+mstate.tipo:''}. Troque o filtro de tipo ou escolha outro estado.</p>`;return;}
  el.innerHTML=`<h2 style="font-size:1.15rem;margin-bottom:4px">${UF_NOME[uf]} (${uf})</h2>
    <p class="note" style="margin:0 0 16px">${s.n} data center${s.n>1?'s':''}, ${fmtInt(s.mw)} MW, PUE médio ${s.pue?fmt(s.pue):'sem dado'}</p>
    <table><thead><tr><th>Data center</th><th>Tipo</th><th class="num">MW</th><th class="num">PUE</th><th class="num">WUE</th></tr></thead>
    <tbody>${s.rows.map(d=>`<tr><td>${d.nome}</td><td>${d.tipo}</td><td class="num">${d.mw}</td><td class="num">${dash(d.pue,v=>fmt(v))}</td><td class="num">${dash(d.wue,v=>fmt(v))}</td></tr>`).join('')}</tbody></table>`;
}
$('#m-metric').onchange=e=>{mstate.metric=e.target.value;renderMapa()};
$('#m-tipo').onchange=e=>{mstate.tipo=e.target.value;renderMapa()};
$('#tilemap').onclick=e=>{const t=e.target.closest('[data-uf]');if(!t)return;mstate.sel=mstate.sel===t.dataset.uf?null:t.dataset.uf;renderMapa()};

/* Miniatura do mapa no card da página inicial */
(function(){
  const st=ufStats(''); const {bin}=binner(Object.values(st).map(s=>s.n));
  const sz=20,gap=3; let g=`<rect width="200" height="160" fill="#F1F2EF"/>`;
  Object.entries(POS).forEach(([uf,[r,c]])=>{const b=bin(st[uf].n);g+=`<rect x="${30+c*(sz+gap)}" y="${-2+r*(sz+gap)}" width="${sz}" height="${sz}" rx="3" fill="${b<0?'#DCE0DA':SEQ[b]}"/>`});
  $('#mini-map').innerHTML=`<svg viewBox="0 0 200 160" preserveAspectRatio="xMidYMid slice">${g}</svg>`;
})();

/* ---------- Informativo: atalhos de seção ---------- */
const smooth=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth';
document.querySelectorAll('[data-goto]').forEach(b=>b.onclick=()=>document.getElementById(b.dataset.goto).scrollIntoView({behavior:smooth()}));
let pendingScroll=null;
document.querySelectorAll('[data-goto-after]').forEach(a=>a.addEventListener('click',()=>{
  if(current==='informativo'){document.getElementById(a.dataset.gotoAfter).scrollIntoView({behavior:smooth()});}
  else pendingScroll=a.dataset.gotoAfter;
}));

/* ---------- Navegação entre páginas pelo #hash ---------- */
const VIEWS=['inicio','dados','mapa','informativo','sobre'];
let current='';
function route(){
  let v=location.hash.slice(1); if(!VIEWS.includes(v))v='inicio';
  current=v;
  document.querySelectorAll('[data-view]').forEach(s=>s.hidden=s.dataset.view!==v);
  document.querySelectorAll('.nav a').forEach(a=>a.toggleAttribute('aria-current',a.getAttribute('href')==='#'+v));
  document.querySelectorAll('.nav a[aria-current]').forEach(a=>a.setAttribute('aria-current','page'));
  document.title=(v==='inicio'?'':({dados:'Dados',mapa:'Mapa',informativo:'Informativo',sobre:'Sobre'}[v]+' | '))+'ECO DC';
  window.scrollTo(0,0);
  if(v==='dados')renderDados();
  if(v==='mapa')renderMapa();
  if(pendingScroll){const id=pendingScroll;pendingScroll=null;requestAnimationFrame(()=>document.getElementById(id)?.scrollIntoView())}
}
window.addEventListener('hashchange',route);
let rt;window.addEventListener('resize',()=>{clearTimeout(rt);rt=setTimeout(()=>{if(current==='dados'){const r=filtered();renderRanking(r);renderCo2(r);}},150)});
route();
