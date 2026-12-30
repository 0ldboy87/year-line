import { at, bar, click, command, day, drag, enter, ev, finish, ok, project, read, shot, shotPopup, sleep, type, until, view } from "./driver.mjs";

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

await ev(`app.setting.open();app.setting.openTabById("year-line")`);
await sleep(900);
await shotPopup("settings");
finish();
