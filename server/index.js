'use strict';
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Pool } = require('pg');
const { rateLimit } = require('express-rate-limit');

const required = ['DATABASE_URL', 'ADMIN_PASSWORD', 'JWT_SECRET', 'MOMO_RECEIVER_NUMBER'];
for (const key of required) if (!process.env[key]) { console.error(`Variable manquante: ${key}`); process.exit(1); }
if (process.env.ADMIN_PASSWORD.length < 12) { console.error('ADMIN_PASSWORD doit contenir au moins 12 caractères.'); process.exit(1); }
if (process.env.JWT_SECRET.length < 32) { console.error('JWT_SECRET doit contenir au moins 32 caractères aléatoires.'); process.exit(1); }

const app = express();
const port = Number(process.env.PORT || 3000);
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: false } });
let scenes = null;
if (process.env.PAID_SCENES_JSON) {
  try {
    scenes = JSON.parse(process.env.PAID_SCENES_JSON);
    if (!scenes || typeof scenes !== 'object' || Array.isArray(scenes) || Object.keys(scenes).length === 0) {
      throw new Error('PAID_SCENES_JSON doit contenir un objet de scènes non vide.');
    }
  } catch (error) {
    console.error(`PAID_SCENES_JSON invalide: ${error.message}`);
    process.exit(1);
  }
}
const adminPasswordHash = process.env.ADMIN_PASSWORD_HASH || bcrypt.hashSync(process.env.ADMIN_PASSWORD, 12);
app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '20kb' }));
app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: 'draft-7', legacyHeaders: false });
const paymentLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false });
const playerReadLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 60, standardHeaders: 'draft-7', legacyHeaders: false });
const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v);
const clean = (v, max=120) => String(v || '').trim().replace(/[<>\u0000-\u001f]/g, '').slice(0,max);

async function initDb() {
  await pool.query(`CREATE TABLE IF NOT EXISTS payment_requests (
    id UUID PRIMARY KEY,
    player_id UUID NOT NULL,
    amount INTEGER NOT NULL CHECK (amount = 500),
    currency TEXT NOT NULL DEFAULT 'XAF',
    reference TEXT NOT NULL,
    player_token_hash TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_at TIMESTAMPTZ,
    reviewer_note TEXT
  )`);
  await pool.query('ALTER TABLE payment_requests ADD COLUMN IF NOT EXISTS player_token_hash TEXT');
  await pool.query('CREATE UNIQUE INDEX IF NOT EXISTS payment_reference_unique ON payment_requests (LOWER(reference))');
  await pool.query('CREATE INDEX IF NOT EXISTS payment_player_idx ON payment_requests (player_id, created_at DESC)');
  await pool.query("CREATE UNIQUE INDEX IF NOT EXISTS payment_one_pending_per_player ON payment_requests (player_id) WHERE status='pending'");
}
function requireAdmin(req,res,next){
  const token=(req.headers.authorization||'').replace(/^Bearer\s+/i,'');
  try { const payload=jwt.verify(token,process.env.JWT_SECRET); if(payload.role!=='admin') throw new Error('role'); req.admin=true; next(); }
  catch { return res.status(401).json({error:'Session administrateur invalide. Reconnecte-toi.'}); }
}

