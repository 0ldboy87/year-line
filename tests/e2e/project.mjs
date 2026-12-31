import { at, bar, click, command, day, drag, enter, escape, ev, event, finish, ok, project, read, shot, shotPopup, sleep, type, until, view } from "./driver.mjs";

let t;
const field = (name, value) => ev(`const s=[...document.querySelectorAll(".modal .setting-item")].find(s=>s.querySelector(".setting-item-name").innerText===${JSON.stringify(name)});
  const i=s.querySelector("input,select,textarea");${value === undefined ? "" : `i.value=${JSON.stringify(value)};i.dispatchEvent(new Event(i.tagName==="SELECT"?"change":"input"));`}
  return {value:i.value,desc:s.querySelector(".setting-item-description").innerText,options:[...(i.options??[])].map(o=>o.text)}`);
const press = async (text) => (await ev(`[...document.querySelectorAll(".modal button")].find(b=>b.innerText===${JSON.stringify(text)}).click()`), await sleep(500));
const error = () => ev(`return document.querySelector(".year-line-error")?.innerText`);
const open = async (path) => {
  await ev(`await app.workspace.getLeaf("tab").openFile(app.vault.getAbstractFileByPath(${JSON.stringify(path)}))`);
  await sleep(200);
  await command("edit-project");
  await until(`return !!document.querySelector(".modal .setting-item textarea")`);
};
const date = await ev(`const d=new Date();return [d.getFullYear(),d.getMonth()+1,d.getDate()].map(n=>String(n).padStart(2,"0")).join("-")`);

ok("other notes with dates stay out", !(await ev(`return !!document.querySelector('.year-line-grid [data-path="4_Study notes.md"]')`)));

const spanish = project("Learn Spanish"), before = await read(spanish);
await click(await at('[data-id="issues"]'));
t = await ev(`return document.querySelector(".modal").innerText`);
ok("an unknown status is listed", /on hold/.test(t), t);
await press("Edit project");
await until(`return !!document.querySelector(".modal .setting-item textarea")`);
t = await field("Status");
ok("it suggests paused and explains it", t.value === "paused" && /Deliberately stopped/.test(t.desc), t);
t = await field("Area");
ok("areas come from the vault", t.value === "Area - Hobbies" && t.options.join() === "None,Health,Hobbies,Work,Finances", t);
ok("the old goal is found", (await field("Done when")).value === "Hold a ten minute conversation");
await field("Why", "Busy until April");
await shot("project");
await press("Save");
t = await read(spanish);
ok("status is fixed, old text and reason are logged, the rest is untouched",
  t === before.replace("status: on hold (no time now; pick up in spring)", "status: paused")
    .replace("## ✅ Progress\n", `## ✅ Progress\n- ${date}: status was “on hold (no time now; pick up in spring)”\n- ${date}: paused. Busy until April\n`), t);

await open(spanish);
await press("Save");
ok("saving without changes writes nothing", (await read(spanish)) === t);

await open(spanish);
await field("Done when", "");
await field("Status", "active");
ok("active fills in today and counts the others", (await field("Start")).value === date
  && /already have 4 active/.test(await ev(`return document.querySelector(".modal").innerText`)), await ev(`return document.querySelector(".modal").innerText`));
await press("Save");
ok("active needs a goal", /when it is done/.test(await error()), await error());
await field("Done when", "Order dinner in Spanish");
await field("Deadline", "2020-01-01");
await press("Save");
ok("the deadline cannot come first", /before the start/.test(await error()), await error());
await field("Deadline", "2027-06-30");
await field("Area", "Finances");
await press("Save");
t = await read(spanish);
ok("saved", /status: active/.test(t) && t.includes(`start-date: ${date}\ndeadline: 2027-06-30`) && /Main Goal: Order dinner in Spanish/.test(t) && /area: "\[\[Finances\]\]"/.test(t), t);

