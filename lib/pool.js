const { Pool } = require('pg');
let pool;
module.exports = function getPool() {
  if (!pool) {
    const cs = process.env.DATABASE_URL || process.env.POSTGRES_URL;
    if (!cs) throw new Error('DATABASE_URL is not set. Connect a Postgres database in Vercel → Storage.');
    pool = new Pool({ connectionString: cs, ssl: /localhost|127\.0\.0\.1/.test(cs) ? false : { rejectUnauthorized: false }, max: 3 });
  }
  return pool;
};
