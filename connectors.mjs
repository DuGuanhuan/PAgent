import { auth } from '@modelcontextprotocol/sdk/client/auth.js';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clean, requireThat } from './domain.mjs';

const database = process.env.HABITAT_DB || fileURLToPath(new URL('./data/habitat-demo.sqlite', import.meta.url));
const path = database + '.connectors.json';
const notionMcp = 'https://mcp.notion.com/mcp';
const notionMetadata = new URL('https://mcp.notion.com/.well-known/oauth-protected-resource/mcp');
const gmailClient = {
  clientId: process.env.HABITAT_GMAIL_CLIENT_ID,
  clientSecret: process.env.HABITAT_GMAIL_CLIENT_SECRET
};
const gmailManaged = Boolean(gmailClient.clientId && gmailClient.clientSecret);
const gmailScope = 'https://www.googleapis.com/auth/gmail.metadata';
const authorizations = new Map();
const pendingChecks = new Set();
let memory = [];

function read() {
  if (database === ':memory:') return memory;
  try { return JSON.parse(readFileSync(path, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

function mutate(update) {
  const records = read();
  const result = update(records);
  if (database === ':memory:') memory = records;
  else {
    mkdirSync(dirname(path), { recursive:true });
    const temporary = path + '.' + randomUUID();
    try {
      writeFileSync(temporary, JSON.stringify(records), { mode:0o600, flag:'wx' });
      renameSync(temporary,path);
    } finally {
      rmSync(temporary,{ force:true });
    }
  }
  return result;
}
if (database !== ':memory:') {
  try { chmodSync(path, 0o600); } catch (error) { if (error.code !== 'ENOENT') throw error; }
}

export function listConnectors() {
  return read().map(({ id,type,mode,name,endpoint,status,account,checkedAt,error,tools }) =>
    ({ id,type,mode,name,endpoint,status,account,checkedAt,error,tools }));
}

export function connectorState() {
  const records = read();
  return { connectors:listConnectors(), quick:{ gmail:gmailManaged || records.some(item => item.type === 'gmail') } };
}

function mcpEndpoint(input) {
  let address;
  try { address = new URL(clean(input,1200)); } catch { requireThat(false, '请输入完整的 MCP 地址'); }
  const loopback = ['localhost','127.0.0.1','[::1]'].includes(address.hostname);
  requireThat(address.protocol === 'https:' || (loopback && address.protocol === 'http:'), 'MCP 地址需要 HTTPS，本机服务可以使用 HTTP');
  requireThat(!address.username && !address.password && !address.hash && !address.search, '请把凭据填入令牌字段，MCP 地址不能带登录信息、查询参数或片段');
  return address.href;
}

function credential(value, name) {
  const result = clean(value, 5000);
  requireThat(!/[^\x21-\x7e]/.test(result), name + ' 格式不正确');
  return result;
}

function save(body) {
  const type = body.type;
  requireThat(['notion','gmail','mcp'].includes(type), '不支持该连接器');
  const name = clean(body.name,72);
  requireThat(name, '请填写连接名称');
  return mutate(records => {
    const previous = records.find(item => item.id === body.id);
    requireThat(!body.id || previous?.type === type, '连接不存在');
    const config = { id:previous?.id || randomUUID(), type, name, status:'saved', revision:randomUUID() };
    if (type === 'notion') {
      config.token = credential(body.token,'集成令牌') || previous?.token;
      requireThat(config.token, '请填写 Notion 集成令牌');
    } else if (type === 'gmail') {
      config.clientId = credential(body.clientId,'Client ID') || previous?.clientId;
      config.clientSecret = credential(body.clientSecret,'Client Secret') || previous?.clientSecret;
      requireThat(config.clientId && config.clientSecret, '请填写 Google OAuth Client ID 和 Client Secret');
      if (previous?.clientId === config.clientId && previous?.clientSecret === config.clientSecret) config.refreshToken = previous.refreshToken;
    } else {
      config.endpoint = mcpEndpoint(body.endpoint);
      const token = credential(body.token,'Bearer Token');
      config.token = body.clearToken === true ? '' : token || (previous?.endpoint === config.endpoint ? previous.token : '');
    }
    if (previous) records[records.indexOf(previous)] = config;
    else records.unshift(config);
    return config.id;
  });
}

function find(id) {
  const record = read().find(item => item.id === id);
  requireThat(record, '连接不存在');
  return record;
}

function updateCheck(record, fields) {
  mutate(records => {
    const item = records.find(item => item.id === record.id && item.revision === record.revision);
    if (item) Object.assign(item, fields, { checkedAt:new Date().toISOString() });
  });
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, { ...options, redirect:'error', signal:AbortSignal.timeout(8000) });
  if (!response.ok) {
    const detail = [400,401,403].includes(response.status) ? '凭据、服务配置或授权范围有误' : '服务暂时不可用';
    throw new Error(detail + '（HTTP ' + response.status + '）');
  }
  return response.json();
}
const bearer = token => ({ Authorization:'Bearer ' + token });

async function googleTokens(record, fields) {
  const form = new URLSearchParams({ client_id:record.clientId, client_secret:record.clientSecret, ...fields });
  const tokens = await requestJson('https://oauth2.googleapis.com/token', { method:'POST', body:form });
  if (typeof tokens.access_token !== 'string' || !tokens.access_token) throw new Error('Google 未返回访问令牌');
  return tokens;
}

async function gmailProfile(token) {
  const result = await requestJson('https://gmail.googleapis.com/gmail/v1/users/me/profile', { headers:bearer(token) });
  if (!result.emailAddress) throw new Error('Google 未返回 Gmail 账号');
  return clean(result.emailAddress,160);
}

async function mcpTools(record) {
  const [{ Client }, { StreamableHTTPClientTransport }] = await Promise.all([
    import('@modelcontextprotocol/sdk/client/index.js'),
    import('@modelcontextprotocol/sdk/client/streamableHttp.js')
  ]);
  const client = new Client({ name:'Habitat', version:'0.1.0' });
  const deadline = AbortSignal.timeout(8000);
  const transport = new StreamableHTTPClientTransport(new URL(record.endpoint), {
    requestInit:{ headers:record.token ? bearer(record.token) : {} },
    fetch:(url, options) => fetch(url, { ...options, redirect:'error',
      signal:options?.signal ? AbortSignal.any([options.signal,deadline]) : deadline })
  });
  try {
    await client.connect(transport, { timeout:8000 });
    if (!client.getServerCapabilities()?.tools) return { account:clean(client.getServerVersion()?.name,100), tools:[] };
    const result = await client.listTools(undefined,{ timeout:8000 });
    const tools = result.tools.slice(0,50).map(tool => clean(tool.name,120)).filter(Boolean);
    return { account:clean(client.getServerVersion()?.name,100), tools };
  } finally {
    if (transport.sessionId) await transport.terminateSession().catch(() => {});
    await client.close();
  }
}

function notionProvider(entry) {
  return {
    redirectUrl:entry.callback,
    clientMetadata:{
      client_name:'Habitat', redirect_uris:[entry.callback], token_endpoint_auth_method:'none',
      grant_types:['authorization_code','refresh_token'], response_types:['code']
    },
    state:() => entry.state,
    clientInformation:() => entry.client,
    saveClientInformation:client => { entry.client = client; },
    tokens:() => entry.tokens,
    saveTokens:tokens => { entry.tokens = tokens; },
    redirectToAuthorization(url) {
      if (url.origin !== new URL(notionMcp).origin) throw new Error('Invalid Notion authorization origin');
      entry.authorizationUrl = url.href;
    },
    saveCodeVerifier:verifier => { entry.verifier = verifier; },
    codeVerifier:() => entry.verifier,
    discoveryState:() => entry.discovery,
    saveDiscoveryState:discovery => { entry.discovery = discovery; }
  };
}

async function notionAuth(entry, code) {
  const timeout = AbortSignal.timeout(15_000);
  return auth(notionProvider(entry), {
    serverUrl:notionMcp, resourceMetadataUrl:notionMetadata, authorizationCode:code,
    fetchFn(url, options) {
      if (new URL(url).origin !== new URL(notionMcp).origin) throw new Error('Invalid Notion request origin');
      return fetch(url, { ...options, redirect:'error', signal:timeout });
    }
  });
}

async function refreshNotion(record) {
  const entry = { ...record.oauth };
  if (entry.tokens.refresh_token) {
    if (await notionAuth(entry) !== 'AUTHORIZED') throw new Error('Notion 授权已过期，请重新连接。');
  }
  const details = await mcpTools({ endpoint:notionMcp, token:entry.tokens.access_token });
  return { ...details, oauth:entry };
}

function authorizationEntry(provider,origin,record) {
  const time = Date.now();
  for (const [state,item] of authorizations) {
    if (item.expires <= time || (record && item.id === record.id)) authorizations.delete(state);
  }
  return {
    state:randomBytes(24).toString('base64url'), provider, id:record?.id, revision:record?.revision,
    callback:origin + '/api/connectors/' + provider + '/callback', expires:time+600_000
  };
}

async function startNotion(origin, record) {
  const entry = authorizationEntry('notion',origin,record);
  if (record?.oauth?.callback === entry.callback) entry.client = record.oauth.client;
  try {
    await notionAuth(entry);
    if (!entry.authorizationUrl) throw new Error('Missing authorization URL');
  } catch {
    requireThat(false,'暂时无法打开 Notion 授权，请稍后重试。');
  }
  authorizations.set(entry.state,entry);
  return entry.authorizationUrl;
}

async function test(record) {
  requireThat(!pendingChecks.has(record.id), '正在测试这个连接');
  pendingChecks.add(record.id);
  try {
    let details;
    if (record.type === 'notion' && record.mode === 'oauth') {
      details = await refreshNotion(record);
    } else if (record.type === 'notion') {
      const result = await requestJson('https://api.notion.com/v1/users/me', {
        headers:{ ...bearer(record.token), 'Notion-Version':'2026-12-01' }
      });
      if (!result.id || result.object !== 'user') throw new Error('Notion 未返回有效的账号信息');
      details = { account:clean(result.bot?.workspace_name || result.name || 'Notion 集成',100) };
    } else if (record.type === 'gmail') {
      if (!record.refreshToken) throw new Error('请先完成 Google 授权');
      const tokens = await googleTokens(record, { grant_type:'refresh_token', refresh_token:record.refreshToken });
      details = { account:await gmailProfile(tokens.access_token), refreshToken:tokens.refresh_token || record.refreshToken };
    } else {
      const result = await mcpTools(record);
      details = result;
    }
    updateCheck(record, { ...details, status:'connected', error:undefined });
  } catch (error) {
    const message = record.type === 'mcp' ? 'MCP 握手或工具列表读取失败，请检查地址、访问令牌和传输类型。'
      : /^(凭据、|服务暂时|请先|Google 未|Notion 未|Notion 授权)/.test(error.message) ? error.message : '无法连接服务，请稍后重试。';
    updateCheck(record, { status:'error', error:message });
  } finally {
    pendingChecks.delete(record.id);
  }
}

function startGmail(record, origin, appClient) {
  const entry = authorizationEntry('google',origin,record);
  if (appClient) entry.appClient = appClient;
  entry.verifier = randomBytes(32).toString('base64url');
  authorizations.set(entry.state,entry);
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id:(record || appClient).clientId, redirect_uri:entry.callback, response_type:'code', scope:gmailScope,
    state:entry.state, access_type:'offline', prompt:'consent select_account',
    code_challenge:createHash('sha256').update(entry.verifier).digest('base64url'), code_challenge_method:'S256'
  });
  return url.href;
}

function completeConnection(record, fields) {
  if (record) updateCheck(record, { ...fields, status:'connected', error:undefined });
  else mutate(records => records.unshift({ ...fields, id:randomUUID(), revision:randomUUID(),
    status:'connected', checkedAt:new Date().toISOString() }));
}

export async function finishAuthorization(url, origin) {
  const token = url.searchParams.get('state');
  const entry = authorizations.get(token);
  if (!entry || entry.expires < Date.now() || entry.callback !== origin + url.pathname) return 'expired';
  authorizations.delete(token);
  const record = entry.id && read().find(item => item.id === entry.id && item.revision === entry.revision);
  if (entry.id && !record) return 'expired';
  const code = url.searchParams.get('code');
  if (!code || url.searchParams.has('error')) return 'cancelled';
  try {
    if (entry.provider === 'notion') {
      if (await notionAuth(entry,code) !== 'AUTHORIZED' || !entry.tokens?.access_token) throw new Error('Notion rejected authorization');
      const details = await mcpTools({ endpoint:notionMcp, token:entry.tokens.access_token });
      const { client, tokens, callback, discovery } = entry;
      completeConnection(record,{ ...details, type:'notion', mode:'oauth', name:record?.name || 'Notion',
        oauth:{ client,tokens,callback,discovery } });
    } else {
      const client = record || entry.appClient;
      const tokens = await googleTokens(client, {
        grant_type:'authorization_code', code, redirect_uri:entry.callback, code_verifier:entry.verifier
      });
      if (!tokens.refresh_token && !record?.refreshToken) throw new Error('Google did not grant offline access');
      const account = await gmailProfile(tokens.access_token);
      completeConnection(record,{ type:'gmail', mode:'oauth', name:record?.name || 'Gmail', clientId:client.clientId,
        clientSecret:client.clientSecret, account, refreshToken:tokens.refresh_token || record.refreshToken });
    }
  } catch {
    // A failed reconnect keeps the previous valid credential, if there is one.
    return 'failed';
  }
  return 'connected';
}

export async function connectorAction(body, origin) {
  if (body.action === 'save') return { id:save(body), ...connectorState() };
  if (body.action === 'connect') {
    if (body.type === 'notion') return { authorizationUrl:await startNotion(origin) };
    requireThat(body.type === 'gmail', '该服务需要手动配置');
    if (gmailManaged) return { authorizationUrl:startGmail(null,origin,gmailClient) };
    const saved = read().find(item => item.type === 'gmail');
    requireThat(saved, '此实例尚未配置 Gmail 授权');
    return { authorizationUrl:startGmail(saved,origin) };
  }
  const record = find(body.id);
  if (body.action === 'test') await test(record);
  else if (body.action === 'authorize') {
    if (record.type === 'notion' && record.mode === 'oauth') return { authorizationUrl:await startNotion(origin,record) };
    requireThat(record.type === 'gmail', '该连接不能跳转授权');
    return { authorizationUrl:startGmail(record,origin) };
  }
  else if (body.action === 'disconnect') {
    mutate(records => records.splice(records.findIndex(item => item.id === record.id),1));
    for (const [state,item] of authorizations) if (item.id === record.id) authorizations.delete(state);
  } else requireThat(false, '未知的连接器操作');
  return connectorState();
}
