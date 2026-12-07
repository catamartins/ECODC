/* ---------- Dados: vêm do banco D1 pela API do Worker (src/worker.js) ---------- */
const UF_REGIAO={AC:'Norte',AM:'Norte',AP:'Norte',PA:'Norte',RO:'Norte',RR:'Norte',TO:'Norte',AL:'Nordeste',BA:'Nordeste',CE:'Nordeste',MA:'Nordeste',PB:'Nordeste',PE:'Nordeste',PI:'Nordeste',RN:'Nordeste',SE:'Nordeste',DF:'Centro-Oeste',GO:'Centro-Oeste',MT:'Centro-Oeste',MS:'Centro-Oeste',ES:'Sudeste',MG:'Sudeste',RJ:'Sudeste',SP:'Sudeste',PR:'Sul',RS:'Sul',SC:'Sul'};
const UF_NOME={AC:'Acre',AL:'Alagoas',AP:'Amapá',AM:'Amazonas',BA:'Bahia',CE:'Ceará',DF:'Distrito Federal',ES:'Espírito Santo',GO:'Goiás',MA:'Maranhão',MT:'Mato Grosso',MS:'Mato Grosso do Sul',MG:'Minas Gerais',PA:'Pará',PB:'Paraíba',PR:'Paraná',PE:'Pernambuco',PI:'Piauí',RJ:'Rio de Janeiro',RN:'Rio Grande do Norte',RS:'Rio Grande do Sul',RO:'Rondônia',RR:'Roraima',SC:'Santa Catarina',SP:'São Paulo',SE:'Sergipe',TO:'Tocantins'};
/* Mesmos nomes de categoria da planilha e da monografia */
const TIPO_NOME={colocation:'Colocation, nuvem ou cabo',hyperscale:'Hyperscale',corporativo:'Corporativo',telecom:'Telecom ou empresa',provedor_regional:'Provedor regional',orgao_publico:'Órgão público',pix:'Ponto de troca de tráfego (PIX)',cripto:'Mineração de criptomoeda',nao_identificado:'Não identificado'};
const SITUACAO_NOME={em_operacao:'Em operação',em_construcao:'Em construção',projeto_anunciado:'Projeto anunciado',nao_encontrado:'Não encontrado'};
const NATUREZA_NOME={media_do_portfolio:'média do portfólio da operadora',especifico:'valor da unidade'};
const REGIOES=['Norte','Nordeste','Centro-Oeste','Sudeste','Sul'];
/* Cor fixa por região (paleta categórica validada, sempre na mesma ordem) */
const COR_REGIAO={Norte:'#257de0',Nordeste:'#f47230','Centro-Oeste':'#00b894',Sudeste:'#f2a600',Sul:'#ee7fac'};

let DCS=[], INDS=[], carregado=false, erroCarga=null;

async function carregar(){
  try{
    const [a,b]=await Promise.all([fetch('/api/data-centers'),fetch('/api/indicadores')]);
    if(!a.ok||!b.ok)throw new Error('API respondeu '+a.status+'/'+b.status);
    const [dcs,inds]=await Promise.all([a.json(),b.json()]);
    DCS=dcs.map(d=>{
      /* Candidata: parcela da CCEE que pode não ser do data center ("não (candidato)" na planilha).
         Aparece na tabela, mas fica fora dos totais, como na monografia. */
      const cand=d.consumo_id!=null&&d.validado===0;
      return {
        id:d.id, nome:d.unidade, empresa:d.operador||'Sem operador', cidade:d.cidade||'', uf:d.uf||'',
        regiao:UF_REGIAO[d.uf]||'', tipo:d.tipo||'nao_identificado', situacao:d.situacao,
        consumoId:cand?null:d.consumo_id, consumo:cand?null:d.energia_gwh, co2:cand?null:d.emissao_tco2,
        candidato:cand, consumoCand:cand?d.energia_gwh:null,
        abrangencia:d.abrangencia, status:d.status_energia,
        pue:null, wue:null
      };
    });
    /* Quantos prédios dividem cada medição (campus): para avisar na tabela que o valor é do campus inteiro */
    const nMed=new Map(); DCS.forEach(d=>{if(d.consumoId!=null)nMed.set(d.consumoId,(nMed.get(d.consumoId)||0)+1)});
    DCS.forEach(d=>{d.nCampus=d.consumoId!=null?nMed.get(d.consumoId):0});
    INDS=inds;
    /* PUE/WUE: a média do portfólio da operadora é repetida em todas as unidades dela
       (só aparece na tabela; os indicadores não são medidos por unidade) */
    const porId=new Map(DCS.map(d=>[d.id,d]));
    [...INDS].sort((x,y)=>(x.natureza==='especifico')-(y.natureza==='especifico')).forEach(i=>{
      const k=i.tipo.toLowerCase();
      if(i.data_center_id){const d=porId.get(i.data_center_id); if(d){d[k]=i.valor;d[k+'Esp']=true;}}
      else DCS.filter(d=>d.empresa===i.operador).forEach(d=>{d[k]=i.valor;d[k+'Esp']=false});
    });
    carregado=true;
  }catch(e){erroCarga=e;console.error('Falha ao carregar dados',e);}
  renderMini();
  if(current==='dados')renderDados();
  if(current==='mapa')renderMapa();
}

