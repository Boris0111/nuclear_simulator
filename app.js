"use strict";
const run = JSON.parse(document.getElementById("workbook-data").textContent);
const get = id => document.getElementById(id);
const whole = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("zh-TW", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fine = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 4 });
const percent = new Intl.NumberFormat("zh-TW", { style: "percent", maximumFractionDigits: 1, minimumFractionDigits: 1 });
const percentExact = new Intl.NumberFormat("zh-TW", { style: "percent", maximumFractionDigits: 2, minimumFractionDigits: 2 });
const fmt = (style, value) => typeof value === "number" ? style.format(value) : (value ?? "—");
const signed = (style, v) => (v > 0 ? "+" : "") + style.format(v);
const labels = ["A 既定規劃", "B1 另編預算", "B2 少建燃氣", "B3 少建風光"];

function html(tag, content, className) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (content instanceof Node) element.appendChild(content);
  else if (content != null) element.textContent = content;
  return element;
}

function makeTable(headers, rows, className = "", boldRows = []) {
  const table = html("table", null, className);
  const head = html("thead");
  const headerRow = html("tr");
  headers.forEach(label => {
    const th = html("th", label);
    th.scope = "col";
    headerRow.append(th);
  });
  head.append(headerRow);
  const body = html("tbody");
  rows.forEach((row, i) => {
    const tr = html("tr", null, boldRows.includes(i) ? "key-row" : "");
    row.forEach((value, column) => {
      const cell = html(column === 0 ? "th" : "td", value);
      if (column === 0) cell.scope = "row";
      tr.append(cell);
    });
    body.append(tr);
  });
  table.append(head, body);
  const holder = html("div", table, "table-wrap");
  holder.tabIndex = 0;
  holder.setAttribute("role", "region");
  holder.setAttribute("aria-label", headers[0] + "資料表");
  return holder;
}

function costCell(value) {
  return html("span", signed(whole, value), value > 0 ? "positive" : value < 0 ? "negative" : "");
}

function metricRows(spec, cases) {
  return spec.map(([label, key, style]) => [label, ...cases.map(c => style ? fmt(style, c[key]) : costCell(c[key]))]);
}

function buildHero() {
  const metadata = [[run.mc_size, "組共同抽樣"],[run.portfolios.length,"個候選組合"],[run.assumptions.length,"項 Sobol 輸入"]];
  for (const [value, title] of metadata) {
    const stat = html("span", html("b", whole.format(value)));
    stat.append(" " + title);
    get("run-meta").append(stat);
  }
  const grid = get("delta-grid");
  const position = value => 50 + value * 44 / 650;
  run.main.slice(1).forEach((option, index) => {
    const baseValue = run.baseline[0].at(-1)[index + 2];
    const x1 = position(baseValue);
    const x2 = position(option.mean);
    const lane = html("div", null, "delta-lane");
    lane.setAttribute("aria-label", "基準 " + whole.format(baseValue) + " 億元，抽樣平均 " + signed(whole, option.mean) + " 億元");
    const segment = html("span", null, "delta-segment");
    segment.style.left = Math.min(x1, x2) + "%";
    segment.style.width = Math.abs(x2 - x1) + "%";
    lane.append(segment);
    for (const [point, val, type] of [[x1, baseValue, "base"], [x2, option.mean, "mean"]]) {
      const marker = html("span", null, "delta-point " + type);
      const label = html("span", signed(whole, val), "delta-value " + type);
      marker.style.left = label.style.left = point + "%";
      lane.append(marker, label);
    }
    grid.append(html("span", labels[index + 1]), lane);
  });
  const legend = html("div", html("span", "原單點試算"), "delta-legend");
  legend.append(html("span", "模擬平均"));
  grid.append(legend);
}

