const crypto = require('crypto');
const secret = () => process.env.APP_PASSWORD || '';
const token = () => crypto.createHmac('sha256', secret()).update('customer-orders-v1').digest('hex');
function authed(req) {
  if (!secret()) return false;
  const m = /(?:^|;\s*)auth=([a-f0-9]+)/.exec(req.headers.cookie || '');
  const a = Buffer.from(m ? m[1] : ''), b = Buffer.from(token());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
module.exports = { authed, token, secret };