/* ---------- Utilidades ---------- */
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=(v,d=2)=>v.toLocaleString('pt-BR',{minimumFractionDigits:d,maximumFractionDigits:d});
const fmtInt=v=>Math.round(v).toLocaleString('pt-BR');
const fmtCompact=v=>v.toLocaleString('pt-BR',{notation:'compact',maximumFractionDigits:1});
const dash=(v,f)=>v==null?'<span class="na">—</span>':f(v);
const svgEl=(w,h,inner)=>`<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img">${inner}</svg>`;
const NAVY='#1E4466';
const AVISO_ERRO='<p class="empty">Não foi possível carregar os dados agora. Recarregue a página em alguns instantes.</p>';
const AVISO_CARREGANDO='<p class="empty">Carregando dados…</p>';
/* Soma consumo/emissão sem repetir medições de campus (várias unidades apontam para o mesmo consumo) */
function somaMedicoes(rows,key){const vistos=new Map();rows.forEach(r=>{if(r.consumoId!=null&&r[key]!=null)vistos.set(r.consumoId,r[key])});let s=0;vistos.forEach(v=>s+=v);return {total:s,medicoes:vistos.size};}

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

/* Preenche os filtros de tipo com os tipos do banco */
['#f-tipo','#m-tipo'].forEach(sel=>{$(sel).insertAdjacentHTML('beforeend',Object.entries(TIPO_NOME).map(([k,v])=>`<option value="${k}">${v}</option>`).join(''))});
$('#f-situacao').insertAdjacentHTML('beforeend',Object.entries(SITUACAO_NOME).map(([k,v])=>`<option value="${k}">${v}</option>`).join(''));

/* ---------- Página Dados ---------- */
const state={regiao:'',tipo:'',situacao:'',metric:'pue',sortKey:'consumo',sortDir:-1};
function filtered(){return DCS.filter(d=>(!state.regiao||d.regiao===state.regiao)&&(!state.tipo||d.tipo===state.tipo)&&(!state.situacao||d.situacao===state.situacao));}

/* Indicador por operadora (média simples dos valores divulgados), só para quem tem unidade no filtro */
function porOperadora(rows,metric){
  const ids=new Set(rows.map(r=>r.id)), ops=new Set(rows.map(r=>r.empresa)), by={};
  INDS.filter(i=>i.tipo.toLowerCase()===metric&&(i.data_center_id?ids.has(i.data_center_id):ops.has(i.operador))).forEach(i=>{
    (by[i.operador]=by[i.operador]||[]).push(i);
  });
  return Object.entries(by).map(([empresa,is])=>({empresa,val:is.reduce((s,i)=>s+i.valor,0)/is.length,inds:is,
    n:rows.filter(r=>r.empresa===empresa).length})).sort((a,b)=>a.val-b.val);
}

