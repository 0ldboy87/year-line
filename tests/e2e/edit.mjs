import { at, bar, click, command, day, drag, escape, ev, event, finish, hover, label, move, ok, press, project, read, release, shot, size, sleep, view } from "./driver.mjs";

let t;
const dentist = event("Dentist"), kitchen = project("New kitchen"), before = await read(kitchen);

const grab = await label(dentist);
const shift = (await day("2027-10-22")).x - (await day("2027-10-20")).x;
await drag(grab, { x: grab.x + shift, y: (await day("2027-11-05")).y }, () => shot("drag"));
t = await read(dentist);
ok("move to another month", /start-date: 2027-11-22/.test(t) && !/end-date/.test(t), t);
await command("undo");
ok("undo", /start-date: 2027-10-20/.test(await read(dentist)));

await drag(await at(bar(kitchen, " [data-mode=end]")), await day("2027-12-03"));
t = await read(kitchen);
ok("resizing changes only the deadline", t === before.replace("2027-11-12", "2027-12-03"), t);
await command("undo");
ok("undo restores the note exactly", (await read(kitchen)) === before);

await drag(await at(bar(event("Week off"), " [data-mode=start]")), await day("2027-04-21"));
t = await read(event("Week off"));
ok("resize start", /start-date: 2027-04-21\nend-date: 2027-04-25/.test(t), t);

await drag(await at(bar(dentist, " .year-line-grip")), await day("2027-10-28"));
t = await read(dentist);
ok("extend a single day", /end-date: 2027-10-28/.test(t), t);
await drag(await at(bar(dentist, " [data-mode=end]")), await day("2027-10-10"));
t = await read(dentist);
ok("shrink to a single day", /start-date: 2027-10-20/.test(t) && !/end-date/.test(t), t);

let p = await label(project("Fix the van"));
await drag(p, { x: p.x + 44, y: p.y });
t = await read(project("Fix the van"));
ok("moving an open project keeps its deadline empty", /start-date: 2027-04-07\ndeadline: *\n/.test(t), t);
await sleep(1200);
ok("no preview pops up after a drop", !(await ev(`return !!document.querySelector(".hover-popover")`)));

p = await label(event("Backwards"));
await drag(p, { x: p.x + 44, y: p.y });
t = await read(event("Backwards"));
ok("moving keeps an unusable end date", /start-date: 2027-06-11\nend-date: 2027-06-01/.test(t), t);

p = await label(event("Conference talk"));
await press(p);
await move({ x: p.x + 100, y: p.y });
await escape();
await release({ x: p.x + 100, y: p.y });
ok("Escape cancels a drag", /2027-08-24/.test(await read(event("Conference talk")))
  && (await ev(`return app.workspace.activeLeaf.view.getViewType()`)) === "year-line");

const sport = event("Try a new sport");
await drag(await at(".year-line-idea"), await day("2027-07-10"));
t = await read(sport);
ok("sometime to a day", /start-date: 2027-07-10/.test(t) && !/sometime/.test(t), t);
await drag(await label(sport), await at('[data-month="2027-08"] .year-line-sometime'));
t = await read(sport);
ok("day to sometime", /yl-sometime: 2027-08/.test(t) && !/start-date/.test(t), t);

const half = project("Half marathon");
await ev(`${view}.menu(${view}.byPath.get(${JSON.stringify(half)})).showAtPosition({x:300,y:300})`);
await sleep(200);
await ev(`[...document.querySelectorAll(".menu-item")].find(m=>/Change dates/.test(m.innerText)).click()`);
await sleep(300);
await ev(`const i=document.querySelectorAll(".modal input[type=date]")[1];i.value="2028-01-09";i.dispatchEvent(new Event("input"));
  [...document.querySelectorAll(".modal button")].find(b=>b.innerText==="Save").click()`);
await sleep(500);
t = await read(half);
ok("dates dialog", /deadline: 2028-01-09/.test(t), t);
await click(await at('[data-id="next"]'));
ok("a line continues into the next year", await ev(`return !!document.querySelector(${JSON.stringify(bar(half))})
  && document.querySelector(".year-line-year").innerText==="2028"`));
await click(await at('[data-id="today"]'));
ok("today", (await ev(`return document.querySelectorAll(".is-today").length`)) === 1);
await hover({ x: 700, y: 890 });
await shot("today");

await ev(`await app.fileManager.renameFile(app.vault.getAbstractFileByPath(${JSON.stringify(project("Winter work abroad"))}),"2_Projects/Project - Winter up north.md")`);
await sleep(400);
const labels = await ev(`return [...document.querySelectorAll(".year-line-label")].map(l=>l.innerText)`);
ok("renaming a note", labels.includes("Winter up north") && !labels.includes("Winter work abroad"), labels);

await size(3840, 2160);
await sleep(400);
await click(await at('[data-id="next"]'));
const fill = await ev(`const s=document.querySelector(".year-line-scroller");return document.querySelector(".year-line-grid").offsetHeight/s.clientHeight`);
ok("fills a 4K window without scrolling", fill > 0.95 && fill <= 1, fill);
await drag(await at(bar(kitchen, " [data-mode=end]")), await day("2027-12-24"));
ok("dragging hits the right day at 4K", /deadline: 2027-12-24/.test(await read(kitchen)), await read(kitchen));
const cramped = await ev(`return [...document.querySelectorAll(".year-line-label")].filter(l=>l.scrollWidth>l.clientWidth+1).map(l=>l.innerText)`);
ok("no titles are cut off at 4K", cramped.length === 0, cramped);
finish();
