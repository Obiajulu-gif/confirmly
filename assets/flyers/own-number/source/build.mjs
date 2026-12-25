// Renders the "own WhatsApp number" marketing flyers to PNG.
// Standalone: does not touch the in-app flyer maker (lib/flyers).
// Usage: node assets/flyers/own-number/source/build.mjs [outDir]
// Needs Microsoft Edge or Google Chrome installed (used headless).
import fs from "fs";
import path from "path";
import os from "os";
import { execFileSync } from "child_process";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../../../..");
const outDir = path.resolve(process.argv[2] || path.join(here, ".."));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "own-number-"));

const browser = [
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
].find((p) => fs.existsSync(p));
if (!browser) throw new Error("No Edge/Chrome found");

const b64 = (p) => fs.readFileSync(p).toString("base64");
const img = (name) => `data:image/png;base64,${b64(path.join(here, "img", name))}`;
const logo = `data:image/png;base64,${b64(path.join(repo, "public/brand/confirmly-logo-dark.png"))}`;
const font = (p, fmt) => `url(data:font/${fmt};base64,${b64(path.join(repo, p))}) format("${fmt === "otf" ? "opentype" : "truetype"}")`;

const CONTACT = "confirmliy.com &nbsp;·&nbsp; 07044860938 &nbsp;·&nbsp; confirmlylimited@gmail.com";

const css = `
@font-face{font-family:Along;font-weight:800;src:${font("font/along_sans/AlongSanss2-ExtraBold.otf", "otf")}}
@font-face{font-family:Along;font-weight:700;src:${font("font/along_sans/AlongSanss2-Bold.otf", "otf")}}
@font-face{font-family:Conf;font-weight:400;src:${font("fonts/Confirmly-Regular.ttf", "ttf")}}
@font-face{font-family:Conf;font-weight:700;src:${font("fonts/Confirmly-Bold.ttf", "ttf")}}
*{margin:0;padding:0;box-sizing:border-box;font-variant-ligatures:none;font-feature-settings:"calt" 0,"clig" 0,"salt" 0,"liga" 0}
html,body{width:var(--w);height:var(--h);overflow:hidden}
body{font-family:Conf,sans-serif;color:#fff;
  background:radial-gradient(ellipse 85% 60% at 50% 36%,#13896d 0%,#0c5b4b 42%,#08332c 76%,#061c19 100%);
  position:relative;display:flex;flex-direction:column;align-items:center}
h1,h2,.hd{font-family:Along,sans-serif;font-weight:800;text-transform:uppercase;line-height:1.02;
  font-variant-ligatures:none;font-feature-settings:"calt" 0,"clig" 0,"salt" 0;text-align:center;letter-spacing:.005em}
.g{color:#17c19a}.y{color:#f2c14e}.r{color:#ff4b4b}
.logo{height:62px;display:block}
.shadow{text-shadow:0 4px 18px rgba(0,0,0,.35)}
.card{background:#fff;border-radius:26px;display:flex;align-items:center;gap:20px;padding:20px 26px;color:#111827;box-shadow:0 18px 40px rgba(0,0,0,.3)}
.av{width:92px;height:92px;border-radius:50%;background:#b0141c;display:flex;align-items:center;justify-content:center;font-family:Along;font-weight:800;font-size:40px;color:#fff;flex:none}
.card .n{font-family:Along;font-weight:800;font-size:38px;display:flex;align-items:center;gap:10px}
.tick{width:30px;height:30px;border-radius:50%;background:#17c19a;display:inline-flex;align-items:center;justify-content:center;flex:none}
.tick svg{width:18px;height:18px}
.card .p{font-size:27px;color:#374151;margin-top:2px}
.card .s{font-size:21px;color:#6b7280}
.check{display:flex;align-items:center;gap:18px;background:rgba(3,22,19,.55);border:1px solid rgba(23,193,154,.25);border-radius:18px;padding:16px 22px;font-weight:700;font-size:30px}
.check .tick{width:38px;height:38px}.check .tick svg{width:22px;height:22px}
.phone{border-radius:34px;box-shadow:0 24px 50px rgba(0,0,0,.45);display:block}
.cap{background:rgba(3,18,16,.8);border-radius:999px;padding:12px 26px;font-weight:700;font-size:26px;text-align:center}
.foot{position:absolute;left:0;right:0;bottom:0;display:flex;flex-direction:column;align-items:center;gap:14px;padding:0 40px 34px}
.cta{background:#fff;color:#0d8067;border-radius:999px;padding:18px 48px;font-family:Along;font-weight:800;font-size:40px;letter-spacing:.02em;box-shadow:0 14px 30px rgba(0,0,0,.3)}
.sub{font-size:26px;font-weight:700;color:#d7f5ec}
.contact{font-size:24px;color:#fff;opacity:.9;border-top:1px solid rgba(255,255,255,.18);padding-top:14px;width:100%;text-align:center}
.pill{border:3px solid #17c19a;background:rgba(255,255,255,.08);border-radius:999px;padding:12px 34px;font-family:Along;font-weight:800;font-size:34px}
.tag{display:inline-block;border-radius:999px;padding:8px 22px;font-family:Along;font-weight:800;font-size:24px;letter-spacing:.08em;text-transform:uppercase}
`;