const n_=(n,um,varios)=>`${fmtInt(n)} ${n===1?um:varios}`;
function notaConsumo(rows,comConsumo,medicoes,total){
  const lig=rows.filter(r=>r.consumoId!=null);
  const doCampus=lig.filter(r=>/^inclu/i.test(r.status||''));
  const proprias=lig.filter(r=>!/^inclu/i.test(r.status||''));
  const zero=proprias.filter(r=>!(r.consumo>0));
  const comValor=proprias.filter(r=>r.consumo>0);
  /* Unidades com consumo, mas sem estimativa de emissão na base (como na monografia) */
  const semEmissao=comValor.filter(r=>r.co2==null);
  const comEmissao=comValor.length-semEmissao.length;
  const partes=[`* Considera só as parcelas de consumo registradas na CCEE (mercado livre) em 2025, que são apenas parte do consumo de cada data center.`];
  if(!comConsumo) return partes[0]+' Nenhuma unidade com esses filtros tem esse dado.';
  partes.push(`${n_(comEmissao,'unidade tem','unidades têm')} consumo e emissão estimada na própria linha da base.`);
  if(semEmissao.length) partes.push(`${semEmissao.length===1?'Outra tem':`Outras ${semEmissao.length} têm`} consumo registrado, mas sem estimativa de emissão na base.`);
  const resto=[];
  if(doCampus.length) resto.push(`${n_(doCampus.length,'aparece','aparecem')} só como parte do consumo de um campus`);
  if(zero.length) resto.push(`${fmtInt(zero.length)} com consumo zero`);
  if(resto.length) partes.push(`Além disso, ${resto.join(' e ')}.`);
  partes.push(`Como a CCEE às vezes registra vários prédios de um mesmo campus numa única parcela, essas ${fmtInt(comConsumo)} unidades correspondem a ${n_(medicoes,'medição','medições diferentes')} (${fmtInt(total)} GWh), cada uma contada uma vez só. A média divide o consumo de cada campus só entre os seus prédios em operação; prédios em construção ou não encontrados não entram na conta.`);
  const cand=rows.filter(r=>r.candidato).length;
  if(cand) partes.push(`${cand===1?'Fica':'Ficam'} de fora ${n_(cand,'unidade candidata','unidades candidatas')}: a parcela encontrada na CCEE ainda não foi confirmada como do data center.`);
  return partes.join(' ');
}
function renderKpis(rows){
  const {total,medicoes}=somaMedicoes(rows,'consumo');
  const comConsumo=rows.filter(r=>r.consumoId!=null).length;
  /* Média: cada medição é dividida só entre os prédios em operação que a compartilham
     (se nenhum estiver em operação, entre todos), para não contar obras e prédios não encontrados */
  const grupos=new Map(); rows.forEach(r=>{if(r.consumoId!=null)(grupos.get(r.consumoId)||grupos.set(r.consumoId,[]).get(r.consumoId)).push(r)});
  let divisor=0; grupos.forEach(g=>{divisor+=g.filter(r=>r.situacao==='em_operacao').length||g.length});
  const media=divisor?total/divisor:null;
  const p=porOperadora(rows,'pue'), w=porOperadora(rows,'wue');
  const mp=p.length?p.reduce((s,d)=>s+d.val,0)/p.length:null, mw=w.length?w.reduce((s,d)=>s+d.val,0)/w.length:null;
  const k=[
    [fmtInt(rows.length),'unidades mapeadas'],
    [media==null?'—':fmt(media,1)+' GWh','consumo médio por unidade, por ano*'],
    [mp==null?'—':fmt(mp),`PUE médio entre as operadoras que divulgam (${p.length})`],
    [mw==null?'—':fmt(mw),`WUE médio em L/kWh entre as operadoras que divulgam (${w.length})`]
  ];
  $('#kpis').innerHTML=k.map(([v,l])=>`<div class="kpi"><div class="v">${v}</div><div class="l">${l}</div></div>`).join('');
  $('#kpi-note').textContent=notaConsumo(rows,comConsumo,medicoes,total);
  $('#count').textContent=`Mostrando ${rows.length} de ${DCS.length} unidades`;
}