function buildMonteCarlo() {
  const costs = [
    ["原單點成本差","baseline"], ["模擬平均成本差","mean"],
    ["成本標準差","std",whole],["P05 成本差","p05"],["P50 成本差","p50"],["P95 成本差","p95"],
    ["CVaR95","cvar"],["成本低於原規劃的比例","saving",percent],
  ];
  const deterministic = run.baseline[0].at(-1).slice(1);
  const cases = run.main.map((result,i) => ({...result, baseline:deterministic[i]}));
  get("mc-cost").append(makeTable(["成本差（億元）",...labels], metricRows(costs,cases), "metric-table",[1,6]));
  const power = [
    ["出現夜尖峰缺口的樣本比例","deficit",percent],
    ["假設核三單機不可用時的缺口樣本比例","deficit_n1",percent],
    ["單機不可用時的平均缺口（GW）","average_gap",decimal],
    ["企業可購綠電平均潛在減量（TWh）","average_green",decimal],
  ];
  get("mc-power").append(makeTable(["供電與綠電",...labels],metricRows(power,run.main),"metric-table",[1]));
  get("night-note").textContent = "比例反映示例壓力樣本。未投運樣本保留既定電源。沿用 2029 年原固定壓力條件，核三兩機可用時仍差 " + decimal.format(Math.abs(run.years_2029.best)) + " GW。";
  const extra = get("mc-more");
  extra.append(
    makeTable(["相關性壓力測試",...labels],metricRows(costs.filter(x => ["mean","cvar","saving"].includes(x[1])),run.correlated),"metric-table"),
    html("p","延誤、初投與年費同向，年限及利用率反向。共同高斯因子設定的潛在相關絕對值為 0.50。","caption"),
    makeTable(["共同樣本數",...labels],Object.entries(run.convergence).map(([n, row])=>[whole.format(Number(n)),...row.map(costCell)]),"metric-table"),
    html("p","最後一表顯示各樣本數下的平均成本差（億元）。","caption"),
  );
}

const state={selected:null, risk:"cvar", night:run.night_min, green:run.green_max, candidates:[]};
const chartNames={cvar:"CVaR95（億元）",std:"成本標準差（億元）",average_gap:"單機不可用時的平均缺口（GW）"};

function candidateName(p) {
  if (!p.restart) return "維持既定規劃";
  const gas = p.gas ? "少建 " + whole.format(p.gas) + " GW 燃氣" : "保留燃氣";
  const green = p.green_share ? "少建 " + percent.format(p.green_share) + " 風光" : "保留風光";
  return gas + "、" + green;
}

function scale(values) {
  const min=Math.min(...values);
  const max=Math.max(...values);
  const span=Math.max(max-min,0.01);
  const target=span/5;
  const power=10**Math.floor(Math.log10(target));
  const step=[1,2,2.5,5,10].find(n => n*power >= target)*power;
  const lo=Math.floor((min-span*0.035)/step)*step;
  const hi=Math.ceil((max+span*0.035)/step)*step;
  const ticks=Array.from({length:Math.round((hi-lo)/step)+1},(_,i)=>lo+i*step);
  return {ticks,to:value=>(value-lo)/(hi-lo)*100};
}

function drawScatter() {
  const plot = get("plot");
  plot.replaceChildren();
  const x = scale(state.candidates.map(p=>p[state.risk]));
  const y = scale(state.candidates.map(p=>p.mean));
  function ticks(axis, key, display) {
    for (const value of axis.ticks) {
      const direction = key === "x" ? "left" : "bottom";
      const guide=html("span",null,"guide "+key);
      const tick=html("span",display.format(value),"tick "+key);
      guide.style[direction] = tick.style[direction] = axis.to(value)+"%";
      plot.append(guide,tick);
    }
  }
  ticks(x,"x",state.risk === "average_gap" ? decimal : whole);
  ticks(y,"y",whole);
  for (const p of state.candidates) {
    const className=p.front?"front":p.pass?"pass":"";
    const dot=html("button",null,"point "+className);
    dot.type="button";
    dot.style.left=x.to(p[state.risk])+"%";
    dot.style.bottom=y.to(p.mean)+"%";
    dot.dataset.id=p.id;
    const name=p.id+" "+candidateName(p);
    dot.title=name;
    dot.setAttribute("aria-label",name);
    dot.addEventListener("click",()=>selectPortfolio(p.id));
    plot.append(dot);
  }
  get("axis-x").textContent=chartNames[state.risk];
}

