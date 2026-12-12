const { token, secret } = require('../lib/auth');
module.exports = (req, res) => {
  if (!secret()) return res.status(500).json({ ok: false, error: 'APP_PASSWORD is not set in Vercel environment variables.' });
  const { password } = req.body || {};
  if (String(password || '') !== secret()) return res.status(401).json({ ok: false, error: 'Wrong password' });
  res.setHeader('Set-Cookie', `auth=${token()}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=31536000`);
  res.status(200).json({ ok: true });
};