await open(spanish);
await field("Status", "done");
await field("Outcome", "Went well.");
await press("Save");
t = await read("5_Archive/Project - Learn Spanish.md");
ok("done writes the outcome and archives", t && (await read(spanish)) === null && /status: done/.test(t) && /## Outcome\nWent well\./.test(t), t);

await command("open");
await ev(`await ${view}.leaf.setViewState({type:"year-line",active:true,state:{year:2027}})`);
await sleep(300);
await drag(await day("2027-08-02"), await day("2027-08-06"));
await type("Tile roof");
await field("Status", "paused");
await field("Area", "Area - Work");
await field("Done when", "It is dry inside");
await shot("create-project");
await enter();
await sleep(600);
t = await read(project("Tile roof"));
ok("the create dialog has the same fields", t && /status: paused/.test(t) && /area: "\[\[Area - Work\]\]"/.test(t) && /\*\*Done when:\*\* It is dry inside/.test(t), t);
ok("an area gives the category", (await ev(`return document.querySelector(${JSON.stringify(bar(project("Tile roof")))}).style.getPropertyValue("--yl-color")`)) === "#4c6ef5");

// The picker is a window of its own that tests cannot read. An empty field opens at `min` when that is after today.
const earliest = async (name) => {
  const p = await ev(`const i=[...document.querySelectorAll(".modal .setting-item")].find(s=>s.querySelector(".setting-item-name").innerText===${JSON.stringify(name)}).querySelector("input");
    window.__date=i;i.scrollIntoView({block:"center"});const r=i.getBoundingClientRect();return {x:r.left+20,y:r.top+r.height/2}`);
  await click(p);
  return ev(`return window.__date.min`);
};
await drag(await day("2027-08-10"), await day("2027-08-12"));
await field("End", "");
let picked = await earliest("End");
ok("the end picker starts at the start date", picked === "2027-08-10", picked);
await field("Start", "2027-09-20");
await field("End", "");
picked = await earliest("End");
ok("it follows a changed start date", picked === "2027-09-20", picked);
// The first closes the picker.
await escape();
await escape();
await sleep(300);
await open(project("Tile roof"));
await field("Deadline", "");
picked = await earliest("Deadline");
ok("the deadline picker starts at the start date", picked === "2027-08-02", picked);
await escape();
await escape();
await sleep(200);
await command("open");

// Keep deleted test notes out of the computer's own trash.
await ev(`app.vault.setConfig("trashOption","local")`);
const choose = async (path, item) => {
  await ev(`${view}.menu(${view}.byPath.get(${JSON.stringify(path)})).showAtPosition({x:300,y:300})`);
  await sleep(200);
  const items = await ev(`return [...document.querySelectorAll(".menu-item")].map(m=>m.innerText.trim())`);
  if (item) await ev(`[...document.querySelectorAll(".menu-item")].find(m=>m.innerText.trim()===${JSON.stringify(item)}).click()`);
  else await escape();
  await sleep(500);
  return items;
};
const roof = project("Tile roof"), roofGone = "5_Archive/Project - Tile roof.md";
const roofText = await read(roof);
await choose(roof, "Archive");
t = await read(roofGone);
ok("archive moves the project and marks it done", t === roofText.replace("status: paused", "status: done") && (await read(roof)) === null, t);
ok("an archived entry is dimmed", await until(`return !!document.querySelector('.is-dimmed[data-path="${roofGone}"]')`));
const items = await choose(roofGone);
ok("no Archive for what is archived", !items.includes("Archive") && items.includes("Delete…"), items);
await command("undo");
await sleep(300);
ok("undo brings it back unchanged", (await read(roof)) === roofText && (await read(roofGone)) === null, await read(roof));

const party = event("Week off"), partyText = await read(party);
await choose(party, "Archive");
ok("archive leaves an event's text alone", (await read("5_Archive/Week off.md")) === partyText);
await command("undo");
await sleep(300);
await ev(`await app.vault.create("5_Archive/Week off.md","other")`);
await choose(party, "Archive");
ok("archive never overwrites a note", (await read("5_Archive/Week off.md")) === "other" && (await read(party)) === partyText);

await ev(`await app.vault.create("Links here.md","[[Project - Tile roof]]")`);
await sleep(600);
await choose(roof, "Delete…");
const question = await ev(`return document.querySelector(".modal").innerText`);
ok("delete asks and names the notes that link to it", /Delete Tile roof\?/.test(question) && /1 note links to it: Links here\./.test(question), question);
await shot("delete");
await escape();
await sleep(200);
ok("escape keeps the note", (await read(roof)) === roofText);
await choose(roof, "Delete…");
await press("Delete");
await sleep(500);
ok("delete moves the note to the trash", (await read(roof)) === null && await ev(`return await app.vault.adapter.exists(".trash/Project - Tile roof.md")`));
ok("a deleted entry leaves the calendar", await until(`return !document.querySelector('[data-path="${roof}"]')`));

await ev(`app.setting.open();app.setting.openTabById("year-line")`);
await sleep(900);
await shotPopup("settings");
finish();