function selectPortfolio(id) {
  state.selected=id;
  showPortfolio();
  for (const button of get("plot").querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(button.dataset.id===id));
  }
  for (const row of get("portfolio-table").querySelectorAll("tbody tr")) {
    row.classList.toggle("selected",row.querySelector("button").dataset.id===id);
  }
}

function showPortfolio() {
  const p=state.candidates.find(x=>x.id===state.selected);
  const target=get("point-detail");
  target.replaceChildren();
  if(!p) return;
  const status=p.front?"通過門檻並位於前緣":p.pass?"通過門檻":"未通過門檻";
  target.append(html("p",p.id+"　"+status),html("h3",(p.restart?"重啟核三，":"")+candidateName(p)));
  const details=html("dl");
  for(const [key,value] of [
    ["平均成本差",signed(whole,p.mean)+" 億元"],["CVaR95",signed(whole,p.cvar)+" 億元"],
    ["基準單機餘裕",signed(decimal,p.nominal_n1)+" GW"],
    ["基準綠電減量",decimal.format(p.nominal_green)+" TWh"],
    ["單機不可用時的缺口樣本比例",percent.format(p.deficit_n1)],
  ]){
    const pair=html("div",html("dt",key));
    pair.append(html("dd",value));
    details.append(pair);
  }
  target.append(details);
}

function portfolioTable() {
  const target=get("portfolio-table");
  const rows=state.candidates.map((p,i)=>{
    const button=html("button",p.id,"point-id");
    button.type="button";
    button.dataset.id=p.id;
    button.setAttribute("aria-label","查看 "+p.id+" "+candidateName(p));
    button.addEventListener("click",()=>selectPortfolio(p.id));
    return [
      button,p.restart?"是":"否",decimal.format(p.gas),percent.format(p.green_share),
      costCell(p.mean),whole.format(p.std),costCell(p.cvar),decimal.format(p.average_gap),
      signed(decimal,p.nominal_n1),decimal.format(p.nominal_green),p.front?"前緣":p.pass?"通過":"未通過",
      run.cvar_all[i]?"前緣":"—",
    ];
  });
  target.replaceChildren(makeTable(["組合","重啟核三","少建燃氣 GW","少建風光","平均成本 億元","標準差 億元","CVaR95 億元","平均缺口 GW","基準單機餘裕 GW","基準綠電減量 TWh","門檻結果","全組合 CVaR 前緣"],rows,"portfolio-table"));
}

function updateFrontier(useDefaultPoint = false) {
  if (!get("night").validity.valid || !get("green").validity.valid) {
    get("front-status").textContent="請填寫兩個數值。綠電減量上限須大於或等於零。";
    return;
  }
  state.night=get("night").valueAsNumber;
  state.green=get("green").valueAsNumber;
  state.risk=get("risk").value;
  const measure=state.risk==="std"?"std":"cvar";
  state.candidates=run.portfolios.map(p=>({...p,pass:p.nominal_n1>=state.night&&p.nominal_green<=state.green}));
  const passed=state.candidates.filter(p=>p.pass);
  for (const p of state.candidates) {
    p.front=p.pass && !passed.some(q=>q.mean<=p.mean && q[measure]<=p[measure] && (q.mean<p.mean||q[measure]<p[measure]));
  }
  const edge=state.candidates.filter(p=>p.front);
  get("front-status").textContent=passed.length ?
    state.candidates.length+" 個組合中，"+passed.length+" 個通過，"+edge.length+" 個位於前緣。" :
    "目前沒有組合同時通過兩個門檻。";
  const id=useDefaultPoint||!state.selected ? (edge[0]??passed[0]??state.candidates[0]).id : state.selected;
  drawScatter();
  portfolioTable();
  selectPortfolio(id);
}

function initializeFrontier() {
  const reset=()=>{
    get("night").value=run.night_min.toFixed(2);
    get("green").value=run.green_max.toFixed(2);
    get("risk").value="cvar";
    updateFrontier(true);
  };
  get("night").addEventListener("input",()=>updateFrontier(true));
  get("green").addEventListener("input",()=>updateFrontier(true));
  get("risk").addEventListener("change",()=>updateFrontier());
  get("reset").addEventListener("click",reset);
  reset();
}

