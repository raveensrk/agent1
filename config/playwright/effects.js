// Draws every playwright-cli action on the page, so a person watching the
// browser window sees what happens: a pointer that glides with a faint line
// behind it, a box round the target, a ripple on a click, key caps, scroll
// arrows and a label that names the action.
//
// Loaded for each tab by ~/.playwright/cli.config.json (browser.initPage), which
// ~/repos/agent1/install.py installs. Headless browsers get no effects and no delay.
// playwright-cli has a pointer and labels of its own (video-show-actions); this
// file adds the rest by wrapping the page methods its commands call, so an update
// of the tool may stop an effect. An effect that fails or hangs never stops the
// action. Text for a password field is drawn as dots.
//
// It also writes to the page's console what playwright-cli leaves out about
// downloads, headless too: a download that failed, and, in a browser the tool is
// attached to through its extension, each one that finished. `playwright-cli
// console` prints it.
//
// Env, read when a browser opens:
// - PW_FX_MS, how long the pointer takes to reach its target (default 700); 0
//   turns every effect off.
// - PW_FX_CARD, a JSON file that says why each action is done. The label becomes a
//   card with the goal, the reason, the action and its result, redrawn when the file
//   changes. ~/repos/agent1/skills/browser-pilot/scripts/browse writes it.
const fs = process.getBuiltinModule('fs');
const SPEED = Number(process.env.PW_FX_MS ?? 700), CARD = process.env.PW_FX_CARD;

