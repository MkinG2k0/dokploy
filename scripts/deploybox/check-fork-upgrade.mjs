import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';
const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');const oldDir=path.resolve(process.env.DEPLOYBOX_OLD_DRIZZLE||'../dokploy-fork/apps/dokploy/drizzle');const newDir=path.resolve('apps/dokploy/drizzle');const db=new PGlite();
const readJournal=async dir=>JSON.parse(await fs.readFile(path.join(dir,'meta/_journal.json'),'utf8')).entries;
const old=await readJournal(oldDir),latest=await readJournal(newDir);const known=new Set(old.map(x=>x.tag));let count=0;
try {
 for(const row of old){try{await db.exec(await fs.readFile(path.join(oldDir,row.tag+'.sql'),'utf8'));}catch(e){throw new Error(`Legacy migration ${row.tag}: ${e.message}`);}}
 console.log('Legacy migrations applied',old.length);
 const required=await db.query("select column_name,data_type from information_schema.columns where table_schema='public' and table_name='user' and is_nullable='NO' and column_default is null");console.log('Legacy required columns',required.rows);
 await db.exec(`INSERT INTO "user"("id","email","email_verified","updated_at","createdAt","expirationDate","onboardingCompleted","onboardingStep") VALUES ('fixture-user','fixture@example.invalid',true,now(),now()::text,now()::text,false,3); INSERT INTO "subscription"("id","userId","plan","status","currentPeriodEnd","autoRenew") VALUES ('fixture-sub','fixture-user','pro','active',now()+interval '30 days',false); INSERT INTO "payment"("id","userId","orderId","amount","status","subscriptionId") VALUES ('fixture-pay','fixture-user','fixture-order',39900,'succeeded','fixture-sub');`);

 // The old integer onboardingStep must not collide with upstream's text field; preserve its contents in place.
 await db.exec('ALTER TABLE "user" RENAME COLUMN "onboardingStep" TO "deployboxLegacyOnboardingStep";');
 const pending=latest.filter(row=>!known.has(row.tag));
 for(const row of pending){try{await db.exec(await fs.readFile(path.join(newDir,row.tag+'.sql'),'utf8'));count++;}catch(e){throw new Error(`Upstream migration ${row.tag}: ${e.message}`);}}
 await db.exec('UPDATE "user" SET "onboardingCompletedAt"=COALESCE("onboardingCompletedAt", "created_at", now()) WHERE "onboardingCompleted"=true; UPDATE "user" SET "onboardingStep"=\'deploybox:\'||"deployboxLegacyOnboardingStep"::text WHERE "onboardingCompleted"=false AND "deployboxLegacyOnboardingStep" BETWEEN 1 AND 4 AND "onboardingStep" IS NULL;');
 assert.equal((await db.query("select table_name from information_schema.tables where table_name in ('payment','subscription','aeza_onboarding_provision')")).rows.length,3);const result=await db.query(`select u."onboardingStep",s.plan,p.amount,p.status from "user" u join subscription s on s."userId"=u.id join payment p on p."subscriptionId"=s.id where u.id='fixture-user'`);assert.equal(result.rows[0].onboardingStep,'deploybox:3');assert.equal(result.rows[0].plan,'pro');assert.equal(result.rows[0].amount,39900);assert.equal(result.rows[0].status,'succeeded');console.log('Legacy upgrade replay applied',count,'new migrations; subscription, payment and onboarding fixture preserved');
} finally {await db.close();}