const TICK = `<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const tick = `<span class="tick">${TICK}</span>`;
const footer = (big = false) => `<div class="foot">
  <div class="cta"${big ? ' style="font-size:46px;padding:22px 60px"' : ""}>GET A QUOTE &nbsp;→</div>
  <div class="sub">We set it up for you</div>
  <div class="contact">${CONTACT}</div></div>`;
const card = (scale = 1) => `<div class="card" style="zoom:${scale}"><div class="av">AS</div><div>
  <div class="n">Ada Styles ${tick}</div><div class="p">+234 803 ••• ••••</div><div class="s">WhatsApp Business · your number</div></div></div>`;
const checks = ["Your own WhatsApp number", "Your business name &amp; logo", "Your products &amp; prices", "Your delivery areas"]
  .map((t) => `<div class="check">${tick}<span>${t}</span></div>`).join("");

// ---------- Flyer A: hero ----------
const heroHead = (size) => `<h1 class="shadow" style="font-size:${size}px">Your number.<br>Your brand.<br><span class="g">Your dashboard.</span></h1>`;
const heroA45 = `
<div style="margin-top:50px"><img class="logo" src="${logo}"></div>
<div class="hd" style="margin-top:28px;font-size:34px;color:#d7f5ec;letter-spacing:.06em">Selling on <span class="g">WhatsApp?</span></div>
<div style="margin-top:14px">${heroHead(84)}</div>
<div class="hd y" style="margin-top:16px;font-size:34px">We customise it for your business</div>
<div style="display:flex;gap:36px;align-items:center;margin-top:34px;width:100%;padding:0 56px">
  <div style="flex:1;display:flex;flex-direction:column;gap:14px">${card(0.92)}<div style="height:4px"></div>${checks}</div>
  <img class="phone" src="${img("phone-catalogue.png")}" style="width:280px">
</div>${footer()}`;

const heroA11 = `
<div style="margin-top:40px"><img class="logo" src="${logo}" style="height:54px"></div>
<div style="margin-top:20px">${heroHead(70)}</div>
<div class="hd y" style="margin-top:12px;font-size:30px">We customise it for your business</div>
<div style="display:flex;gap:30px;align-items:center;margin-top:26px;width:100%;padding:0 70px">
  <div style="flex:1;display:flex;flex-direction:column;gap:11px">${card(0.8)}${checks.replaceAll('class="check"', 'class="check" style="font-size:26px;padding:12px 20px"')}</div>
  <img class="phone" src="${img("phone-catalogue.png")}" style="width:200px;border-radius:26px">
</div>
<div class="foot" style="flex-direction:row;justify-content:center;gap:28px;padding-bottom:30px;flex-wrap:wrap">
  <div class="cta" style="font-size:34px;padding:14px 40px">GET A QUOTE &nbsp;→</div>
  <div class="sub">We set it up for you</div>
  <div class="contact" style="font-size:22px">${CONTACT}</div></div>`;

const heroA916 = `
<div style="margin-top:150px"><img class="logo" src="${logo}" style="height:76px"></div>
<div class="hd" style="margin-top:46px;font-size:40px;color:#d7f5ec;letter-spacing:.06em">Selling on <span class="g">WhatsApp?</span></div>
<div style="margin-top:18px">${heroHead(100)}</div>
<div class="hd y" style="margin-top:22px;font-size:40px">We customise it<br>for your business</div>
<div style="display:flex;gap:30px;align-items:center;margin-top:90px;width:100%;padding:0 50px">
  <div style="flex:1;display:flex;flex-direction:column;gap:14px">${card(0.9)}<div style="height:6px"></div>${checks}</div>
  <img class="phone" src="${img("phone-catalogue.png")}" style="width:330px">