// Runs inside the page.
function draw(o) {
	const Y = '#ffd60a', D = '#1b1f27', NS = 'http://www.w3.org/2000/svg';
	let fx = window.__pwfx;
	if (!fx || !fx.host.isConnected) {
		const host = document.createElement('div');
		host.setAttribute('aria-hidden', 'true');
		host.popover = 'manual';
		host.style.cssText = 'all:initial;position:fixed;inset:0;width:100vw;height:100vh;margin:0;padding:0;border:0;background:none;pointer-events:none;overflow:hidden;z-index:2147483647';
		const root = host.attachShadow({ mode: 'closed' });
		const svg = document.createElementNS(NS, 'svg');
		svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
		const caps = document.createElement('div');
		caps.style.cssText = 'position:absolute;left:0;right:0;bottom:60px;display:flex;gap:7px;justify-content:center';
		root.append(svg, caps);
		document.documentElement.append(host);
		Object.defineProperty(window, '__pwfx', { value: fx = { host, svg, caps }, configurable: true, enumerable: false });
	}
	const { host, svg, caps } = fx;
	try { host.hidePopover(); } catch {}
	try { host.showPopover(); } catch {}
	const el = (n, a, p = svg) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); p.append(e); return e; };
	const both = (n, a, w) => [el(n, { fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', ...a, stroke: D, 'stroke-width': w + 3 }), el(n, { fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', ...a, stroke: Y, 'stroke-width': w })];
	const gone = (e, ms, delay = 0) => e.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, delay, fill: 'forwards' }).finished.then(() => e.remove(), () => e.remove());
	const cursor = p => {
		if (!fx.cur) {
			fx.cur = el('g', {});
			el('path', { d: 'M0 0V20L5 15.5 8.5 23 12 21.4 8.6 14H15Z', fill: Y, stroke: D, 'stroke-width': 1.6, 'stroke-linejoin': 'round' }, fx.cur);
		}
		svg.append(fx.cur);
		fx.cur.setAttribute('transform', `translate(${p.x} ${p.y})`);
	};
	const cap = (text, last, box) => {
		const c = document.createElement('div');
		c.textContent = text.length > 60 ? text.slice(0, 59) + '…' : text;
		c.style.cssText = `font:600 16px system-ui;padding:8px 13px;border-radius:9px;white-space:nowrap;border:1px solid ${last ? D : '#777'};background:${last ? Y : D};color:${last ? D : '#fff'}`;
		box.append(c);
		return c;
	};
	if (o.clear) { host.remove(); delete window.__pwfx; return; }
	if (o.at) cursor(o.at);
	if (o.card) {
		const { goal, why, action, result, id } = o.card;
		if (!fx.card) {
			fx.card = document.createElement('div');
			fx.card.style.cssText = `position:absolute;left:50%;translate:-50% 0;box-sizing:border-box;width:min(600px,calc(100vw - 32px));padding:11px 16px 12px;border-radius:12px;background:${D}f2;border:1px solid ${Y}90;border-left:5px solid ${Y};box-shadow:0 12px 40px #0008;font:15px/1.4 system-ui;color:#f2f2f2`;
			for (const css of [`color:${Y};font-size:13px;font-weight:600`, 'margin-top:2px;font-size:16px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere', `margin-top:7px;width:fit-content;max-width:100%;box-sizing:border-box;padding:2px 10px;border-radius:7px;background:${Y};color:${D};font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis`, 'margin-top:7px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere']) {
				const line = document.createElement('div');
				line.style.cssText = css;
				line.shown = line.style.display;
				fx.card.append(line);
			}
			caps.parentNode.append(fx.card);
		}
		[goal, why, action, result].forEach((text, n) => { const line = fx.card.children[n]; line.textContent = text || ''; line.style.display = text ? line.shown : 'none'; });
		if (o.label) fx.card.children[2].animate([{ boxShadow: `0 0 0 0 ${Y}` }, { boxShadow: `0 0 0 9px ${Y}00` }], { duration: 600, iterations: 2 });
		// Out of the way of the target, and back at the top for the next action.
		const p = o.to || o.at, t = o.box || (p && { x: p.x, y: p.y, width: 1, height: 1 });
		if (fx.for !== id) { fx.for = id; fx.low = false; }
		const place = low => { fx.card.style.top = low ? 'auto' : '14px'; fx.card.style.bottom = low ? '116px' : 'auto'; };
		place(false);
		if (t && (o.to || o.box)) { const c = fx.card.getBoundingClientRect(); fx.low = t.y < c.bottom + 12 && t.x < c.right + 12 && t.x + t.width > c.left - 12; }
		place(fx.low);
	} else if (o.label) { fx.tag?.remove(); fx.tag = cap(o.label, true, host.isConnected ? caps.parentNode : caps); fx.tag.style.position = 'absolute'; fx.tag.style.left = '50%'; fx.tag.style.top = '16px'; fx.tag.style.translate = '-50% 0'; gone(fx.tag, 300, 1600); }
	if (o.box) { const b = o.box; for (const e of both('rect', { x: b.x - 5, y: b.y - 5, width: b.width + 10, height: b.height + 10, rx: 9 }, 3)) gone(e, 300, o.ms + 500); }
	if (o.ring) for (let i = 0; i < o.ring; i++) for (const e of both('circle', { cx: o.at.x, cy: o.at.y, r: 10 }, 4)) e.animate([{ r: '10px', opacity: 1 }, { r: '32px', opacity: 0 }], { duration: 500, delay: i * 180, fill: 'both' }).finished.then(() => e.remove());
	if (o.scroll) {
		const [dx, dy] = o.scroll, turn = Math.abs(dy) >= Math.abs(dx) ? (dy >= 0 ? 0 : 180) : (dx > 0 ? -90 : 90);
		const g = el('g', { transform: `translate(${o.at.x + 50} ${o.at.y}) rotate(${turn})` });
		for (let n = 0; n < 3; n++) for (const e of both('path', { d: `M-18 ${n * 26 - 33}L0 ${n * 26 - 18}L18 ${n * 26 - 33}` }, 5)) { g.append(e); e.animate([{ opacity: .2 }, { opacity: 1 }, { opacity: .2 }], { duration: 500, delay: n * 130, iterations: 2, fill: 'both' }); }
		gone(g, 200, 1200);
	}
	if (o.keys) {
		for (const c of caps.children) { c.style.background = D; c.style.color = '#fff'; }
		for (const k of o.keys) cap(k, true, caps);
		while (caps.children.length > 12) caps.firstChild.remove();
		clearTimeout(fx.off); fx.off = setTimeout(() => caps.replaceChildren(), 1800);
	}
	if (o.scan) {
		const bar = document.createElement('div');
		bar.style.cssText = `position:absolute;left:0;right:0;top:0;height:90px;background:linear-gradient(transparent,${Y}30);border-bottom:1px solid ${Y}90`;
		caps.parentNode.append(bar);
		bar.animate([{ transform: 'translateY(-90px)' }, { transform: 'translateY(100vh)' }], { duration: 600, easing: 'ease-in-out' }).finished.then(() => bar.remove());
	}
	if (o.flash) { const f = document.createElement('div'); f.style.cssText = 'position:absolute;inset:0;background:#fff'; caps.parentNode.append(f); f.animate([{ opacity: .7 }, { opacity: 0 }], 400).finished.then(() => f.remove()); }
	if (!o.to) return;
	// Glide along a bent path. The line behind the pointer is thin, see-through and
	// fades towards its start. The dark one under it keeps it visible on white.
	const a = o.from, z = o.to, bend = { x: (a.x + z.x) / 2 - (z.y - a.y) * .15, y: (a.y + z.y) / 2 + (z.x - a.x) * .15 };
	const d = o.drag ? `M${a.x} ${a.y}L${z.x} ${z.y}` : `M${a.x} ${a.y}Q${bend.x} ${bend.y} ${z.x} ${z.y}`;
	const trail = el('g', { fill: 'none', 'stroke-linecap': 'round' }), start = performance.now();
	const lines = [[D, 4.5, .3], [Y, 2, o.drag ? .8 : .5]].map(([color, width, strength], n) => {
		const id = `t${fx.n = (fx.n || 0) + 1}`, fade = el('linearGradient', { id, gradientUnits: 'userSpaceOnUse', x1: a.x, y1: a.y, x2: z.x, y2: z.y }, trail);
		el('stop', { offset: 0, 'stop-color': color, 'stop-opacity': o.drag ? strength / 2 : 0 }, fade);
		el('stop', { offset: 1, 'stop-color': color, 'stop-opacity': strength }, fade);
		return el('path', { d, stroke: `url(#${id})`, 'stroke-width': width }, trail);
	});
	const len = lines[0].getTotalLength();
	return new Promise(done => {
		const step = now => {
			const t = Math.max(0, Math.min(1, (now - start) / o.ms)), e = t < .5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
			for (const l of lines) l.setAttribute('stroke-dasharray', `${len * e} ${len + 9}`);
			cursor(lines[0].getPointAtLength(len * e));
			if (t < 1) return requestAnimationFrame(step);
			gone(trail, 450, 100);
			done();
		};
		requestAnimationFrame(step);
	});
}