function renderRanking(rows){
  const el=$('#ranking'); const m=state.metric, data=porOperadora(rows,m);
  $('#rank-sub').textContent=(m==='pue'?'PUE':'WUE em L/kWh')+' divulgado por cada operadora. Menor é melhor. Só aparecem operadoras que divulgam o indicador.';
  /* De onde vem cada valor: médias de portfólio e valor de uma unidade não são a mesma coisa */
  $('#rank-note').textContent=data.length?'Origem dos valores: '+data.map(d=>`${d.empresa}, ${d.inds.map(i=>(i.natureza==='especifico'?'valor divulgado para uma unidade ('+i.unidade+')':'média do portfólio')+(i.ano_referencia?' de '+i.ano_referencia:', sem ano informado')).join('; ')}`).join('. ')+'. Como os valores têm anos e escopos diferentes, a comparação é aproximada.':'';
  if(!data.length){el.innerHTML='<p class="empty">Nenhuma operadora divulga esse indicador para as unidades com esses filtros. Troque os filtros.</p>';return;}
  const w=Math.max(280,el.clientWidth), labelW=130, valW=44, rowH=32, top=4, bottom=26;
  const plotW=w-labelW-valW, h=top+data.length*rowH+bottom;
  const max=m==='pue'?2.0:Math.max(0.2,Math.ceil(Math.max(...data.map(d=>d.val))*10)/10), ticks=m==='pue'?[0,0.5,1,1.5,2]:[0,max/2,max];
  const x=v=>labelW+v/max*plotW;
  let g='';
  ticks.forEach(t=>{g+=`<line x1="${x(t)}" x2="${x(t)}" y1="${top}" y2="${h-bottom}" stroke="#E4E7E2"/><text x="${x(t)}" y="${h-8}" text-anchor="middle">${fmt(t,t%1?2:0)}</text>`});
  data.forEach((d,i)=>{
    const y=top+i*rowH, bw=Math.max(2,x(d.val)-labelW);
    const det=d.inds.map(i=>`${esc(i.unidade||NATUREZA_NOME[i.natureza])}${i.ano_referencia?', '+i.ano_referencia:''}`).join('<br>');
    const tip=esc(`<b>${esc(d.empresa)}</b><br>${m.toUpperCase()}: ${fmt(d.val)}<br>${det}<br>${d.n} unidade${d.n>1?'s':''} no filtro`);
    g+=`<g data-tip="${tip}">
      <rect x="0" y="${y}" width="${w}" height="${rowH}" fill="transparent"/>
      <text class="lbl" x="${labelW-10}" y="${y+rowH/2+4}" text-anchor="end">${esc(d.empresa.length>18?d.empresa.slice(0,17)+'…':d.empresa)}</text>
      <rect x="${labelW}" y="${y+8}" width="${bw}" height="${rowH-16}" rx="3" fill="${NAVY}"/>
      <text class="lbl" x="${labelW+bw+6}" y="${y+rowH/2+4}">${fmt(d.val)}</text>
    </g>`;
  });
  el.innerHTML=svgEl(w,h,g); attachTip(el);
}

