import {draftReply} from './ai-adapter.mjs';
import {readFileSync} from 'node:fs';
import {publishedInventoryContext} from './inventory-context.mjs';

const widget = readFileSync(new URL('./website-chat.js', import.meta.url));
const origins = new Set(['https://www.soundautoandfinance.com', 'https://soundautoandfinance.com']);
const perVisitor = new Map();
const perDay = {day: -1, requests: 0};
let windowStart = 0;
let active = 0;
const inventoryUrl = 'https://www.soundautoandfinance.com/view-inventory';
let inventoryCache;
let inventoryRefresh;

export function parseWebsiteInventory(html) {
  const vehicles = new Map();
  const panels = html.split(/<div\b[^>]*\bclass="[^"]*\binventory-panel\b[^"]*"/i).slice(1, 101);
  for (const panel of panels) {
    const attributes = panel.slice(0, panel.indexOf('>'));
    const id = attributes.match(/\bdata-id="([a-f0-9]{32})"/i)?.[1];
    const title = attributes.match(/\bdata-displaytitle="([^"]+)"/i)?.[1]
      ?.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
    const url = panel.match(/\bhref="(https:\/\/www\.soundautoandfinance\.com\/vehicle-details\/[a-z0-9-]+)"/i)?.[1];
    const price = panel.match(/\binternetpricelabel\b[^>]*>\s*Internet Price\s*<\/div>\s*<div[^>]*>\s*<b>\s*<span[^>]*>\$<\/span>\s*([\d,]+)\s*<\/b>/i)?.[1];
    const mileage = panel.match(/<span\b[^>]*\bclass="mileage"[^>]*>\s*([\d,]+)\s+miles\s*<\/span>/i)?.[1];
    if (id && title && url?.endsWith(id) && price && mileage) {
      vehicles.set(id, {id, title, url, price: Number(price.replaceAll(',', '')), mileage: Number(mileage.replaceAll(',', ''))});
    }
  }
  return [...vehicles.values()];
}

async function websiteInventory() {
  if (inventoryCache?.expiresAt > Date.now()) return inventoryCache.vehicles;
  if (!inventoryRefresh) {
    inventoryRefresh = (async () => {
      try {
        const response = await fetch(inventoryUrl, {signal: AbortSignal.timeout(3500), redirect: 'error'});
        if (!response.ok) throw Error('Inventory page unavailable');
        const listings = parseWebsiteInventory(await response.text());
        const now = Date.now();
        const {vehicles} = publishedInventoryContext({source: inventoryUrl, observedAt: now, vehicles: listings}, now);
        inventoryCache = {expiresAt: now + (vehicles.length ? 300000 : 30000), vehicles};
      } catch {
        inventoryCache = {expiresAt: Date.now() + 30000, vehicles: []};
      }
      return inventoryCache.vehicles;
    })().finally(() => { inventoryRefresh = undefined; });
  }
  return inventoryRefresh;
}

export async function websiteChat(req, res, path, load, json) {
  if (path === '/website-chat.js' && req.method === 'GET') {
    res.writeHead(200, {'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=300'});
    res.end(widget);
    return true;
  }
  if (path !== '/api/website-chat') return false;
  const origin = req.headers.origin;
  if (!origins.has(origin)) {
    json(res, 403, {error: 'Origin rejected'});
    return true;
  }
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type'});
    res.end();
    return true;
  }
  if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') {
    json(res, 400, {error: 'Expected a JSON chat request'});
    return true;
  }
  try {
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 16384) {
        json(res, 413, {error: 'Message is too long'});
        return true;
      }
      chunks.push(chunk);
    }
    const {messages} = JSON.parse(Buffer.concat(chunks));
    if (!Array.isArray(messages) || !messages.length || messages.length > 9 ||
        !messages.every((m, i) => typeof m?.body === 'string' && m.body.trim() &&
          m.body.length <= 800 && m.direction === (i % 2 ? 'out' : 'in')) ||
        messages.at(-1).direction !== 'in') {
      json(res, 400, {error: 'Invalid conversation'});
      return true;
    }
    const now = Date.now();
    const day = Math.floor(now / 86400000);
    if (perDay.day !== day) Object.assign(perDay, {day, requests: 0});
    if (now - windowStart >= 600000) {
      windowStart = now;
      perVisitor.clear();
    }
    const visitor = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',').at(-1).trim();
    const requests = perVisitor.get(visitor) || 0;
    if (active >= 4 || requests >= 12 || perDay.requests >= 200) {
      json(res, 429, {error: 'Chat is busy. Please use the contact link to reach the team.'});
      return true;
    }
    perVisitor.set(visitor, requests + 1);
    perDay.requests++;
    active++;
    try {
      const inventory = await websiteInventory();
      const reply = await draftReply({
        settings: {name: 'Sound Auto and Finance', timezone: 'America/Los_Angeles'},
        inventory,
        conversation: messages.map(({direction, body}) => ({direction, body}))
      }, fetch, {website: true});
      json(res, 200, {text: reply.text.slice(0, 800)});
    } catch {
      json(res, 503, {error: 'Chat is unavailable. Please use the contact link to reach the team.'});
    } finally {
      active--;
    }
  } catch {
    json(res, 400, {error: 'Invalid chat request'});
  }
  return true;
}