const state = new WeakMap();
const S = page => { if (!state.has(page)) state.set(page, { at: { x: 40, y: 40 }, down: false }); return state.get(page); };
const run = new WeakMap(); // each page's own evaluate, before it is wrapped
let card = null; // what PW_FX_CARD holds now, with the action as it was drawn
function readCard() {
	try {
		const next = JSON.parse(fs.readFileSync(CARD, 'utf8'));
		if (next.id !== card?.id) card = next;
		else if (!card.raw) card = { ...next, action: card.action, named: card.named };
	} catch { card = null; }
}
// The card for this drawing. A label names the action; one that comes after the
// command ended was made without a reason, unless the page itself caused it.
function cardFor(o) {
	if (!CARD) return null;
	readCard();
	if (o.label && !(o.scan && card?.named)) {
		const [dx, dy] = o.scroll || [], way = dy > 0 ? ' down' : dy < 0 ? ' up' : dx > 0 ? ' right' : dx < 0 ? ' left' : '';
		const action = o.label + way + (o.target ? ` · ${o.target}` : '');
		if (!card || (card.done && !o.event)) card = { id: card?.id, goal: card?.goal, why: '⚠️ The agent gave no reason', done: true, raw: true };
		card.action = action;
		card.named = true;
	}
	return card;
}
function show(page, o) {
	S(page).last = Date.now();
	o = { ...o, card: cardFor(o) };
	const drawn = (run.get(page) || page.evaluate.bind(page))(draw, { ms: SPEED, ...o }).catch(() => {});
	return Promise.race([drawn, new Promise(r => setTimeout(r, SPEED + 1500))]);
}
// The tool also reads the page after most actions. Only a read on its own is drawn,
// and it is not waited for.
const read = (page, label) => { if (Date.now() - (S(page).last || 0) > 1500) show(page, { at: S(page).at, scan: true, label }); };
async function glide(page, to, o = {}) {
	const s = S(page), from = s.at;
	s.at = to;
	await show(page, { ...o, from, to, drag: o.drag || s.down });
}
const centre = b => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
async function boxOf(locator) {
	try { await locator.scrollIntoViewIfNeeded({ timeout: 1000 }); return await locator.boundingBox({ timeout: 1000 }); } catch { return null; }
}
// What a person would call this element: never what is typed in it.
const nameOf = l => l.evaluate(e => {
	const text = e.getAttribute('aria-label') || e.labels?.[0]?.innerText || e.placeholder || (/^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) ? (/^(submit|button|reset)$/.test(e.type) ? e.value : e.name) : e.innerText || e.title || e.alt) || '';
	return text.trim().split('\n')[0].slice(0, 50);
}, null, { timeout: 1000 }).catch(() => '');
const secret = l => l.evaluate(e => e.type === 'password', null, { timeout: 1000 }).catch(() => true);

