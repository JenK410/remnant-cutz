require('dotenv').config();
const { Pool } = require('pg');
const crypto = require('node:crypto');
const readline = require('node:readline/promises');
const { stdin: input, stdout: output } = require('node:process');

async function main(){
  if(!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL before creating the owner account.');
  const rl=readline.createInterface({input,output});
  const name=(await rl.question('Owner display name (default June): ')).trim()||'June';
  const email=(await rl.question('Owner email: ')).trim().toLowerCase();
  const password=(await rl.question('Password (16+ characters): '));rl.close();
  if(!/^\S+@\S+\.\S+$/.test(email))throw new Error('Enter a valid email.');
  if(password.length<16)throw new Error('Use a password with at least 16 characters.');
  const salt=crypto.randomBytes(16),hash=await new Promise((resolve,reject)=>crypto.scrypt(password,salt,64,(e,k)=>e?reject(e):resolve(k)));
  const pool=new Pool({connectionString:process.env.DATABASE_URL});
  try{await pool.query('INSERT INTO owner_profiles(name,email,password_hash) VALUES($1,$2,$3) ON CONFLICT(email) DO UPDATE SET name=EXCLUDED.name,password_hash=EXCLUDED.password_hash',[name,email,`${salt.toString('hex')}:${hash.toString('hex')}`]);await pool.query('UPDATE notification_settings SET owner_email=$1 WHERE id=1',[email]);console.log(`Owner account ready for ${email}.`)}finally{await pool.end()}
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
