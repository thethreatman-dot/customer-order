const getPool = require('../lib/pool');
const { authed } = require('../lib/auth');
module.exports = async (req, res) => {
  if (!authed(req)) return res.status(401).send('Login required');
  const r = await getPool().query('select mime, name, data from "Files" where id = $1', [String(req.query.id || '')]);
  if (!r.rows.length) return res.status(404).send('Not found');
  const f = r.rows[0];
  res.setHeader('Content-Type', f.mime || 'application/octet-stream');
  res.setHeader('Content-Disposition', 'inline; filename="' + String(f.name).replace(/"/g, '') + '"');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.status(200).send(f.data);
};
