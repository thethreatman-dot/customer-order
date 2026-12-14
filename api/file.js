const getPool = require('../lib/pool');
const { authed } = require('../lib/auth');
module.exports = async (req, res) => {
  if (!authed(req)) return res.status(401).send('Login required');
  const r = await getPool().query('select mime, name, data from "Files" where id = $1', [String(req.query.id || '')]);
  if (!r.rows.length) return res.status(404).send('Not found');
  const f = r.rows[0];
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'self'");
  res.setHeader('Content-Type', /^(image\/(png|jpeg|webp)|application\/pdf)$/.test(f.mime) ? f.mime : 'application/octet-stream');
  res.setHeader('Content-Disposition', 'inline; filename="' + String(f.name).replace(/[^ -~]|["\\]/g, '') + '"');
  res.setHeader('Cache-Control', 'private, no-store');
  res.status(200).send(f.data);
};
