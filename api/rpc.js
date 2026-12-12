const getPool = require('../lib/pool');
const { execute, ensureSchema } = require('../lib/code');
const { authed, secret } = require('../lib/auth');
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });
  if (!secret()) return res.status(500).json({ ok: false, error: 'APP_PASSWORD is not set in Vercel environment variables.' });
  if (!authed(req)) return res.status(401).json({ ok: false, error: 'Login required' });
  try {
    const pool = getPool();
    await ensureSchema(pool);
    const { name, args } = req.body || {};
    const result = await execute(pool, String(name), Array.isArray(args) ? args : []);
    res.status(200).json({ ok: true, result });
  } catch (e) {
    res.status(200).json({ ok: false, error: e.message || String(e) });
  }
};