</div>
<div class="foot" style="padding-bottom:120px;gap:20px">
  <div class="cta" style="font-size:48px;padding:24px 64px">GET A QUOTE &nbsp;→</div>
  <div class="sub" style="font-size:30px">We set it up for you</div>
  <div class="contact" style="font-size:26px">${CONTACT}</div></div>`;

// ---------- Flyer B: before / after ----------
const beforeAfter = `
<div style="position:absolute;inset:0 0 auto 0;height:560px;background:url(${img("photo-woman.png")}) center 30%/cover"></div>
<div style="position:absolute;inset:0 0 auto 0;height:560px;background:linear-gradient(180deg,rgba(4,12,11,.82) 0%,rgba(4,12,11,.55) 45%,rgba(8,51,44,.2) 75%,#0c5b4b 100%)"></div>
<div style="position:relative;margin-top:46px;display:flex;flex-direction:column;align-items:center">
  <span class="tag" style="background:#ff4b4b;color:#fff">Before</span>
  <div class="hd shadow" style="margin-top:22px;font-size:36px">Your chats are full of</div>
  <h1 class="shadow" style="font-size:78px;margin-top:8px">Orders<br>Payments<br><span class="r">Fake screenshots</span></h1>
</div>
<div style="position:relative;margin-top:36px;display:flex;flex-direction:column;align-items:center">
  <div class="hd shadow" style="font-size:36px">What if your business had its <span class="y">own system?</span></div>
  <span class="tag" style="background:#17c19a;color:#05231d;margin-top:22px">With Confirmly</span>
</div>
<div style="display:flex;gap:26px;margin-top:22px;align-items:flex-start">
  ${[["phone-chat.png", "Customers chat<br>on YOUR number"], ["phone-pay.png", "Pay right on<br>YOUR number"], ["phone-confirmed.png", "Payment confirmed<br>instantly"]]
    .map(([f, t]) => `<div style="display:flex;flex-direction:column;align-items:center;gap:14px;width:236px">
      <img class="phone" src="${img(f)}" style="width:196px;border-radius:24px"><div class="cap" style="font-size:22px;border-radius:18px;padding:10px 14px">${t}</div></div>`).join("")}
</div>${footer()}`;

// ---------- Flyer C: how it works ----------
const steps = [
  ["phone-chat.png", "Customers chat on YOUR number"],
  ["phone-catalogue.png", "Order from YOUR catalogue"],
  ["phone-pay.png", "Pay right on YOUR number"],
  ["phone-confirmed.png", "Payment confirmed instantly"],
  ["phone-receipt.png", "Receipt sent automatically"],
];
const howItWorks = `
<div style="margin-top:50px"><img class="logo" src="${logo}"></div>
<h1 class="shadow" style="margin-top:30px;font-size:74px">We customise it<br><span class="y">for your business</span></h1>
<div style="margin-top:18px;font-size:30px;font-weight:700;color:#d7f5ec">How it works on your own WhatsApp number</div>
<div style="display:flex;gap:12px;margin-top:56px;padding:0 20px;align-items:flex-start">
  ${steps.map(([f, t], i) => `<div style="display:flex;flex-direction:column;align-items:center;width:198px;gap:18px">
    <div style="width:56px;height:56px;border-radius:50%;background:#17c19a;color:#05231d;font-family:Along;font-weight:800;font-size:30px;display:flex;align-items:center;justify-content:center;box-shadow:0 8px 20px rgba(0,0,0,.3)">${i + 1}</div>
    <img class="phone" src="${img(f)}" style="width:196px;border-radius:24px">
    <div style="font-weight:700;font-size:25px;text-align:center;line-height:1.2">${t.replace("YOUR", '<span class="g">YOUR</span>')}</div></div>`).join("")}