function buildSobol() {
  const output=Number(get("sobol-target").value);
  const rows=run.assumptions.map((entry,index)=>({
    label:entry[1],s1:run.sobol_first[index][output],st:run.sobol_total[index][output],half:run.sobol_half[index][output],
  })).sort((a,b)=>b.st-a.st);
  get("sobol-table").replaceChildren(makeTable(
    ["不確定參數","總效應 ST","一階 S1","ST 誤差半寬"],
    rows.map(row=>{
      const bar=html("span",html("i"),"sobol-meter");
      bar.firstElementChild.style.width=Math.min(100,100*row.st)+"%";
      bar.setAttribute("aria-hidden","true");
      const cell=html("span",bar);
      cell.append(percentExact.format(row.st));
      return [row.label,cell,percentExact.format(row.s1),"± "+percentExact.format(row.half)];
    }),"sobol-table",[0,1,2],
  ));
  get("sobol-note").textContent="獨立 Jansen 估計，"+run.sobol_repeats+" 組各 "+whole.format(run.sobol_size)+" 對 A／B 樣本。誤差半寬為抽樣估值的 95% 區間。有限抽樣可使接近零的一階估值略為負值。";
}

function buildBaseline() {
  const titles=["投資及系統成本","2035 年度電量、燃料與排放","夜尖峰壓力情境（GW）","燃氣變動成本敏感度"];
  run.baseline.forEach((block,index)=>{
    const isMoney=(i)=>index===0||index===3&&i<2;
    const rows=block.map(([title,...values],i)=>[title,...values.map(v=>isMoney(i)&&typeof v==="number"?costCell(v):fmt(decimal,v))]);
    get("base-results").append(makeTable([titles[index],...labels],rows,"metric-table",index===0?[2,6]:[]));
  });
  const notes=html("ul",null,"notes");
  for(const line of run.baseline_notes) if(line) notes.append(html("li",line));
  get("base-results").append(notes);
  get("annual-table").append(makeTable(run.annual[0].map(x=>x.replaceAll("\n"," ")),
    run.annual.slice(1).map(row=>row.map((v,i)=>fmt(i===0?whole:i===1?fine:decimal,v))),"annual-table"));
}

function buildAssumptions() {
  const rows=run.assumptions.map(([,label,kind,values,unit,notes])=>{
    if(kind==="bernoulli")return [label,"伯努利",percent.format(values[0])+" 未能投運",notes];
    if(kind==="categorical"){
      const [levels,weights]=values;
      return [label,"離散",levels.map((n,i)=>n+"（"+whole.format(weights[i]*100)+"%）").join("、"),notes];
    }
    const style=unit==="%"?percent:decimal;
    return [label,"三角",values.map(style.format).join("／"),notes];
  });
  get("risk-assumptions").append(
    makeTable(["輸入","分布","數值與權重","依據"],rows,"assumption-table"),
    html("p","三角分布依序為下界、峰值與上界。蒙地卡羅種子 "+run.mc_seed+"，Sobol 種子 "+run.sobol_seed+"。","caption"),
  );
  const percentage = new Set([
    "實質折現率","有效利用率","夜間淨尖峰係數","核電替代燃氣發電比例","燃氣發電淨效率（低熱值）",
    "原定燃氣運轉利用率","燃氣夜尖峰出力係數","燃氣資本支出可避免比例","每批光電與風電取消比例",
    "風光資本支出可避免比例","年衰減","維運費占原始造價／年","設備更新費占原始造價",
    "期末復原占原始造價","白天時點出力係數","示意夜間出力係數","少建風光原可供合規採購的比例","額外需求",
  ]);
  const regular=run.baseline_assumptions.map(([section, name, value, notes])=>[
    section,name,percentage.has(name)?fmt(percentExact,value):fmt(fine,value),notes,
  ]);
  get("base-assumptions").append(makeTable(["類別","項目","數值","來源與口徑"],regular,"assumption-table"));
}

buildHero();
buildMonteCarlo();
initializeFrontier();
get("sobol-target").addEventListener("change",buildSobol);
buildSobol();
buildBaseline();
buildAssumptions();
