import { at, bar, click, day, drag, press, release, enter, escape, ev, event, finish, hover, label, ok, project, read, shot, shotPopup, size, sleep, type, until, view } from "./driver.mjs";

let t;
const convert = async (name) => {
  await ev(`await app.plugins.plugins["year-line"].writer.turnIntoProject(${view}.byPath.get(${JSON.stringify(event(name))}))`);
  await sleep(400);
  return read(project(name));
};

await click(await day("2027-07-20"));
await type("Garden: party?");
await enter();
await sleep(500);
t = await read(event("2027/Garden - party"));
ok("click creates a minimal event", t === "---\ntype: event\nstart-date: 2027-07-20\n---\n", t);

await drag(await day("2027-07-05"), await day("2027-07-01"));
await type("Paint hall");
await shot("dialog");
await enter();
await sleep(500);
t = await read(project("Paint hall"));
ok("dragging backwards creates a project", /start-date: 2027-07-01\ndeadline: 2027-07-05/.test(t) && /# Paint hall/.test(t) && /status: idea/.test(t), t);

await click(await day("2027-07-25"));
await sleep(100);
await enter();
ok("a title is required", (await ev(`return document.querySelector(".year-line-error")?.innerText`)) === "Give it a title.");
await escape();

await click(await at('[data-month="2027-09"] .year-line-add'));
await type("Learn to sail");
await enter();
await sleep(500);
t = await read(event("2027/Learn to sail"));
ok("add sometime", t === "---\ntype: event\nyl-sometime: 2027-09\n---\n", t);

t = await convert("Friends visiting");
ok("turn into project", t && /type: project/.test(t) && /deadline: 2027-05-17/.test(t) && !/end-date/.test(t)
  && /category: Personal/.test(t) && /Milestones/.test(t), t);

if (process.env.E2E_TEMPLATER) {
  await ev(`await app.plugins.loadManifests();await app.plugins.enablePlugin("templater-obsidian");
    await app.vault.modify(app.vault.getAbstractFileByPath("99_System/Templates/project_template.md"),
    '---\\ntype: project\\nstart-date: <% tp.date.now("YYYY-MM-DD") %>\\ndeadline:\\nproject_tag: "#project/<% tp.file.title %>"\\n---\\n# <% tp.file.title %>\\n')`);
  await sleep(400);
  await drag(await day("2027-08-02"), await day("2027-08-06"));
  await type("Tiling");
  await enter();
  await sleep(1200);
  t = await read(project("Tiling"));
  ok("Templater: new project", t && /start-date: 2027-08-02\ndeadline: 2027-08-06/.test(t) && /# Project - Tiling/.test(t) && !/<%/.test(t), t);
  t = await convert("Conference talk");
  ok("Templater: turn into project", t && !/<%/.test(t) && /2027-08-24/.test(t) && /#project\/Project - Conference talk/.test(t), t);
} else console.log("SKIP Templater (set TEMPLATER_DIR)");

const writer = `app.plugins.plugins["year-line"].writer`;
const moveTo = (path, start) => ev(`await ${writer}.setDates(${view}.byPath.get(${JSON.stringify(path)}),"${start}","${start}")`);
const garden = event("2027/Garden - party"), moved = event("2028/Garden - party"), gardenText = await read(garden);
await moveTo(garden, "2027-07-22");
ok("a new date in the same year leaves an event in place", /2027-07-22/.test(await read(garden)));
await ev(`await ${writer}.undo()`);
await sleep(300);
await moveTo(garden, "2028-02-01");
ok("an event follows its date to another year", /2028-02-01/.test(await read(moved)) && (await read(garden)) === null, await read(moved));
await ev(`await ${writer}.undo()`);
ok("undo moves it back", (await read(garden)) === gardenText && (await read(moved)) === null, await read(garden));
const make = (title, start) => ev(`return (await ${writer}.create({title:"${title}",kind:"event",category:"",start:"${start}",end:"${start}",sometime:null,status:"",area:"",goal:""})).path`);
const second = await make("Garden - party", "2029-07-20");
ok("the same event in another year gets the year in its name", second === event("2029/Garden - party 2029"), second);
await ev(`${writer}.settings().eventYears=false`);
const flat = await make("No year", "2029-07-21");
ok("sorting by year can be turned off", flat === event("No year"), flat);
await ev(`${writer}.settings().eventYears=true`);
await sleep(300);

const projects = () => ev(`return document.querySelectorAll(".year-line-bar.is-project").length`);
await click(await at('[data-id="kind-project"]'));
ok("hide projects", (await projects()) === 0);
await click(await at('[data-id="kind-project"]'));
ok("show projects again", (await projects()) > 0);
ok("filters are saved", await until(`return JSON.parse(await app.vault.adapter.read(".obsidian/plugins/year-line/data.json")).hiddenKinds?.length===0`));

await ev(`await app.vault.process(app.vault.getAbstractFileByPath(${JSON.stringify(project("New kitchen"))}),t=>t.replace("status: active","status: paused"))`);
await sleep(500);
const faded = () => ev(`return [...document.querySelectorAll(".year-line-grid .is-faded")].map(e=>e.dataset.path)`);
ok("nothing is faded without focus", (await faded()).length === 0);
await click(await at('[data-id="focus"]'));
await hover({ x: 5, y: 5 });
let list = await faded();
ok("focus fades projects that are not active", list.includes(project("New kitchen")), list);
ok("focus keeps active projects and events", !list.includes(project("Half marathon")) && !list.some((p) => p.includes("/Events/")), list);
ok("focus fades archived projects", list.some((p) => p.startsWith("5_Archive/")), list);
await shot("focus");
ok("focus is saved", await until(`return JSON.parse(await app.vault.adapter.read(".obsidian/plugins/year-line/data.json")).focus===true`));
await ev(`await app.vault.process(app.vault.getAbstractFileByPath(${JSON.stringify(project("New kitchen"))}),t=>t.replace("status: paused","status: active"))`);
ok("a project comes back when it turns active", await until(`return !document.querySelector('.is-faded[data-path="${project("New kitchen")}"]')`));
await click(await at('[data-id="focus"]'));
ok("focus can be turned off", (await faded()).length === 0);

// Obsidian's messages cover this button for a few seconds.
await until(`return !document.querySelector(".notice")`, 10000);
const warning = await at('[data-id="issues"]');
await press(warning);
await ev(`app.plugins.plugins["year-line"].store.rebuild()`);
await sleep(300);
await release(warning);
t = await ev(`return document.querySelector(".modal").innerText`);
ok("date problems are listed", /Not a date/.test(t) && /Backwards/.test(t), t);
await escape();

await ev(`await app.vault.process(app.vault.getAbstractFileByPath(${JSON.stringify(event("Week off"))}),t=>t.replace("2027-04-25","2027-04-28"))`);
ok("edits in a note show up", await until(`return /28 Apr/.test(document.querySelector(${JSON.stringify(bar(event("Week off")))}).ariaLabel)`));

const kitchen = project("New kitchen");
const p = await label(kitchen);
await hover({ x: p.x - 5, y: p.y });
await hover(p);
ok("hovering shows a preview", await until(`return !!document.querySelector(".hover-popover")`, 3000));
await hover({ x: 700, y: 890 });
await sleep(500);

await ev(`document.body.classList.replace("theme-light","theme-dark");app.workspace.trigger("css-change")`);
await sleep(200);
await shot("dark");
await size(700, 800);
await sleep(300);
await shot("narrow");
await size(1600, 900);
await ev(`document.body.classList.replace("theme-dark","theme-light")`);
await sleep(300);

await click(await label(kitchen));
ok("click opens the note", await until(`return app.workspace.getActiveFile()?.path===${JSON.stringify(kitchen)}`));
const panes = () => ev(`const v=${view},g=new Map();app.workspace.iterateRootLeaves(l=>{const f=l.getViewState().state?.file;g.set(l.parent,[...(g.get(l.parent)??[]),f??l.getViewState().type])});
  return {beside:g.get(v.leaf.parent),other:[...g].filter(([p])=>p!==v.leaf.parent).map(([,x])=>x),visible:v.containerEl.isShown(),active:app.workspace.getActiveFile()?.path}`);
t = await panes();
ok("the note opens on the right, the calendar stays", t.visible && t.other.length === 1 && t.other[0].join() === kitchen, t);
await sleep(1200);
ok("no preview over the calendar after a click", !(await ev(`return !!document.querySelector(".hover-popover")`)));
await shot("split");
const van = project("Fix the van");
await click(await label(van));
await sleep(500);
t = await panes();
ok("the next note is a tab in the same pane", t.other.length === 1 && t.other[0].join() === [kitchen, van].join() && t.active === van, t);
await click(await label(kitchen));
await sleep(500);
t = await panes();
ok("an open note is not opened twice", t.other.length === 1 && t.other[0].length === 2 && t.active === kitchen, t);
await ev(`app.plugins.plugins["year-line"].settings.openIn="tab"`);
await click(await label(van));
await sleep(500);
t = await panes();
ok("a new tab is still possible", t.beside.includes(van) && t.active === van, t);
await ev(`app.setting.open();app.setting.openTabById("year-line")`);
await sleep(1000);
await shotPopup("settings");
finish();