app.get('/api/public-config', (_req,res) => res.json({ momoNumber: clean(process.env.MOMO_RECEIVER_NUMBER || '', 40), paidContentAvailable: Boolean(scenes) }));
app.post('/api/payments', paymentLimiter, async (req,res) => {
  const playerId=clean(req.body.playerId,50), reference=clean(req.body.reference,100), playerToken=clean(req.body.playerToken,100);
  if(!uuid(playerId)) return res.status(400).json({error:'Identifiant joueur invalide.'});
  if(!/^[a-f0-9]{64}$/i.test(playerToken)) return res.status(400).json({error:'Jeton joueur invalide. Recharge la partie.'});
  if(reference.length<5) return res.status(400).json({error:'Référence de transaction trop courte.'});
  try {
    const prior=await pool.query("SELECT status FROM payment_requests WHERE player_id=$1 AND status='pending' ORDER BY created_at DESC LIMIT 1",[playerId]);
    if(prior.rowCount) return res.status(409).json({error:'Une demande est déjà en attente pour ce joueur.'});
    const id=crypto.randomUUID();
    const tokenHash=crypto.createHash('sha256').update(playerToken).digest('hex');
    await pool.query('INSERT INTO payment_requests(id,player_id,amount,reference,player_token_hash) VALUES($1,$2,500,$3,$4)',[id,playerId,reference,tokenHash]);
    return res.status(201).json({ok:true,status:'pending'});
  } catch(e) {
    if(e.code==='23505' && e.constraint==='payment_one_pending_per_player') return res.status(409).json({error:'Une demande est déjà en attente pour ce joueur.'});
    if(e.code==='23505') return res.status(409).json({error:'Cette référence de transaction a déjà été utilisée.'});
    console.error(e); return res.status(500).json({error:'Impossible d’enregistrer la demande.'});
  }
});
app.post('/api/payments/status', playerReadLimiter, async (req,res) => {
  const playerId=clean(req.body.playerId,50), playerToken=clean(req.body.playerToken,100);
  if(!uuid(playerId)||!/^[a-f0-9]{64}$/i.test(playerToken)) return res.status(400).json({error:'Identifiants joueur invalides.'});
  const tokenHash=crypto.createHash('sha256').update(playerToken).digest('hex');
  const r=await pool.query('SELECT status FROM payment_requests WHERE player_id=$1 AND player_token_hash=$2 ORDER BY created_at DESC LIMIT 1',[playerId,tokenHash]);
  return res.json({status:r.rowCount?r.rows[0].status:'none'});
});
app.post('/api/story', playerReadLimiter, async (req,res) => {
  if(!scenes) return res.status(503).json({error:'La suite de l’histoire sera bientôt disponible.'});
  const playerId=clean(req.body.playerId,50), playerToken=clean(req.body.playerToken,100);
  if(!uuid(playerId)||!/^[a-f0-9]{64}$/i.test(playerToken)) return res.status(400).json({error:'Identifiants joueur invalides.'});
  const tokenHash=crypto.createHash('sha256').update(playerToken).digest('hex');
  const r=await pool.query("SELECT id FROM payment_requests WHERE player_id=$1 AND player_token_hash=$2 AND status='approved' ORDER BY reviewed_at DESC LIMIT 1",[playerId,tokenHash]);
  if(!r.rowCount) return res.status(403).json({error:'La suite de l’histoire est verrouillée. Paiement non confirmé.'});
  return res.json({scenes});
});

app.post('/api/admin/login', loginLimiter, async (req,res) => {
  const password=String(req.body.password||'');
  const ok=await bcrypt.compare(password, adminPasswordHash);
  if(!ok) return res.status(401).json({error:'Mot de passe incorrect.'});
  const token=jwt.sign({role:'admin'},process.env.JWT_SECRET,{expiresIn:'4h'});
  return res.json({token,expiresIn:14400});
});
app.get('/api/admin/payments', requireAdmin, async (_req,res) => {
  const r=await pool.query('SELECT id,player_id,amount,currency,reference,status,created_at FROM payment_requests ORDER BY CASE WHEN status=\'pending\' THEN 0 ELSE 1 END, created_at DESC LIMIT 200');
  res.json({payments:r.rows});
});
app.post('/api/admin/payments/:id/review', requireAdmin, async (req,res) => {
  const id=clean(req.params.id,50), status=clean(req.body.status,20), note=clean(req.body.note,250);
  if(!uuid(id)||!['approved','rejected'].includes(status)) return res.status(400).json({error:'Action invalide.'});
  const r=await pool.query("UPDATE payment_requests SET status=$1, reviewed_at=NOW(), reviewer_note=$2 WHERE id=$3 AND status='pending' RETURNING id,status",[status,note,id]);
  if(!r.rowCount) return res.status(409).json({error:'Demande introuvable ou déjà traitée.'});
  res.json({ok:true,status});
});
app.get('/admin', (_req,res) => res.sendFile(path.join(__dirname,'..','public','admin.html')));
app.get('/health', (_req,res)=>res.json({ok:true}));

initDb().then(()=>app.listen(port,()=>console.log(`LES ÉCHOS DU NÉANT serveur prêt sur ${port}`))).catch(e=>{console.error('Échec initialisation PostgreSQL',e);process.exit(1)});