/* Emissão estimada de CO2 por operadora, empilhada por região (10 maiores + "Outras") */
const roundRight=(x,y,w,h,r)=>{r=Math.min(r,w,h/2);return `M${x},${y}H${x+w-r}Q${x+w},${y} ${x+w},${y+r}V${y+h-r}Q${x+w},${y+h} ${x+w-r},${y+h}H${x}Z`};
function renderCo2(rows){
  const el=$('#co2'), TOP=10;
  $('#co2-legend').innerHTML=REGIOES.map(r=>`<span class="key"><span class="sw" style="background:${COR_REGIAO[r]}"></span>${r}</span>`).join('');
  const med=new Map(); /* consumoId -> {empresa, regiao, t} sem repetir campus */
  rows.forEach(r=>{if(r.consumoId!=null&&r.co2!=null&&!med.has(r.consumoId))med.set(r.consumoId,{empresa:r.empresa,regiao:r.regiao,t:r.co2})});
  const by={};
  med.forEach(({empresa,regiao,t})=>{const e=(by[empresa]=by[empresa]||{empresa,total:0,reg:{}});e.total+=t;e.reg[regiao]=(e.reg[regiao]||0)+t;});
  let data=Object.values(by).filter(d=>d.total>0).sort((a,b)=>b.total-a.total);
  if(data.length>TOP){
    const resto=data.slice(TOP), outras={empresa:`Outras (${resto.length})`,total:0,reg:{}};
    resto.forEach(d=>{outras.total+=d.total;Object.entries(d.reg).forEach(([r,t])=>outras.reg[r]=(outras.reg[r]||0)+t)});
    data=[...data.slice(0,TOP),outras];
  }
  if(!data.length){el.innerHTML='<p class="empty">Nenhuma unidade com consumo registrado para esses filtros. Troque os filtros.</p>';return;}
  const w=Math.max(280,el.clientWidth), labelW=130, valW=70, rowH=32, top=4, bottom=26, gap=2;
  const plotW=w-labelW-valW, h=top+data.length*rowH+bottom;
  const rawMax=Math.max(...data.map(d=>d.total)), mag=Math.pow(10,Math.floor(Math.log10(rawMax))), stepT=mag*(rawMax/mag>5?2:1);
  const max=Math.ceil(rawMax/stepT)*stepT, x=v=>labelW+v/max*plotW;
  let g='';
  for(let t=0;t<=max+1e-9;t+=stepT)g+=`<line x1="${x(t)}" x2="${x(t)}" y1="${top}" y2="${h-bottom}" stroke="#E4E7E2"/><text x="${x(t)}" y="${h-8}" text-anchor="middle">${fmtCompact(t)}</text>`;
  data.forEach((d,i)=>{
    const y=top+i*rowH+8, bh=rowH-16, segs=REGIOES.filter(r=>d.reg[r]);
    g+=`<text class="lbl" x="${labelW-10}" y="${y+bh/2+4}" text-anchor="end">${esc(d.empresa.length>18?d.empresa.slice(0,17)+'…':d.empresa)}</text>`;
    let acc=0;
    segs.forEach((r,j)=>{
      const x0=x(acc), x1=x(acc+d.reg[r]); acc+=d.reg[r];
      const last=j===segs.length-1, sw=Math.max(1,x1-x0-(last?0:gap));
      const tip=esc(`<b>${esc(d.empresa)}</b>, ${r}<br>${fmtInt(d.reg[r])} tCO₂eq por ano (${fmt(d.reg[r]/d.total*100,0)}% do total)`);
      g+=`<g data-tip="${tip}"><rect x="${x0}" y="${y-8}" width="${sw}" height="${rowH}" fill="transparent"/>${last?`<path d="${roundRight(x0,y,sw,bh,4)}" fill="${COR_REGIAO[r]}"/>`:`<rect x="${x0}" y="${y}" width="${sw}" height="${bh}" fill="${COR_REGIAO[r]}"/>`}</g>`;
    });
    g+=`<text class="lbl" x="${x(d.total)+6}" y="${y+bh/2+4}">${fmtCompact(d.total)} t</text>`;
  });
  el.innerHTML=svgEl(w,h,g); attachTip(el);
}

