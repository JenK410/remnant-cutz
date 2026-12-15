require('dotenv').config();
const { Pool } = require('pg');
const crypto = require('node:crypto');
const readline = require('node:readline/promises');
const { stdin: input, stdout: output } = require('node:process');

async function main(){
  if(!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL before creating the owner account.');
  const rl=readline.createInterface({input,output});
  const name=(await rl.question('Owner display name (default June): ')).trim()||'June';
  const email=((await rl.question('Owner email (default Remnantcutz@gmail.com): ')).trim()||'Remnantcutz@gmail.com').toLowerCase();
  rl.close();
  if(!/^\S+@\S+\.\S+$/.test(email))throw new Error('Enter a valid email.');
  const pool=new Pool({connectionString:process.env.DATABASE_URL});
  try{
    const setupToken=crypto.randomBytes(32).toString('base64url');
    const existing=await pool.query('SELECT id,email FROM owner_profiles ORDER BY id LIMIT 1');
    if(existing.rowCount){
      await pool.query("UPDATE owner_profiles SET name=$1,email=$2,password_hash=NULL,setup_token_hash=$3,setup_token_expires_at=now()+interval '24 hours' WHERE id=$4",[name,email,crypto.createHash('sha256').update(setupToken).digest('hex'),existing.rows[0].id]);
    } else {
      await pool.query("INSERT INTO owner_profiles(name,email,password_hash,setup_token_hash,setup_token_expires_at) VALUES($1,$2,NULL,$3,now()+interval '24 hours')",[name,email,crypto.createHash('sha256').update(setupToken).digest('hex')]);
    }
    await pool.query('UPDATE notification_settings SET owner_email=$1 WHERE id=1',[email]);
    const origin=(process.env.APP_ORIGIN||'http://localhost:3000').replace(/\/$/,'');
    console.log(`Owner account ready for ${email}. Share this one-time password setup link with the owner:`);
    console.log(`${origin}/owner?setup=${setupToken}`);
  }finally{await pool.end()}
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