</div>${footer()}`;

// ---------- Flyer D: dashboard ----------
const dashboard = `
<div style="margin-top:50px"><img class="logo" src="${logo}"></div>
<div class="hd shadow" style="margin-top:34px;font-size:56px">Your own private</div>
<h1 class="g shadow" style="font-size:118px;margin-top:4px">Dashboard</h1>
<div style="position:relative;width:1000px;height:520px;margin-top:34px">
  <img src="${img("dash-chats.png")}" style="position:absolute;right:0;top:0;width:760px;border-radius:18px;opacity:.9;box-shadow:0 20px 50px rgba(0,0,0,.45)">
  <img src="${img("dash-orders.png")}" style="position:absolute;left:0;bottom:0;width:800px;border-radius:18px;box-shadow:0 24px 60px rgba(0,0,0,.55)">
</div>
<div style="display:flex;gap:18px;margin-top:34px">${["Orders", "Payments", "Chats", "Staff"].map((p) => `<div class="pill">${p}</div>`).join("")}</div>
<div style="margin-top:18px;font-size:34px;font-weight:700;color:#d7f5ec">for you &amp; your staff</div>
${footer()}`;

// ---------- Flyer E: save the number ----------
const saveNumber = `
<div style="margin-top:50px"><img class="logo" src="${logo}"></div>
<h1 class="shadow" style="margin-top:30px;font-size:86px">They saved<br>your number.<br><span class="y">Not ours.</span></h1>
<div style="margin-top:22px;font-size:32px;font-weight:700;color:#d7f5ec;text-align:center;line-height:1.3">Customers order from your own WhatsApp number,<br>under your name and logo.</div>
<div style="margin-top:32px;width:640px;background:#fff;border-radius:36px;color:#111827;padding:30px 40px 28px;box-shadow:0 30px 70px rgba(0,0,0,.45);display:flex;flex-direction:column;align-items:center">
  <div class="av" style="width:130px;height:130px;font-size:54px">AS</div>
  <div style="margin-top:18px;font-family:Along;font-weight:800;font-size:48px;display:flex;align-items:center;gap:12px">Ada Styles ${tick}</div>
  <div style="font-size:30px;color:#374151;margin-top:4px">+234 803 ••• ••••</div>
  <div style="font-size:22px;color:#6b7280;margin-top:2px">WhatsApp Business · your number</div>
  <div style="display:flex;gap:16px;margin-top:26px;width:100%">
    <div style="flex:1;border:2px solid #e5e7eb;border-radius:18px;padding:16px;text-align:center;font-weight:700;font-size:26px;color:#0d8067">Message</div>
    <div style="flex:1;background:#17c19a;border-radius:18px;padding:16px;text-align:center;font-weight:700;font-size:26px;color:#fff">＋ Save contact</div>
  </div>