const CAND_TIP='Parcela encontrada na CCEE, ainda não confirmada como do data center. Não entra nos totais.';
const COLS=[['nome','Data center'],['empresa','Operador'],['cidade','Cidade'],['uf','UF'],['tipo','Tipo'],['situacao','Situação'],['consumo','Consumo CCEE (GWh/ano)',1],['co2','CO₂ estimado (t/ano)',1],['pue','PUE da operadora',1],['wue','WUE da operadora (L/kWh)',1]];
/* PUE e WUE divulgados são médias da operadora: repetidos em cada unidade dela, não medidos na unidade */
const IND_TIP='Média divulgada pela operadora para o conjunto das suas unidades. Não é um valor medido neste data center.';
function renderTable(rows){
  const k=state.sortKey, dir=state.sortDir;
  const sorted=[...rows].sort((a,b)=>{const A=a[k],B=b[k];if(A==null||B==null)return (A==null)-(B==null);return (A>B?1:A<B?-1:0)*dir;});
  const head='<thead><tr>'+COLS.map(([key,label,num])=>{
    const s=key===k?` aria-sort="${dir>0?'ascending':'descending'}"`:'';
    const arrow=key===k?(dir>0?' ▲':' ▼'):'';
    return `<th class="${num?'num':''}"${s}><button type="button" data-sort="${key}"${s}>${label}${arrow}</button></th>`;
  }).join('')+'</tr></thead>';
  /* Valor de campus é repetido em cada prédio: a etiqueta diz quantos prédios dividem o mesmo número */
  const campus=d=>d.nCampus>1?`<br><span class="na" title="Valor do campus inteiro, repetido nos ${d.nCampus} prédios que o compartilham. Não some a coluna.">campus de ${d.nCampus}</span>`:'';
  const consumoCel=d=>d.candidato?(/^inclu/i.test(d.status||'')?`<span class="na" title="${CAND_TIP}">candidato</span>`:`<span class="na" title="${CAND_TIP}">${fmt(d.consumoCand,1)} candidato</span>`):dash(d.consumo,v=>fmt(v,1)+campus(d));
  const indCel=(d,k)=>dash(d[k],v=>`<span title="${d[k+'Esp']?'Valor divulgado para esta unidade.':IND_TIP}">${fmt(v)}</span>`);
  const body='<tbody>'+(sorted.length?sorted.map(d=>`<tr><td>${esc(d.nome)}</td><td>${esc(d.empresa)}</td><td>${esc(d.cidade)}</td><td>${d.uf}</td><td>${TIPO_NOME[d.tipo]||''}</td><td>${SITUACAO_NOME[d.situacao]||''}</td><td class="num">${consumoCel(d)}</td><td class="num">${dash(d.co2,v=>fmtInt(v)+campus(d))}</td><td class="num">${indCel(d,'pue')}</td><td class="num">${indCel(d,'wue')}</td></tr>`).join(''):`<tr><td colspan="${COLS.length}" class="empty">Nenhum data center com esses filtros. Troque os filtros.</td></tr>`)+'</tbody>';
  $('#dc-table').innerHTML=head+body;
}

function renderDados(){
  if(!carregado){const msg=erroCarga?AVISO_ERRO:AVISO_CARREGANDO;['#kpis','#ranking','#co2','#dc-table'].forEach(s=>$(s).innerHTML=s==='#dc-table'?`<tbody><tr><td>${msg}</td></tr></tbody>`:msg);$('#kpi-note').textContent='';$('#count').textContent='';return;}
  const r=filtered();renderKpis(r);renderRanking(r);renderCo2(r);renderTable(r);
}

$('#f-regiao').onchange=e=>{state.regiao=e.target.value;renderDados()};
$('#f-tipo').onchange=e=>{state.tipo=e.target.value;renderDados()};
$('#f-situacao').onchange=e=>{state.situacao=e.target.value;renderDados()};
document.querySelectorAll('[data-metric]').forEach(b=>b.onclick=()=>{
  state.metric=b.dataset.metric;
  document.querySelectorAll('[data-metric]').forEach(o=>o.setAttribute('aria-pressed',o===b));
  if(carregado)renderRanking(filtered());
});
$('#dc-table').onclick=e=>{
  const b=e.target.closest('[data-sort]'); if(!b)return;
  const k=b.dataset.sort; state.sortDir=state.sortKey===k?-state.sortDir:(COLS.find(c=>c[0]===k)[2]?-1:1); state.sortKey=k; renderTable(filtered());
};

