const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const test = require('node:test');
const read = file => fs.readFileSync(file,'utf8').replaceAll('\r','');
const html = read('oficios.html');
const code = html.split('<script>').at(-1).split('</script>')[0];

test('Formulário e operações de Expedidos iguais aos de produção', () => {
  new vm.Script(code);
  const form = s => s.split('<section id="app"')[1].split('</dialog>')[0];
  assert.equal(form(html),form(read('expedidos.html')));
  for (const line of read('expedidos.js').split('\n')) {
    if (/^async function (init|saveOficio|closeAndSave|documents|validatePdf|uploadPdf|storage|api)\(/.test(line))
      assert.ok(code.includes(line),line.slice(0,40));
  }
  assert.doesNotMatch(html,/testRead|somente leitura|unusedCloseAndSave/i);
});

function fixture() {
  const calls = [], nodes = {};
  const get = id => nodes[id] ??= {close(){},style:{},value:'',files:[],classList:{add(){},remove(){}},
    querySelector(){},scrollIntoView(){},addEventListener(){},reportValidity:()=>true};
  get('form').elements = get('uploadForm').elements = new Proxy({}, {get:(_,k)=>get(k)});
  get('prazo_opcao').forEach=()=>{};
  const ctx = vm.createContext({
    document:{querySelector:()=>null,getElementById:get,querySelectorAll:()=>[],addEventListener(){}},
    window:{addEventListener(){},PGM_EXP_CONFIG:{supabaseUrl:'https://mock.invalid'}},
    localStorage:{getItem:()=>''}, location:{search:''}, URLSearchParams, crypto,
    confirm:()=>true, setTimeout:(fn,n)=>{if(n===380)fn()}, setInterval(){},
    PGMAuth:{user:async()=>({}),request:async(url,opt={})=>{
      calls.push([url,opt]);
      return {ok:true,json:async()=>url.includes('/rpc/')?false:[{id:'1'}]};
    }}
  });
  const run = s => vm.runInContext(s,ctx);
  run(code.split('function startExp(root)')[0]);
  run('registrarNoSheets=rcNums=renderNums=mpDisplay=()=>{}');
  const exp = code.split('function startExp(root){')[1].split("  $('demoBtn').hidden=true")[0];
  ctx.root = {getElementById:get};
  run(exp.slice(0,exp.lastIndexOf('if(offline)'))+'\nrender=documents=()=>{}');
  return {calls,run,get};
}

test('Acesso negado interrompe a carga',async()=>{
  const {run,calls,get}=fixture();
  await run('init()');
  assert.match(get('gateMsg').textContent,/não autorizado/);
  assert.equal(calls.length,1);
});

test('Prazos, cadastro, edição e anexo PDF',async()=>{
  const {run,calls,get}=fixture();
  assert.equal(run("deadline('2026-12-11',1,'uteis')"),'2026-12-14');
  assert.equal(run("deadline('2026-12-11',1,'corridos')"),'2026-12-12');
  get('prazo').value='5';
  for(const numero of ['01','02']){
    get('numero').value=numero;
    await run('saveOficio(true)');
  }
  assert.deepEqual(calls.map(c=>c[1].method),['POST',undefined,'PATCH',undefined]);
  await assert.rejects(run("validatePdf({name:'x.txt'},'Resposta')"),/PDF/);
  await run("uploadPdf({id:'1'},{name:'x.pdf',size:6,slice:()=>({text:async()=>'%PDF-'})},'Resposta')");
  assert.match(calls.at(-2)[0],/storage\/v1\/object/);
  assert.ok(calls.at(-2)[0].endsWith(JSON.parse(calls.at(-1)[1].body).objeto));
});

test('Resposta, numerações e arquivamento restrito ao mesmo SIMP',async()=>{
  const {run,calls}=fixture();
  await run("marcarOf('a',{style:{}})");
  await run("tgNum('b',1,false,'num2')");
  await run("tgNum('c',2,true,'num3')");
  run("mpHistory=[{id:'a',key:'X'},{id:'d',key:'X',respondido:true},{id:'e',key:'Y'},{id:'f',key:'X',arch:true}];mpRead=async()=>mpHistory");
  await run("archiveSimp('a')");
  assert.deepEqual(calls.map(c=>JSON.parse(c[1].body)),[
    {action:'update',pageId:'a'},{action:'markUsed',pageId:'b'},{action:'unmarkUsed',pageId:'c'},
    ...['a','d'].map(pageId=>({action:'updateStatus',pageId,statusFluxo:'Arquivado'}))
  ]);
});

test('Alternar abas reutiliza Expedidos e preserva a rolagem',()=>{
  const {run,get}=fixture();
  get('exp-template').content={cloneNode:()=>({})};
  let mounts=0;
  get('tab-expedidos').attachShadow=()=>{mounts++;return {append(){}}};
  run(`
    let active='oficios', pos=0, resumes=0;
    document.querySelector=()=>({dataset:{tab:active}});
    window.scrollY=140;
    window.scrollTo=(_,y)=>pos=y;
    function requestAnimationFrame(fn){fn()}
    function startExp(host){host.resume=()=>resumes++}
    function go(tab){switchTab(tab,{classList:{add(){active=tab}}})}
    go('expedidos');
  `);
  assert.equal(get('tab-oficios').style.display,'none');
  assert.equal(get('tab-expedidos').style.display,'');
  run("window.scrollY=55;go('oficios')");
  assert.equal(run('pos'),140);
  run("go('expedidos')");
  assert.equal(run('pos'),55);
  assert.equal(mounts,1);
  assert.equal(run('resumes'),1);
});

test('Trocas no mesmo quadro preservam a posição de cada aba',()=>{
  const {run,get}=fixture();
  run(`
    let active='oficios', frames=[];
    document.querySelector=()=>({dataset:{tab:active}});
    window.scrollY=300;
    window.scrollTo=(_,y)=>window.scrollY=y;
    function requestAnimationFrame(fn){frames.push(fn)}
    function go(tab){switchTab(tab,{classList:{add(){active=tab}}})}
    num2Rows=[{}];num3Rows=[{}];
    savedPosition.set('numeros',90);
    savedPosition.set('pareceres',45);
    go('numeros');go('pareceres');go('numeros');
    frames.forEach(fn=>fn());
  `);
  assert.equal(run('window.scrollY'),90);
  assert.equal(run("savedPosition.get('pareceres')"),45);
  assert.equal(get('tab-numeros').style.display,'');
  assert.equal(get('tab-pareceres').style.display,'none');
});

test('Cada numeração admite uma carga por vez e nova tentativa após erro',async()=>{
  const {run}=fixture();
  await run(`
    let consultas=0;
    PGMAuth.request=async()=>{consultas++;throw Error('offline')};
    const of=()=>loadNums(D2,'num2','n2','error-box-2');
    Promise.all([of(),loadNums(D3,'num3','n3','error-box-3'),of()]);
  `);
  assert.equal(run('consultas'),2);
  await run('of()');
  assert.equal(run('consultas'),3);
});