</div>
<div class="hd" style="margin-top:30px;font-size:34px;color:#fff">Every repeat order comes <span class="g">back to you.</span></div>
${footer()}`;

// ---------- Flyer F: the 2 a.m. order ----------
const bubble = (me, html, extra = "") => `<div style="align-self:${me ? "flex-end" : "flex-start"};max-width:78%;background:${me ? "#005c4b" : "#1f2c34"};color:#e9edef;border-radius:${me ? "18px 4px 18px 18px" : "4px 18px 18px 18px"};padding:12px 16px;font-size:21px;line-height:1.35;${extra}">${html}</div>`;
const time = (t) => `<div style="text-align:right;font-size:14px;color:#8696a0;margin-top:4px">${t}${" ✓✓"}</div>`;
const nightOrder = `
<div style="position:absolute;left:90px;top:40px;width:80px;height:80px;border-radius:50%;box-shadow:-20px 12px 0 0 #f2c14e;transform:rotate(-20deg)"></div>
<div style="margin-top:50px"><img class="logo" src="${logo}"></div>
<h1 class="shadow" style="margin-top:28px;font-size:80px">You were sleeping.<br><span class="g">Your number<br>was selling.</span></h1>
<div style="display:flex;gap:40px;align-items:center;margin-top:50px;padding:0 60px;width:100%">
  <div style="width:470px;flex:none;background:#0b141a;border-radius:44px;border:10px solid #111;box-shadow:0 30px 70px rgba(0,0,0,.5);overflow:hidden">
    <div style="display:flex;justify-content:space-between;padding:12px 26px 6px;font-size:18px;color:#e9edef"><b>02:14</b><span>▂▄▆ 🔋</span></div>
    <div style="display:flex;align-items:center;gap:12px;padding:8px 18px 12px;background:#1f2c34">
      <div class="av" style="width:46px;height:46px;font-size:19px">AS</div>
      <div style="font-weight:700;font-size:22px;color:#e9edef;display:flex;align-items:center;gap:8px">Ada Styles <span class="tick" style="width:22px;height:22px"><svg viewBox="0 0 24 24" style="width:14px;height:14px"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg></span></div>
    </div>
    <div style="display:flex;flex-direction:column;gap:10px;padding:18px 16px 22px">
      ${bubble(true, `Abeg I want 2 black polo, large, deliver Yaba${time("02:14")}`)}
      ${bubble(false, `<b>Order summary</b><br>2 × Classic Polo Shirt (L, Black)<br>Delivery: Yaba<br>Reply <b>YES</b> to confirm`)}
      ${bubble(true, `YES${time("02:15")}`)}
      ${bubble(false, `<span style="color:#25d366;font-weight:700">✓ Payment confirmed</span><br>Your receipt is ready 🧾`)}
    </div>
  </div>
  <div style="display:flex;flex-direction:column;gap:22px">
    ${["Customer chats on <span class=g>YOUR</span> number", "Orders from <span class=g>YOUR</span> catalogue", "Pays, and the payment is verified", "Receipt sent automatically"].map((t, i) => `<div style="display:flex;gap:16px;align-items:center"><div style="width:52px;height:52px;flex:none;border-radius:50%;background:#17c19a;color:#05231d;font-family:Along;font-weight:800;font-size:28px;display:flex;align-items:center;justify-content:center">${i + 1}</div><div style="font-weight:700;font-size:27px;line-height:1.2">${t}</div></div>`).join("")}
    <div class="hd y" style="font-size:30px;text-align:left;margin-top:8px">When you wake up,<br>it's in your dashboard.</div>
  </div>
</div>
${footer()}`;

// ---------- Flyer G: screenshots are not payment ----------
const screenshotNo = `
<div style="margin-top:50px"><img class="logo" src="${logo}"></div>
<h1 class="shadow" style="margin-top:30px;font-size:96px">Screenshots<br>are <span class="r">not</span> payment.</h1>
<div style="margin-top:20px;font-size:30px;font-weight:700;color:#d7f5ec;text-align:center;line-height:1.3">On your Confirmly number, an order is only marked paid<br>after the payment is verified with the provider.</div>
<div style="position:relative;width:1000px;height:560px;margin-top:30px">
  <div style="position:absolute;left:50px;top:60px;width:390px;background:#f3f4f6;border-radius:24px;padding:34px 30px;color:#111827;transform:rotate(-7deg);box-shadow:0 20px 50px rgba(0,0,0,.45);filter:saturate(.6)">
    <div style="width:84px;height:84px;border-radius:50%;background:#22c55e;margin:0 auto;display:flex;align-items:center;justify-content:center">${TICK.replace('viewBox', 'style="width:48px;height:48px" viewBox')}</div>
    <div style="text-align:center;font-weight:700;font-size:30px;margin-top:18px">Transfer Successful</div>
    <div style="text-align:center;font-family:Along;font-weight:800;font-size:52px;margin-top:8px">₦25,000.00</div>
    <div style="margin-top:22px;border-top:1px dashed #9ca3af;padding-top:16px;font-size:20px;color:#6b7280;line-height:1.7">Beneficiary: ••••••<br>Reference: ••••••••<br>Date: ••/••/••</div>
    <div style="position:absolute;left:50%;top:78%;transform:translate(-50%,-50%) rotate(-12deg);border:7px solid #ff4b4b;color:#ff4b4b;border-radius:16px;padding:4px 22px;font-family:Along;font-weight:800;font-size:52px;letter-spacing:.04em;background:rgba(255,255,255,.94);white-space:nowrap">NOT PROOF</div>
  </div>
  <div style="position:absolute;left:478px;top:200px;font-family:Along;font-weight:800;font-size:110px;color:#f2c14e;transform:rotate(-6deg)">→</div>
  <img class="phone" src="${img("phone-receipt.png")}" style="position:absolute;right:90px;top:0;width:262px;border-radius:28px">
  <div style="position:absolute;right:40px;top:380px;background:#17c19a;color:#05231d;border-radius:999px;padding:12px 28px;font-family:Along;font-weight:800;font-size:34px;display:flex;align-items:center;gap:12px;box-shadow:0 12px 30px rgba(0,0,0,.4)"><span class="tick" style="background:#05231d;width:36px;height:36px">${TICK}</span>VERIFIED</div>
</div>
<div class="hd" style="margin-top:22px;font-size:36px">No more <span class="y">“abeg check again”.</span></div>
${footer()}`;

