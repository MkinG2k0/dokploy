// Run with PGLITE_MODULE pointing to the installed @electric-sql/pglite module.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const dir=path.resolve('apps/dokploy/drizzle');
const db=new PGlite();
const journal=JSON.parse(await fs.readFile(path.join(dir,'meta/_journal.json'),'utf8'));
let applied=0;
try {
 for(const row of journal.entries){const statements=await fs.readFile(path.join(dir,row.tag+'.sql'),'utf8');try { await db.exec(statements);applied++; } catch(e){throw new Error(`Migration ${row.tag} failed after ${applied} successful migrations: ${e.message}`);}}
 console.log(`Applied ${applied} migrations on an empty PostgreSQL-compatible database`);
 const tables=await db.query("select table_name from information_schema.tables where table_schema='public' and table_name in ('payment','subscription','aeza_onboarding_provision') order by table_name");
 assert.equal(tables.rows.length,3);
 const migration=await fs.readFile(path.join(dir,'0229_deploybox_features.sql'),'utf8');await db.exec(migration);console.log('Migration 0229 reapplied successfully (idempotent)');
 const cols=await db.query("select column_name from information_schema.columns where table_schema='public' and table_name='server' and column_name in ('description','planAccessBlocked','provisionSource','serviceId')");assert.equal(cols.rows.length,4);
 console.log('DeployBox tables and columns verified');
} finally {await db.close();}