function patchLocator(proto) {
	if (proto.__pwfx) return;
	proto.__pwfx = true;
	const wrap = (name, label, after) => {
		const old = proto[name];
		if (!old) return;
		proto[name] = async function (...args) {
			const page = this.page(), box = await boxOf(this);
			if (box) {
				await glide(page, centre(box), { box, label: await label(this, args), target: CARD && await nameOf(this) });
				if (after) await show(page, { at: S(page).at, ...after(args) });
			}
			return old.apply(this, args);
		};
	};
	const text = async (l, a) => await secret(l) ? '••••••' : JSON.stringify(a[0]);
	wrap('click', (l, a) => a[0]?.button === 'right' ? 'Right-click' : 'Click', () => ({ ring: 1 }));
	wrap('dblclick', () => 'Double-click', () => ({ ring: 2 }));
	wrap('hover', () => 'Hover');
	wrap('check', () => 'Check', () => ({ ring: 1 }));
	wrap('uncheck', () => 'Uncheck', () => ({ ring: 1 }));
	wrap('fill', async (l, a) => `Fill ${await text(l, a)}`, () => ({ ring: 1 }));
	wrap('pressSequentially', async (l, a) => `Type ${await text(l, a)}`);
	wrap('press', (l, a) => `Press ${a[0]}`, a => ({ keys: [a[0]] }));
	wrap('selectOption', (l, a) => `Select ${[].concat(a[0]).join(', ')}`, () => ({ ring: 1 }));
	wrap('drop', () => 'Drop files or data here', () => ({ ring: 1 }));
	wrap('setInputFiles', () => 'Upload');
	for (const name of ['ariaSnapshot', 'ariaSnapshotJSON']) {
		const old = proto[name];
		if (old) proto[name] = function (...args) { read(this.page(), 'Read part of the page'); return old.apply(this, args); };
	}
	const shot = proto.screenshot;
	proto.screenshot = async function (...args) {
		const page = this.page();
		await show(page, { clear: true });
		const r = await shot.apply(this, args);
		await show(page, { at: S(page).at, box: await boxOf(this), flash: true, label: 'Screenshot of this part' });
		return r;
	};
	const drag = proto.dragTo;
	proto.dragTo = async function (target, ...rest) {
		const page = this.page(), a = await boxOf(this), b = await boxOf(target);
		if (a && b) {
			await glide(page, centre(a), { box: a, label: 'Drag', target: CARD && await nameOf(this) });
			await show(page, { at: centre(a), ring: 1 });
			await glide(page, centre(b), { box: b, label: 'Drop here', drag: true, target: CARD && await nameOf(target) });
		}
		return drag.call(this, target, ...rest);
	};
}

// Calls back with (name, error, attached) when a download ends; error is null when
// it worked. An attached browser sends no `download` event, so there the page's own
// debugger connection is read. That is private to Playwright: with an update that
// moves it, downloads in an attached browser go unreported again.
function onDownload(page, begin, end) {
	let normal = false;
	page.on('download', async d => {
		normal = true;
		begin(d.suggestedFilename());
		end(d.suggestedFilename(), await d.failure().catch(() => 'stopped'), false);
	});
	const client = page._connection?.toImpl?.(page)?.delegate?._mainFrameSession?._client, names = {};
	client?.on('Page.downloadWillBegin', e => { names[e.guid] = e.suggestedFilename; });
	client?.on('Page.downloadProgress', e => {
		const name = names[e.guid];
		if (e.state === 'inProgress' || !name) return;
		delete names[e.guid];
		// A launched browser sends both kinds; give its `download` event time to come first.
		setTimeout(() => { if (!normal) end(name, e.state === 'completed' ? null : e.state, true); }, 300);
	});
}

