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
  const password=(await rl.question('New password (16+ characters; leave blank to keep existing): '));rl.close();
  if(!/^\S+@\S+\.\S+$/.test(email))throw new Error('Enter a valid email.');
  if(password && password.length<16)throw new Error('Use a password with at least 16 characters.');
  const pool=new Pool({connectionString:process.env.DATABASE_URL});
  try{
    const existing=await pool.query('SELECT id,email FROM owner_profiles ORDER BY id LIMIT 1');
    if(existing.rowCount){
      if(password){const salt=crypto.randomBytes(16),hash=await new Promise((resolve,reject)=>crypto.scrypt(password,salt,64,(e,k)=>e?reject(e):resolve(k)));await pool.query('UPDATE owner_profiles SET name=$1,email=$2,password_hash=$3 WHERE id=$4',[name,email,`${salt.toString('hex')}:${hash.toString('hex')}`,existing.rows[0].id])}
      else await pool.query('UPDATE owner_profiles SET name=$1,email=$2 WHERE id=$3',[name,email,existing.rows[0].id]);
    } else {
      if(!password)throw new Error('No owner account exists yet. Set a password of at least 16 characters to create it.');
      const salt=crypto.randomBytes(16),hash=await new Promise((resolve,reject)=>crypto.scrypt(password,salt,64,(e,k)=>e?reject(e):resolve(k)));
      await pool.query('INSERT INTO owner_profiles(name,email,password_hash) VALUES($1,$2,$3)',[name,email,`${salt.toString('hex')}:${hash.toString('hex')}`]);
    }
    await pool.query('UPDATE notification_settings SET owner_email=$1 WHERE id=1',[email]);
    console.log(`Owner account ready for ${email}.`)
  }finally{await pool.end()}
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