// ---------- Flyer I: myth vs fact ----------
const myths = [
  ["Automation will make my shop feel like a robot.", "You can take over any chat in one tap. The bot steps aside the moment you type."],
  ["My customers will need a new app.", "No app. They order in the WhatsApp they already use, in English, Nigerian English or Pidgin."],
  ["Someone else will hold my money.", "Payments settle into your own bank account. Confirmly never holds a float."],
];
const mythFact = `
<div style="margin-top:50px"><img class="logo" src="${logo}"></div>
<h1 class="shadow" style="margin-top:30px;font-size:88px"><span class="r">Myth</span> vs <span class="g">fact</span></h1>
<div class="hd y" style="margin-top:12px;font-size:32px">Your own WhatsApp number on Confirmly</div>
<div style="display:flex;flex-direction:column;gap:32px;margin-top:54px;width:100%;padding:0 60px">
  ${myths.map(([m, f]) => `<div style="border-radius:26px;overflow:hidden;box-shadow:0 16px 40px rgba(0,0,0,.35)">
    <div style="background:rgba(3,18,16,.75);padding:18px 26px;display:flex;gap:16px;align-items:center">
      <span class="tag" style="background:#ff4b4b;color:#fff;font-size:20px;flex:none">Myth</span>
      <span style="font-size:27px;font-weight:700;color:#cbd5e1;text-decoration:line-through;text-decoration-color:#ff4b4b;text-decoration-thickness:3px">“${m}”</span></div>
    <div style="background:#fff;color:#111827;padding:18px 26px;display:flex;gap:16px;align-items:center">
      <span class="tag" style="background:#17c19a;color:#05231d;font-size:20px;flex:none">Fact</span>
      <span style="font-size:27px;font-weight:700;line-height:1.3">${f}</span></div></div>`).join("")}
</div>
${footer()}`;

const flyers = [
  ["own-number-save-the-number-4x5", 1080, 1350, saveNumber],
  ["own-number-2am-order-4x5", 1080, 1350, nightOrder],
  ["own-number-screenshots-4x5", 1080, 1350, screenshotNo],
  ["own-number-myth-vs-fact-4x5", 1080, 1350, mythFact],
  ["own-number-hero-4x5", 1080, 1350, heroA45],
  ["own-number-hero-1x1", 1080, 1080, heroA11],
  ["own-number-hero-story-9x16", 1080, 1920, heroA916],
  ["own-number-before-after-4x5", 1080, 1350, beforeAfter],
  ["own-number-how-it-works-4x5", 1080, 1350, howItWorks],
  ["own-number-dashboard-4x5", 1080, 1350, dashboard],
];

const only = process.env.ONLY;
for (const [name, w, h, body] of flyers) {
  if (only && !name.includes(only)) continue;
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>:root{--w:${w}px;--h:${h}px}${css}</style></head><body>${body}</body></html>`;
  const file = path.join(tmp, `${name}.html`);
  fs.writeFileSync(file, html);
  const out = path.join(outDir, `${name}.png`);
  fs.rmSync(out, { force: true });
  // Each render gets its own profile: on Windows, Edge hands a second launch
  // on the same profile to the still-running first one and drops it.
  execFileSync(browser, [
    "--headless=new", `--user-data-dir=${path.join(tmp, `profile-${name}`)}`, "--no-first-run", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
    `--window-size=${w},${h}`, "--virtual-time-budget=4000", `--screenshot=${out}`, `file:///${file.replace(/\\/g, "/")}`,
  ], { stdio: "ignore", timeout: 60000 });
  // The browser may return before the screenshot lands: wait for it.
  const until = Date.now() + 60000;
  while (!fs.existsSync(out) && Date.now() < until) await new Promise((r) => setTimeout(r, 250));
  await new Promise((r) => setTimeout(r, 500));
  console.log(fs.existsSync(out) ? "wrote" : "FAILED", out);
}
await new Promise((r) => setTimeout(r, 3000));
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* profiles may still be locked */ }