/* ---------- Página Mapa ---------- */
const POS={RR:[0,1],AP:[0,3],AM:[1,1],PA:[1,2],MA:[1,3],PI:[1,4],CE:[1,5],RN:[1,6],AC:[2,0],RO:[2,1],MT:[2,2],TO:[2,3],BA:[2,4],PE:[2,5],PB:[2,6],MS:[3,2],GO:[3,3],DF:[3,4],SE:[3,5],AL:[3,6],SP:[4,2],MG:[4,3],ES:[4,4],PR:[5,2],RJ:[5,3],SC:[6,2],RS:[7,2]};
const SEQ=['#E3ECF4','#B9CFE3','#86ABCD','#4F7FAD','#1E4466'];
const mstate={metric:'n',tipo:'',sel:null};
function ufStats(tipo){
  const out={};
  Object.keys(POS).forEach(uf=>{
    const rs=DCS.filter(d=>d.uf===uf&&(!tipo||d.tipo===tipo));
    out[uf]={rows:rs,n:rs.length,consumo:somaMedicoes(rs,'consumo').total,co2:somaMedicoes(rs,'co2').total};
  });
  return out;
}
/* Faixas por quantis: a distribuição é muito concentrada em SP, faixas iguais deixariam quase tudo na mais clara */
function binner(vals){
  const v=vals.filter(x=>x>0).sort((a,b)=>a-b); if(!v.length)return {bin:()=>-1,edges:[]};
  const cuts=[...new Set([0.2,0.4,0.6,0.8].map(p=>v[Math.floor(p*(v.length-1))]))];
  const bounds=[v[0],...cuts.filter(c=>c>v[0]&&c<v[v.length-1]),v[v.length-1]];
  const edges=bounds.slice(0,-1).map((a,i)=>[a,bounds[i+1]]);
  const off=5-edges.length; /* usa os tons mais escuros quando há poucas faixas */
  return {bin:x=>{if(x<=0)return -1;let i=edges.findIndex(([,b])=>x<=b);return (i<0?edges.length-1:i)+off;},edges,off};
}
function fmtMetric(m,v){return m==='n'?fmtInt(v):fmtCompact(v);}
/* Rótulo de faixa sem sobreposição: cada faixa vai de "acima do limite anterior" até o seu limite */
function faixa(m,a,b,i){
  if(i===0)return a===b?fmtMetric(m,b):`${fmtMetric(m,a)} a ${fmtMetric(m,b)}`;
  if(m==='n')return a+1===b?fmtInt(b):`${fmtInt(a+1)} a ${fmtInt(b)}`;
  return `acima de ${fmtMetric(m,a)} até ${fmtMetric(m,b)}`;
}
function renderMapa(){
  if(!carregado){$('#tilemap').innerHTML=erroCarga?AVISO_ERRO:AVISO_CARREGANDO;$('#legend').innerHTML='';$('#detail').innerHTML='';return;}
  const st=ufStats(mstate.tipo), m=mstate.metric;
  const {bin,edges,off}=binner(Object.values(st).map(s=>s[m]));
  $('#tilemap').innerHTML=Object.entries(POS).map(([uf,[r,c]])=>{
    const s=st[uf], b=bin(s[m]), bg=b<0?'#F1F2EF':SEQ[b];
    const val=s[m]>0?fmtMetric(m,s[m]):'0';
    return `<button type="button" class="tile${b>=3?' dark':''}" style="grid-row:${r+1};grid-column:${c+1};background:${bg}" data-uf="${uf}" aria-pressed="${mstate.sel===uf}" aria-label="${UF_NOME[uf]}: ${val}"><span class="uf">${uf}</span><span class="val">${val}</span></button>`;
  }).join('');
  const unit={n:'data centers',consumo:'GWh/ano (CCEE)',co2:'tCO₂eq/ano'}[m];
  $('#legend').innerHTML=edges.length?`<span>${unit}:</span>`+edges.map(([a,b],i)=>`<span class="key"><span class="sw" style="background:${SEQ[i+off]}"></span>${faixa(m,a,b,i)}</span>`).join('')+`<span class="key"><span class="sw" style="background:#F1F2EF;border:1px solid #DADDD8"></span>sem dados</span>`:'';
  renderDetail(st);
}
function renderDetail(st){
  const el=$('#detail'), uf=mstate.sel;
  if(!uf){el.innerHTML='<h2 style="font-size:1.15rem">Escolha um estado</h2><p class="note" style="margin:0">Toque em um quadrado para ver os data centers daquele estado.</p>';return;}
  const s=st[uf], tipo=TIPO_NOME[mstate.tipo];
  if(!s.n){el.innerHTML=`<h2 style="font-size:1.15rem">${UF_NOME[uf]} (${uf})</h2><p class="note" style="margin:0">Nenhum data center registrado${tipo?' com o tipo '+tipo:''}. Troque o filtro de tipo ou escolha outro estado.</p>`;return;}
  const rows=[...s.rows].sort((a,b)=>(b.consumo??-1)-(a.consumo??-1)||a.nome.localeCompare(b.nome));
  el.innerHTML=`<h2 style="font-size:1.15rem;margin-bottom:4px">${UF_NOME[uf]} (${uf})</h2>
    <p class="note" style="margin:0 0 16px">${s.n} data center${s.n>1?'s':''}${s.consumo?`, ${fmtInt(s.consumo)} GWh/ano na CCEE, ${fmtInt(s.co2)} tCO₂eq/ano`:''}</p>
    <div class="detail-scroll"><table><thead><tr><th>Data center</th><th>Situação</th><th class="num">GWh</th></tr></thead>
    <tbody>${rows.map(d=>`<tr><td>${esc(d.nome)}<br><span class="na">${esc(d.empresa)}</span></td><td>${SITUACAO_NOME[d.situacao]||''}</td><td class="num">${d.candidato?`<span class="na" title="${CAND_TIP}">${fmt(d.consumoCand,1)}*</span>`:dash(d.consumo,v=>fmt(v,1))}</td></tr>`).join('')}</tbody></table></div>
    ${s.rows.some(d=>d.candidato)?'<p class="note" style="margin:8px 0 0">* Candidato: parcela da CCEE ainda não confirmada como do data center, fora dos totais.</p>':''}`;
}
$('#m-metric').onchange=e=>{mstate.metric=e.target.value;renderMapa()};
$('#m-tipo').onchange=e=>{mstate.tipo=e.target.value;renderMapa()};
$('#tilemap').onclick=e=>{const t=e.target.closest('[data-uf]');if(!t)return;mstate.sel=mstate.sel===t.dataset.uf?null:t.dataset.uf;renderMapa()};

