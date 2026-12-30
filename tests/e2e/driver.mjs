import { writeFileSync } from "node:fs";
import { join } from "node:path";

const base = `http://localhost:${process.env.E2E_PORT}/json`;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const targets = async () => (await fetch(base).catch(() => null))?.json() ?? [];

async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((r, x) => ((ws.onopen = r), (ws.onerror = x)));
  let id = 0;
  const waiting = new Map();
  const errors = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) return waiting.get(d.id)(d), waiting.delete(d.id);
    if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description);
    if (d.method === "Runtime.consoleAPICalled" && d.params.type === "error")
      errors.push(d.params.args.map((a) => a.value ?? a.description).join(" "));
  };
  const send = (method, params = {}) => new Promise((r) => {
    waiting.set(++id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
  return { ws, send, errors };
}

let main;
for (let i = 0; i < 80 && !main; i++) {
  main = (await targets()).find((t) => t.url === "app://obsidian.md/index.html");
  if (!main) await sleep(250);
}
if (!main) throw new Error("Obsidian did not start");
const page = await connect(main.webSocketDebuggerUrl);
await page.send("Runtime.enable");

/** Runs an async function body inside Obsidian. */
export async function ev(body) {
  const { result } = await page.send("Runtime.evaluate", {
    expression: `(async()=>{${body}})()`, awaitPromise: true, returnByValue: true,
  });
  if (result.exceptionDetails) throw new Error(`${result.exceptionDetails.exception?.description}\nin: ${body}`);
  return result.result.value;
}
export async function until(body, ms = 5000) {
  for (const stop = Date.now() + ms; Date.now() < stop; await sleep(50)) if (await ev(body).catch(() => false)) return true;
  return false;
}
export const size = (width, height) =>
  page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
const save = async (conn, name) => writeFileSync(join(process.env.E2E_SHOTS, `${name}.png`),
  Buffer.from((await conn.send("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
export const shot = (name) => save(page, name);
/** Settings may open in a window of their own. */
export async function shotPopup(name) {
  const popup = (await targets()).find((t) => t.type === "page" && t.url === "about:blank" && /Settings/.test(t.title));
  if (!popup) return shot(name);
  const conn = await connect(popup.webSocketDebuggerUrl);
  await conn.send("Emulation.setDeviceMetricsOverride", { width: 1000, height: 1500, deviceScaleFactor: 1, mobile: false });
  await sleep(300);
  await save(conn, name);
  conn.ws.close();
}

const mouseEvent = (type, x, y, o = {}) => page.send("Input.dispatchMouseEvent", {
  type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, ...o,
});
export const hover = (p) => mouseEvent("mouseMoved", p.x, p.y, { button: "none", buttons: 0 });
export const press = async (p) => (await hover(p), await mouseEvent("mousePressed", p.x, p.y));
export const move = (p) => mouseEvent("mouseMoved", p.x, p.y);
export const release = async (p) => (await mouseEvent("mouseReleased", p.x, p.y), await sleep(250));
export const click = async (p) => (await press(p), await release(p));
export async function drag(a, b, during) {
  await press(a);
  for (let i = 1; i <= 5; i++) await move({ x: a.x + ((b.x - a.x) * i) / 5, y: a.y + ((b.y - a.y) * i) / 5 });
  await during?.();
  await release(b);
  await sleep(200);
}
export async function key(name, code, text) {
  const o = { key: name, code: name, windowsVirtualKeyCode: code };
  await page.send("Input.dispatchKeyEvent", { type: "keyDown", ...o, text });
  await page.send("Input.dispatchKeyEvent", { type: "keyUp", ...o });
  await sleep(150);
}
export const enter = () => key("Enter", 13, "\r");
export const escape = () => key("Escape", 27);
export const type = async (text) => (await sleep(100), await page.send("Input.insertText", { text }));

export async function at(selector, low = false) {
  const p = await ev(`const e=document.querySelector(${JSON.stringify(selector)});if(!e)return null;
    const b=e.getBoundingClientRect();return{x:b.left+b.width/2,y:${low ? "b.bottom-4" : "b.top+b.height/2"}}`);
  if (!p) throw new Error(`Not on screen: ${selector}`);
  return p;
}
export const event = (n) => `1_Journal/Events/${n}.md`;
export const project = (n) => `2_Projects/Project - ${n}.md`;
export const bar = (path, rest = "") => `.year-line-bar[data-path="${path}"]${rest}`;
export const label = (path) => at(bar(path, " .year-line-label"));
export const day = (date) => at(`.year-line-day[data-date="${date}"]`, true);
export const read = (path) =>
  ev(`const f=app.vault.getAbstractFileByPath(${JSON.stringify(path)});return f?app.vault.read(f):null`);
export const command = async (id) => (await ev(`app.commands.executeCommandById("year-line:${id}")`), await sleep(300));
export const view = `app.workspace.getLeavesOfType("year-line")[0].view`;

let failed = 0;
export function ok(name, pass, detail) {
  console.log(pass ? "PASS" : "FAIL", name, pass || detail === undefined ? "" : JSON.stringify(detail));
  if (!pass) failed++;
}
export function finish() {
  ok("no console errors", page.errors.length === 0, page.errors);
  page.ws.close();
  process.exitCode = failed ? 1 : 0;
}

await size(1600, 900);
await until(`return [...document.querySelectorAll(".modal button")].some(b=>/^trust/i.test(b.innerText))`, 20000);
await ev(`[...document.querySelectorAll(".modal button")].find(b=>/^trust/i.test(b.innerText))?.click()`);
if (!(await until(`return !!app.plugins.plugins["year-line"]`, 10000))) throw new Error("Plugin did not load");
await sleep(800);
await ev(`app.setting.close();app.workspace.leftSplit.collapse();app.workspace.rightSplit.collapse()`);
await command("open");
await ev(`await ${view}.leaf.setViewState({type:"year-line",active:true,state:{year:2027}})`);
await until(`return document.querySelectorAll(".year-line-bar").length>10`);