function wire(page) {
	run.set(page, page.evaluate.bind(page));
	patchLocator(Object.getPrototypeOf(page.locator('html')));
	const before = (obj, name, fx) => { const old = obj[name]?.bind(obj); if (old) obj[name] = async (...a) => { await fx(...a); return old(...a); }; };
	const after = (name, label) => { const old = page[name].bind(page); page[name] = async (...a) => { const r = await old(...a); await show(page, { at: s.at, label: label(...a) }); return r; }; };
	const { mouse, keyboard } = page, s = S(page);
	const press = (label, o) => show(page, { at: s.at, ring: 1, label, ...o });
	before(mouse, 'move', (x, y) => glide(page, { x, y }, { label: s.down ? 'Drag' : 'Move' }));
	before(mouse, 'click', async (x, y) => { await glide(page, { x, y }, { label: 'Click' }); await press('Click'); });
	before(mouse, 'down', () => { s.down = true; return press('Mouse down'); });
	before(mouse, 'up', () => { s.down = false; return press('Mouse up'); });
	before(mouse, 'wheel', (dx, dy) => show(page, { at: s.at, scroll: [dx, dy], label: 'Scroll' }).then(() => new Promise(r => setTimeout(r, SPEED))));
	const hidden = () => run.get(page)(() => document.activeElement?.type === 'password').catch(() => true);
	before(keyboard, 'press', async k => { const h = k.length === 1 && await hidden(); return show(page, { keys: [h ? '•' : k], label: h ? 'Press •' : `Press ${k}` }); });
	before(keyboard, 'down', async k => show(page, { keys: [`${k.length === 1 && await hidden() ? '•' : k} ↓`] }));
	before(keyboard, 'up', async k => show(page, { keys: [`${k.length === 1 && await hidden() ? '•' : k} ↑`] }));
	before(keyboard, 'type', async t => { const h = await hidden(); return show(page, { keys: h ? ['••••••'] : [...t].slice(-12), label: h ? 'Type ••••••' : `Type ${JSON.stringify(t)}` }); });
	after('goto', u => { try { return `Open ${new URL(u).host || u}`; } catch { return 'Open page'; } });
	after('reload', () => 'Reload');
	after('goBack', () => 'Back');
	after('goForward', () => 'Forward');
	after('bringToFront', () => 'Switch to this tab');
	const reads = (name, label) => { const old = page[name]?.bind(page); if (old) page[name] = (...a) => { read(page, label); return old(...a); }; };
	reads('ariaSnapshot', 'Search the page');
	reads('ariaSnapshotJSON', 'Read the page');
	reads('evaluate', 'Run a script');
	const shot = page.screenshot.bind(page);
	page.screenshot = async (...a) => { await show(page, { clear: true }); const r = await shot(...a); await show(page, { at: s.at, flash: true, label: 'Screenshot' }); return r; };
	page.on('filechooser', c => { const old = c.setFiles.bind(c); c.setFiles = async (f, ...a) => { await show(page, { at: s.at, label: `Upload ${[].concat(f).map(p => String(p.name || p).split('/').pop()).join(', ')}` }); return old(f, ...a); }; });
	page.on('domcontentloaded', () => { show(page, { at: s.at }); });
}

export default async ({ page }) => {
	const drawn = SPEED && !page.context().browser()?._options?.headless;
	const label = text => { if (drawn) show(page, { at: S(page).at, label: text, event: true }); };
	try {
		if (drawn) wire(page);
		if (drawn && CARD) {
			const changed = () => show(page, { at: S(page).at });
			fs.watchFile(CARD, { interval: 100, persistent: false }, changed);
			page.on('close', () => fs.unwatchFile(CARD, changed));
		}
		onDownload(page, name => label(`Downloading ${name}`), (name, error, attached) => {
			label(`${error ? 'Download failed:' : 'Downloaded'} ${name}`);
			const text = error ? `Download failed: ${name} (${error})` : `Downloaded ${name} to the browser's download folder`;
			if (error || attached) (run.get(page) || page.evaluate.bind(page))(([kind, t]) => console[kind](t), [error ? 'error' : 'log', text]).catch(() => {});
		});
	} catch (e) { console.error('playwright effects are off:', e.message); }
};
