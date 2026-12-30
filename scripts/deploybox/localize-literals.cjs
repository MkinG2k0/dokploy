// Reapply only unambiguous exact matches from the preserved DeployBox locale dictionaries.
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '../../apps/dokploy/src');
const phrases = require(path.join(root, 'i18n/literal-translations.json'));
let count = 0, touched = 0;
function insideCode(n) { for (let p = n.parent; p; p = p.parent) { if (ts.isJsxElement(p) && /^(pre|code|script|style|textarea|svg|title)$/i.test(p.openingElement.tagName.getText())) return true; } return false; }
function visitDir(dir) {
 for (const entry of fs.readdirSync(dir, {withFileTypes:true})) {
  const file = path.join(dir,entry.name);
  if (entry.isDirectory()) { if(entry.name !== 'i18n') visitDir(file); continue; }
  if (!file.endsWith('.tsx') || /routeTree\.gen\.tsx$/.test(file)) continue;
  const source = fs.readFileSync(file,'utf8');
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const edits = [];
  function scan(n) {
   if (ts.isJsxText(n) && !insideCode(n)) {
    const raw = n.getFullText(ast), text=raw.trim().replace(/\s+/g,' ');
    if (Object.hasOwn(phrases,text) && text.length > 1 && !/[&<>]/.test(text)) {
     const first=raw.search(/\S/), last=raw.search(/\s*$/);
     edits.push({start:n.getFullStart()+first,end:n.getFullStart()+last,text:`<DeployBoxText text={${JSON.stringify(text)}} />`});
    }
   }
   ts.forEachChild(n,scan);
  }
  scan(ast);
  if (!edits.length) continue;
  let output=source;
  for (const edit of edits.sort((a,b)=>b.start-a.start)) output=output.slice(0,edit.start)+edit.text+output.slice(edit.end);
  if (!source.includes('L as DeployBoxText')) {
   const directive=output.match(/^(?:["']use client["'];?\s*)/);
   const after=directive?.[0].length??0;
   output=output.slice(0,after)+'import { L as DeployBoxText } from "~/i18n/provider";\n'+output.slice(after);
  }
  fs.writeFileSync(file,output);count+=edits.length;touched++;
 }
}
visitDir(path.join(root,'components'));visitDir(path.join(root,'routes'));
console.log(`Localized ${count} literal JSX labels in ${touched} files`);
