import { at, bar, click, enter, ev, event, finish, ok, project, read, shot, shotPopup, sleep, type, until } from "./driver.mjs";

const chips = () => ev(`return [...document.querySelectorAll(".year-line-chips .year-line-chip")].map(c=>c.innerText)`);
const press = (text) => ev(`[...document.querySelectorAll(".modal button")].find(b=>b.innerText.startsWith(${JSON.stringify(text)})).click()`);
const error = () => ev(`return document.querySelector(".year-line-error")?.innerText`);
const edit = async (name) => {
  await ev(`document.querySelector('[data-id="cat-${name}"]').dispatchEvent(new MouseEvent("contextmenu",{bubbles:true,clientX:400,clientY:120}))`);
  await sleep(150);
  await ev(`document.querySelector(".menu-item").click()`);
  await sleep(200);
};
const rename = async (to) => {
  await ev(`const i=document.querySelector(".modal input[type=text]");i.value=${JSON.stringify(to)};i.dispatchEvent(new Event("input"))`);
  await press("Save");
  await sleep(300);
};

await click(await at('[data-id="add-category"]'));
await enter();
ok("a name is required", (await error()) === "Give it a name.");
await type("work");
await enter();
ok("names are unique", /already a category/.test(await error()), await error());
await ev(`const i=document.querySelector(".modal input[type=text]");i.value="Travel";i.dispatchEvent(new Event("input"))`);
await shot("category");
await enter();
ok("new category shows as a filter", await until(`return !!document.querySelector('[data-id="cat-Travel"]')`), await chips());

const dentist = event("Dentist"), linked = event("Conference talk");
await ev(`await app.vault.process(app.vault.getAbstractFileByPath(${JSON.stringify(linked)}),t=>t.replace("category: Work",'category: "[[Work]]"'))`);
await sleep(300);
const before = await read(project("Winter work abroad"));

await edit("Work");
await rename("Job");
const text = await ev(`return document.querySelector(".modal").innerText`);
ok("asks before changing notes", /1 note uses Work\. Update it too/.test(text) && /1 note uses a link/.test(text), text);
await shot("rename");
await press("Cancel");
await sleep(500);
ok("cancel changes nothing", (await chips()).includes("Work") && (await read(project("Winter work abroad"))) === before);

await edit("Work");
await rename("Job");
await press("Update");
await until(`return !!document.querySelector('[data-id="cat-Job"]')`);
await sleep(300);
let t = await read(project("Winter work abroad"));
ok("notes are updated, nothing else in them", t === before.replace("area: Work", "area: Job"), t);
ok("links are left alone", /\[\[Work\]\]/.test(await read(linked)));
ok("the entry keeps its color", (await ev(`return document.querySelector(${JSON.stringify(bar(project("Winter work abroad")))}).style.getPropertyValue("--yl-color")`)) === "#4c6ef5");

await click(await at('[data-id="cat-Health"]'));
await edit("Health");
await rename("Body");
await press("Only rename");
await until(`return !!document.querySelector('[data-id="cat-Body"]')`);
ok("only rename leaves notes alone", /category: Health/.test(await read(dentist)));
ok("a hidden category stays hidden", (await ev(`return document.querySelector('[data-id="cat-Body"]').ariaPressed`)) === "false");

await ev(`app.setting.open();app.setting.openTabById("year-line")`);
await sleep(900);
await shotPopup("settings-categories");
finish();
