/* Sessão compartilhada dos módulos MP e PGM. Apenas chave publicável. */
(() => {
  'use strict';
  const cfg=window.PGM_EXP_CONFIG, key='pgm_session_v5', choice='pgm_remembered_user';
  let pending=null;
  const read=(s)=>{try{return JSON.parse(s.getItem(key)||'null')}catch{return null}};
  const record=()=>read(sessionStorage)||read(localStorage);
  const clear=()=>{for(const s of [sessionStorage,localStorage])for(const k of [key,'pgm_token','pgm_auth','pgm_nome','pgm_user'])s.removeItem(k);};
  function save(d,remember,username){if(!d.access_token||!d.refresh_token)throw Error('Sessão incompleta.');const r={access_token:d.access_token,refresh_token:d.refresh_token,expires_at:Math.floor(Date.now()/1000)+(Number(d.expires_in)||3600),remember,username};(remember?localStorage:sessionStorage).setItem(key,JSON.stringify(r));(remember?sessionStorage:localStorage).removeItem(key);if(remember)localStorage.setItem(choice,username);else localStorage.removeItem(choice);return r;}
  async function exchange(grant,body){const res=await fetch(cfg.supabaseUrl+'/auth/v1/token?grant_type='+grant,{method:'POST',headers:{apikey:cfg.publishableKey,'Content-Type':'application/json'},body:JSON.stringify(body)});const d=await res.json();if(!res.ok){const e=Error(d.msg||d.message||d.error_description||'Falha de autenticação.');e.status=res.status;throw e;}return d;}
  async function refresh(){const run=async()=>{const r=record();if(!r)return null;if(r.expires_at>Date.now()/1000+90)return r.access_token;try{const d=await exchange('refresh_token',{refresh_token:r.refresh_token});if(record()?.refresh_token!==r.refresh_token)return record()?.access_token||null;return save(d,r.remember,r.username).access_token;}catch(e){if([400,401,403].includes(e.status)&&record()?.refresh_token===r.refresh_token){clear();return null;}throw e;}};return navigator.locks?navigator.locks.request('pgm-auth-refresh',run):run();}
  async function token(){if(!pending)pending=refresh().finally(()=>pending=null);return pending;}
  async function user(){const t=await token();if(!t)return null;const res=await fetch(cfg.supabaseUrl+'/auth/v1/user',{headers:{apikey:cfg.publishableKey,Authorization:'Bearer '+t}});if([401,403].includes(res.status)){clear();return null;}if(!res.ok)throw Error('Não foi possível verificar a sessão.');return res.json();}
  function loginUrl(){const next=location.pathname.split('/').pop()+location.search;return './index.html?next='+encodeURIComponent(next);}
  async function request(url,options={}){const t=await token();if(!t){location.replace(loginUrl());throw Error('Sessão encerrada. Entre novamente.');}const headers=new Headers(options.headers||{});headers.set('Authorization','Bearer '+t);return fetch(url,{...options,headers});}
  async function login(username,password,remember){const d=await exchange('password',{email:username+'@pgmburiticupu.ma.gov.br',password});save(d,remember,username);return d.user;}
  async function logout(){const r=record();clear();localStorage.removeItem(choice);try{if(r)await fetch(cfg.supabaseUrl+'/auth/v1/logout?scope=local',{method:'POST',headers:{apikey:cfg.publishableKey,Authorization:'Bearer '+r.access_token}});}finally{location.replace('./index.html');}}
  window.PGMAuth={login,logout,user,token,request,loginUrl,remembered:()=>localStorage.getItem(choice)||'',hasSession:()=>!!record()};
  window.addEventListener('storage',e=>{if(e.key===key&&e.newValue===null&&!record()&&/\/(oficios|expedidos)\.html$/.test(location.pathname))location.replace('./index.html');});
})();