/* Miniatura do mapa no card da página inicial */
function renderMini(){
  const st=ufStats(''); const {bin}=binner(Object.values(st).map(s=>s.n));
  const sz=20,gap=3; let g=`<rect width="200" height="160" fill="#F1F2EF"/>`;
  Object.entries(POS).forEach(([uf,[r,c]])=>{const b=bin(st[uf].n);g+=`<rect x="${30+c*(sz+gap)}" y="${-2+r*(sz+gap)}" width="${sz}" height="${sz}" rx="3" fill="${b<0?'#DCE0DA':SEQ[b]}"/>`});
  $('#mini-map').innerHTML=`<svg viewBox="0 0 200 160" preserveAspectRatio="xMidYMid slice">${g}</svg>`;
}

/* ---------- Informativo: atalhos de seção ---------- */
const smooth=()=>window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth';
document.querySelectorAll('[data-goto]').forEach(b=>b.onclick=()=>document.getElementById(b.dataset.goto).scrollIntoView({behavior:smooth()}));
/* Citações [n] do Informativo: rolam até a fonte sem mexer no #hash (que troca de página) */
document.querySelectorAll('.sources li').forEach(li=>li.insertAdjacentHTML('beforeend',' <button type="button" class="voltar">↑ voltar ao texto</button>'));
let ultimaCitacao=null;
document.addEventListener('click',e=>{
  const c=e.target.closest('.cite a');
  if(c){
    e.preventDefault(); ultimaCitacao=c;
    const li=document.getElementById('f'+c.dataset.ref); if(!li)return;
    document.querySelectorAll('.sources li.alvo').forEach(x=>x.classList.remove('alvo'));
    li.classList.add('alvo'); li.scrollIntoView({behavior:smooth(),block:'center'});
    li.querySelector('a')?.focus({preventScroll:true});
    return;
  }
  if(e.target.closest('.voltar')&&ultimaCitacao){
    ultimaCitacao.scrollIntoView({behavior:smooth(),block:'center'}); ultimaCitacao.focus({preventScroll:true});
  }
});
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
let rt;window.addEventListener('resize',()=>{clearTimeout(rt);rt=setTimeout(()=>{if(current==='dados'&&carregado){const r=filtered();renderRanking(r);renderCo2(r);}},150)});
route();
carregar();
