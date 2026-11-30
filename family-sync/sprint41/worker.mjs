// Production candidate. Dedicated D1 binding; all data routes disabled until explicit activation.
const HOST = 'franka-family-sync.wisniajoker90.workers.dev';
const ORIGIN = 'https://wisniajoker90.github.io';
const VERSION = 'family-sync-production-2';
const PROFILE_LIMIT = 12;
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const AVATARS = ['🦊','⚽','🐯','🦁','🐼','🦄','🚀','🌟','🐸','🐨'];
const liveDevice = 'EXISTS(SELECT 1 FROM devices WHERE id=? AND revoked_at IS NULL)';
const learning = "json_extract(p.snapshot_json,'$.data.kind')='learning-v1'";
const liveProfile = 'NOT EXISTS(SELECT 1 FROM profile_admin a WHERE a.profile_id=profiles.id AND a.archived_at IS NOT NULL)';
async function ensureAdmin(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS profile_admin (
    profile_id TEXT PRIMARY KEY REFERENCES profiles(id), avatar TEXT,
    archived_at INTEGER, version INTEGER NOT NULL DEFAULT 0,
    generation INTEGER NOT NULL DEFAULT 0
  )`).run();
}
const LIMIT = 1024 * 1024;
const FAMILY = 'family-production'; // One family per TEST instance; setup cannot overwrite it.
class HttpError extends Error { constructor(status, code) { super(code); this.status = status; } }
const fail = (status, code) => { throw new HttpError(status, code); };
const json = (value, status = 200) => Response.json(value, {status});
const random = (size = 32) => Array.from(crypto.getRandomValues(new Uint8Array(size)), b => b.toString(16).padStart(2, '0')).join('');
const hash = async text => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), b => b.toString(16).padStart(2, '0')).join('');
async function equalSecret(a, b) {
  const x = await hash(a), y = await hash(b); let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}
function label(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 80 || /[\u0000-\u001f]/.test(value)) fail(400, 'invalid_name');
  return value.trim();
}
function snapshot(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.schema !== 1 || !value.data || typeof value.data !== 'object' || Array.isArray(value.data)) fail(400, 'invalid_snapshot');
  const result = JSON.stringify(value);
  if (new TextEncoder().encode(result).length > LIMIT - 2048) fail(413, 'snapshot_too_large');
  return result;
}
async function body(request) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json') fail(415, 'json_required');
  if (Number(request.headers.get('Content-Length')) > LIMIT) fail(413, 'request_too_large');
  if (!request.body) fail(400, 'body_required');
  const reader = request.body.getReader(), parts = []; let size = 0;
  while (true) {
    const part = await reader.read(); if (part.done) break;
    size += part.value.length;
    if (size > LIMIT) { await reader.cancel(); fail(413, 'request_too_large'); }
    parts.push(part.value);
  }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.length; }
  try { const value = JSON.parse(new TextDecoder().decode(bytes)); if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'invalid_json'); return value; }
  catch { fail(400, 'invalid_json'); }
}
const statement = (db, sql, ...values) => db.prepare(sql).bind(...values);
async function authenticated(request, db) {
  const token = request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (!token) fail(401, 'unauthorized');
  const device = await statement(db, 'SELECT id,family_id,name,role FROM devices WHERE token_hash=? AND revoked_at IS NULL', await hash(token)).first();
  if (!device) fail(401, 'unauthorized');
  await statement(db, 'UPDATE devices SET last_seen_at=? WHERE id=?', Date.now(), device.id).run();
  return device;
}
const parent = device => { if (device.role !== 'parent') fail(403, 'parent_required'); };
async function route(request, env) {
  const url = new URL(request.url), path = url.pathname, method = request.method;
  if (url.hostname !== HOST) fail(403, 'host_not_allowed');
  const origin = request.headers.get('Origin');
  if (origin && origin !== ORIGIN) fail(403, 'origin_not_allowed');
  if (method === 'OPTIONS') return new Response(null, {status: 204});
  const db = env.DB;
  if (!db) fail(503, 'database_unavailable');
  if (path === '/health' && method === 'GET') {
    const check = await db.prepare('SELECT 1 AS connected').first();
    const tables = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('families','devices','profiles','pairing_codes')").all();
    const ready = check?.connected === 1 && tables.results.length === 4 && typeof env.FAMILY_SETUP_KEY === 'string' && env.FAMILY_SETUP_KEY.length >= 32;
    return json({service: 'franka-family-sync', version: VERSION, database: check?.connected === 1 ? 'ok' : 'error', tablesReady: tables.results.length === 4, setupConfigured: typeof env.FAMILY_SETUP_KEY === 'string' && env.FAMILY_SETUP_KEY.length >= 32, backendReady: ready, syncEnabled: env.SYNC_ENABLED === 'true', retrySafePairing: true, learningProfiles: true, versionHistory: true, multiProfiles: ready}, ready ? 200 : 503);
  }
  if (env.SYNC_ENABLED !== 'true') fail(503, 'sync_disabled');
  if (path === '/v1/setup' && method === 'POST') {
    if (typeof env.FAMILY_SETUP_KEY !== 'string' || env.FAMILY_SETUP_KEY.length < 32) fail(503, 'setup_unavailable');
    const key = request.headers.get('X-Family-Setup-Key') || '';
    if (key.length > 512 || !await equalSecret(key, env.FAMILY_SETUP_KEY)) fail(401, 'unauthorized');
    const input = await body(request), name = label(input.deviceName), profileName = label(input.profileName);
    // Initial snapshot must be an explicit choice by the parent; never derived from another device.
    const data = snapshot(input.snapshot), token = random(), id = crypto.randomUUID(), profileId = crypto.randomUUID(), now = Date.now();
    if (await statement(db, 'SELECT id FROM families WHERE id=?', FAMILY).first()) fail(409, 'family_already_exists');
    try {
      await db.batch([
        statement(db, 'INSERT INTO families(id,created_at) VALUES(?,?)', FAMILY, now),
        statement(db, "INSERT INTO devices(id,family_id,name,role,token_hash,created_at,last_seen_at) VALUES(?,?,?,'parent',?,?,?)", id, FAMILY, name, await hash(token), now, now),
        statement(db, 'INSERT INTO profiles(id,family_id,name,revision,snapshot_json,updated_at,updated_by_device_id) VALUES(?,?,?,1,?,?,?)', profileId, FAMILY, profileName, data, now, id)
      ]);
    } catch (error) {
      if (await statement(db, 'SELECT id FROM families WHERE id=?', FAMILY).first()) fail(409, 'family_already_exists');
      throw error;
    }
    return json({deviceId: id, familyId: FAMILY, profileId, token, revision: 1}, 201);
  }
  if (path === '/v1/recover-parent' && method === 'POST') {
    if (typeof env.FAMILY_SETUP_KEY !== 'string' || env.FAMILY_SETUP_KEY.length < 32) fail(503, 'setup_unavailable');
    const key = request.headers.get('X-Family-Setup-Key') || '';
    if (key.length > 512 || !await equalSecret(key, env.FAMILY_SETUP_KEY)) fail(401, 'unauthorized');
    const input = await body(request), name = label(input.deviceName);
    // Client persists this random credential BEFORE sending, so a lost response is retryable.
    if (!/^[a-f0-9]{64}$/.test(input.token || '') || !/^[a-f0-9-]{36}$/.test(input.deviceId || '')) fail(400, 'invalid_recovery');
    const tokenHash = await hash(input.token), id = input.deviceId;
    const prior = await statement(db, 'SELECT family_id,role,token_hash,revoked_at FROM devices WHERE id=?', id).first();
    if (prior) {
      if (prior.family_id !== FAMILY || prior.role !== 'parent' || prior.token_hash !== tokenHash || prior.revoked_at !== null) fail(409, 'recovery_expired');
      return json({deviceId: id, token: input.token});
    }
    if (!await statement(db, 'SELECT id FROM families WHERE id=?', FAMILY).first()) fail(404, 'family_not_found');
    const now = Date.now();
    await db.batch([
      statement(db, "UPDATE devices SET revoked_at=? WHERE family_id=? AND role='parent' AND revoked_at IS NULL", now, FAMILY),
      statement(db, 'DELETE FROM pairing_codes WHERE family_id=?', FAMILY),
      statement(db, "INSERT INTO devices(id,family_id,name,role,token_hash,created_at,last_seen_at) VALUES(?,?,?,'parent',?,?,?)", id, FAMILY, name, tokenHash, now, now)
    ]);
    // Profiles and learner devices are untouched. Old parent tokens and pairing codes stop working.
    return json({deviceId: id, token: input.token}, 201);
  }
  if (path === '/v1/join' && method === 'POST') {
    const input = await body(request), name = label(input.deviceName);
    if (typeof input.code !== 'string' || !/^[a-f0-9]{32}$/.test(input.code)) fail(400, 'invalid_pairing_code');
    const retrySafe = input.deviceId !== undefined || input.token !== undefined;
    if (retrySafe && (!/^[a-f0-9-]{36}$/.test(input.deviceId || '') || !/^[a-f0-9]{64}$/.test(input.token || ''))) fail(400, 'invalid_join_attempt');
    const codeHash = await hash(input.code), now = Date.now(), id = retrySafe ? input.deviceId : crypto.randomUUID(), token = retrySafe ? input.token : random();
    const tokenHash = await hash(token);
    async function previousAttempt() {
      const row = await statement(db, 'SELECT family_id,role,token_hash,revoked_at FROM devices WHERE id=?', id).first();
      if (!row) return false;
      // Possession of the persisted random credential permits retry after the code was consumed/expired.
      // It never revives a revoked device or converts a parent to a learner.
      if (row.family_id !== FAMILY || row.role !== 'learner' || row.token_hash !== tokenHash || row.revoked_at !== null) fail(401, 'unauthorized');
      return true;
    }
    if (retrySafe && await previousAttempt()) return json({deviceId: id, token});
    let results;
    try { results = await db.batch([
      statement(db, `INSERT INTO devices(id,family_id,name,role,token_hash,created_at,last_seen_at)
        SELECT ?,p.family_id,?,'learner',?,?,? FROM pairing_codes p JOIN devices d ON d.id=p.created_by_device_id
        WHERE p.code_hash=? AND p.used_at IS NULL AND p.expires_at>? AND d.revoked_at IS NULL AND d.role='parent'`, id, name, tokenHash, now, now, codeHash, now),
      statement(db, 'UPDATE pairing_codes SET used_at=? WHERE code_hash=? AND used_at IS NULL AND EXISTS(SELECT 1 FROM devices WHERE id=?)', now, codeHash, id)
    ]); } catch (error) {
      if (retrySafe && await previousAttempt()) return json({deviceId: id, token});
      throw error;
    }
    if (results[0].meta.changes !== 1) {
      if (retrySafe && await previousAttempt()) return json({deviceId: id, token});
      fail(410, 'pairing_code_invalid_or_expired');
    }
    return json({deviceId: id, token}, 201);
  }
  const device = await authenticated(request, db);
  const learningId = '00000000-0000-4000-8000-000000000037';
  async function ensureHistory() {
    await db.prepare(`CREATE TABLE IF NOT EXISTS profile_versions (
      profile_id TEXT NOT NULL REFERENCES profiles(id), revision INTEGER NOT NULL,
      snapshot_json TEXT NOT NULL, saved_at INTEGER NOT NULL, saved_by_device_id TEXT,
      PRIMARY KEY(profile_id,revision))`).run();
  }
  if (path === '/v1/learning' && method === 'POST') {
    parent(device);
    const input = await body(request), name = label(input.name), data = snapshot(input.snapshot);
    if(input.snapshot.data.kind !== 'learning-v1' || !input.snapshot.data.records || Array.isArray(input.snapshot.data.records)) fail(400,'invalid_learning_profile');
    await ensureHistory();
    const now = Date.now();
    await statement(db, `INSERT OR IGNORE INTO profiles(id,family_id,name,revision,snapshot_json,updated_at,updated_by_device_id)
      SELECT ?,?,?,1,?,?,? WHERE EXISTS(SELECT 1 FROM devices WHERE id=? AND revoked_at IS NULL AND role='parent')`, learningId, device.family_id, name, data, now, device.id, device.id).run();
    const row = await statement(db,'SELECT id,revision FROM profiles WHERE id=? AND family_id=?',learningId,device.family_id).first();
    if(!row) fail(401,'unauthorized');
    return json({profileId:row.id,revision:row.revision});
  }
  if (path.startsWith('/v1/learning-profiles') || path.startsWith('/v1/profiles')) await ensureAdmin(db);
  if (path === '/v1/learning-profiles' && method === 'GET') {
    const rows = await statement(db,`SELECT p.id,p.name,a.avatar,a.archived_at,COALESCE(a.version,0) version,COALESCE(a.generation,0) generation
      FROM profiles p LEFT JOIN profile_admin a ON a.profile_id=p.id WHERE p.family_id=? AND ${learning}
      AND (?=1 OR a.archived_at IS NULL) ORDER BY p.updated_at,p.id`,device.family_id,device.role==='parent'?1:0).all();
    return json({profiles:rows.results});
  }
  if (path === '/v1/learning-profiles' && method === 'POST') {
    parent(device);
    const input=await body(request),name=label(input.name),data=snapshot(input.snapshot),id=input.id;
    if(!UUID.test(id||'')||id===learningId||input.snapshot.data.kind!=='learning-v1'||input.snapshot.data.originId!==id||
      !input.snapshot.data.records||typeof input.snapshot.data.records!=='object'||Array.isArray(input.snapshot.data.records)||
      !Array.isArray(input.snapshot.data.applied)||input.snapshot.data.applied.length)fail(400,'invalid_learning_profile');
    const avatar=AVATARS.includes(input.avatar)?input.avatar:'🦊';
    const prior=()=>statement(db,`SELECT p.id,p.revision,p.snapshot_json FROM profiles p WHERE p.id=? AND p.family_id=? AND ${learning}`,id,device.family_id).first();
    const results=await db.batch([
      statement(db,`INSERT OR IGNORE INTO profiles(id,family_id,name,revision,snapshot_json,updated_at,updated_by_device_id)
        SELECT ?,?,?,1,?,?,? WHERE ${liveDevice}
        AND (SELECT count(*) FROM profiles p WHERE p.family_id=? AND ${learning}) < ?`,
        id,device.family_id,name,data,Date.now(),device.id,device.id,device.family_id,PROFILE_LIMIT),
      statement(db,`INSERT OR IGNORE INTO profile_admin(profile_id,avatar) SELECT ?,? WHERE changes()=1
        AND EXISTS(SELECT 1 FROM profiles WHERE id=? AND family_id=?)`,id,avatar,id,device.family_id)
    ]);
    const row=await prior();
    if(!row)fail(409,'profile_limit_or_id_conflict');
    if(JSON.parse(row.snapshot_json).data.originId!==id)fail(409,'profile_id_conflict');
    return json({profileId:row.id,revision:row.revision},results[0].meta.changes===1?201:200);
  }
  const admin = path.match(/^\/v1\/learning-profiles\/([a-f0-9-]{36})$/);
  if(admin && method==='POST'){
    parent(device);
    const input=await body(request),id=admin[1],operation=input.operation;
    const row=await statement(db,`SELECT p.id,p.name,a.avatar,a.archived_at,COALESCE(a.version,0) version,
      COALESCE(a.generation,0) generation FROM profiles p LEFT JOIN profile_admin a ON a.profile_id=p.id
      WHERE p.id=? AND p.family_id=? AND ${learning}`,id,device.family_id).first();
    if(!row)fail(404,'profile_not_found');
    if(input.version!==row.version)fail(409,'metadata_conflict');
    if(!['edit','archive','restore'].includes(operation))fail(400,'invalid_operation');
    if(operation==='archive'&&row.archived_at!==null||operation==='restore'&&row.archived_at===null)fail(409,'metadata_conflict');
    const name=operation==='edit'?label(input.name):row.name;
    const avatar=operation==='edit'&&AVATARS.includes(input.avatar)?input.avatar:row.avatar;
    const archived=operation==='archive'?Date.now():operation==='restore'?null:row.archived_at;
    const generation=row.generation+(operation==='edit'?0:1);
    const results=await db.batch([
      statement(db,`INSERT INTO profile_admin(profile_id,avatar,archived_at,version,generation)
        SELECT ?,?,?,?,? WHERE ${liveDevice}
        ON CONFLICT(profile_id) DO UPDATE SET avatar=excluded.avatar,archived_at=excluded.archived_at,
        version=excluded.version,generation=excluded.generation WHERE version=?`,
        id,avatar,archived,row.version+1,generation,device.id,row.version),
      statement(db,'UPDATE profiles SET name=? WHERE id=? AND family_id=? AND changes()=1',name,id,device.family_id)
    ]);
    if(results[0].meta.changes!==1)fail(409,'metadata_conflict');
    return json({id,name,avatar,archived_at:archived,generation,version:row.version+1});
  }
  const versions = path.match(/^\/v1\/profiles\/([a-f0-9-]{36})\/history(?:\/(\d+))?$/);
  if(versions && method === 'GET') {
    parent(device);
    const own = await statement(db,'SELECT id FROM profiles WHERE id=? AND family_id=?',versions[1],device.family_id).first();
    if(!own) fail(404,'profile_not_found');
    await ensureHistory();
    if(versions[2]) {
      const row = await statement(db,'SELECT revision,snapshot_json,saved_at FROM profile_versions WHERE profile_id=? AND revision=?',versions[1],Number(versions[2])).first();
      if(!row) fail(404,'version_not_found');
      return json({revision:row.revision,savedAt:row.saved_at,snapshot:JSON.parse(row.snapshot_json)});
    }
    const rows = await statement(db,'SELECT revision,saved_at FROM profile_versions WHERE profile_id=? ORDER BY revision DESC LIMIT 50',versions[1]).all();
    return json({versions:rows.results});
  }
  if (path === '/v1/me' && method === 'GET') return json({device});
  if (path === '/v1/pairing' && method === 'POST') {
    parent(device); const now = Date.now(), code = random(16), expiresAt = now + 10 * 60 * 1000;
    await db.batch([
      statement(db, 'DELETE FROM pairing_codes WHERE family_id=? AND (used_at IS NOT NULL OR expires_at<=? OR created_by_device_id=?)', device.family_id, now, device.id),
      statement(db, 'INSERT INTO pairing_codes(code_hash,family_id,created_by_device_id,created_at,expires_at) VALUES(?,?,?,?,?)', await hash(code), device.family_id, device.id, now, expiresAt)
    ]);
    return json({code, expiresAt}, 201);
  }
  if (path === '/v1/devices' && method === 'GET') {
    parent(device);
    const rows = await statement(db, 'SELECT id,name,role,created_at,last_seen_at,revoked_at FROM devices WHERE family_id=? ORDER BY created_at', device.family_id).all();
    return json({devices: rows.results});
  }
  const revoke = path.match(/^\/v1\/devices\/([a-f0-9-]{36})\/revoke$/);
  if (revoke && method === 'POST') {
    parent(device); if (revoke[1] === device.id) fail(409, 'cannot_revoke_current_parent');
    const result = await statement(db, "UPDATE devices SET revoked_at=? WHERE id=? AND family_id=? AND role='learner' AND revoked_at IS NULL", Date.now(), revoke[1], device.family_id).run();
    if (!result.meta.changes) fail(404, 'device_not_found');
    return json({revoked: true});
  }
  if (path === '/v1/profiles' && method === 'GET') {
    const rows = await statement(db, 'SELECT id,name,revision,updated_at FROM profiles WHERE family_id=? AND '+liveProfile, device.family_id).all();
    return json({profiles: rows.results});
  }
  const profile = path.match(/^\/v1\/profiles\/([a-f0-9-]{36})$/);
  if (profile && method === 'GET') {
    const row = await statement(db,`SELECT p.id,p.name,p.revision,p.snapshot_json,p.updated_at,a.avatar,a.archived_at,
      COALESCE(a.generation,0) generation,COALESCE(a.version,0) metadataVersion FROM profiles p LEFT JOIN profile_admin a ON a.profile_id=p.id
      WHERE p.id=? AND p.family_id=?`,profile[1],device.family_id).first();
    if (!row) fail(404, 'profile_not_found');
    if(row.archived_at!==null)fail(410,'profile_archived');
    const {snapshot_json,archived_at,...metadata}=row;return json({...metadata,snapshot:JSON.parse(snapshot_json)});
  }
  if (profile && method === 'PUT') {
    const input = await body(request);
    if (!Number.isSafeInteger(input.baseRevision) || input.baseRevision < 1) fail(400, 'invalid_revision');
    const generation=input.generation??0;
    if(!Number.isSafeInteger(generation)||generation<0)fail(400,'invalid_generation');
    const data = snapshot(input.snapshot), now = Date.now();
    const currentRow=await statement(db,`SELECT p.snapshot_json,a.archived_at,COALESCE(a.generation,0) generation
      FROM profiles p LEFT JOIN profile_admin a ON a.profile_id=p.id WHERE p.id=? AND p.family_id=?`,profile[1],device.family_id).first();
    if(!currentRow)fail(404,'profile_not_found');
    if(currentRow.archived_at!==null)fail(410,'profile_archived');
    if(currentRow.generation!==generation)fail(412,'profile_generation_changed');
    const previous=JSON.parse(currentRow.snapshot_json);
    if(previous.data.kind==='learning-v1'&&(input.snapshot.data.kind!=='learning-v1'||
       previous.data.originId!==input.snapshot.data.originId))fail(400,'invalid_profile_identity');
    const writable=`${liveProfile} AND COALESCE((SELECT generation FROM profile_admin WHERE profile_id=profiles.id),0)=?`;
    await ensureHistory();
    // Saving the previous version and replacing it are one transaction. A failed backup prevents the write.
    const results = await db.batch([
      statement(db, `INSERT OR IGNORE INTO profile_versions(profile_id,revision,snapshot_json,saved_at,saved_by_device_id)
        SELECT id,revision,snapshot_json,?,? FROM profiles WHERE id=? AND family_id=? AND revision=?
        AND ${writable} AND ${liveDevice}`, now, device.id, profile[1], device.family_id, input.baseRevision, generation, device.id),
      statement(db, `UPDATE profiles SET snapshot_json=?,revision=revision+1,updated_at=?,updated_by_device_id=?
      WHERE id=? AND family_id=? AND revision=? AND ${writable} AND ${liveDevice}`, data, now, device.id, profile[1], device.family_id, input.baseRevision, generation, device.id)
    ]);
    const result = results[1];
    if (result.meta.changes !== 1) {
      const current = await statement(db,`SELECT p.revision,a.archived_at,COALESCE(a.generation,0) generation
        FROM profiles p LEFT JOIN profile_admin a ON a.profile_id=p.id WHERE p.id=? AND p.family_id=?`,profile[1],device.family_id).first();
      if (!current) fail(404, 'profile_not_found');
      if(current.archived_at!==null)fail(410,'profile_archived');
      if(current.generation!==generation)fail(412,'profile_generation_changed');
      return json({error: 'revision_conflict', revision: current.revision}, 409);
    }
    return json({revision: input.baseRevision + 1, updatedAt: now});
  }
  fail(404, 'not_found');
}
export default {
  async fetch(request, env) {
    let response;
    try { response = await route(request, env); }
    catch (error) { response = json({error: error instanceof HttpError ? error.message : 'service_unavailable'}, error instanceof HttpError ? error.status : 503); }
    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'no-store'); headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Vary', 'Origin'); headers.set('Referrer-Policy', 'no-referrer');
    if (request.headers.get('Origin') === ORIGIN) {
      headers.set('Access-Control-Allow-Origin', ORIGIN);
      headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
      headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Family-Setup-Key');
    }
    return new Response(response.body, {status: response.status, headers});
  }
};
