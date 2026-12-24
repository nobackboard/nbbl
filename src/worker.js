// nbbl-site Worker: static assets (ASSETS binding) + /api/contact port of nobackboard/nbbl api/contact.js
const HUBSPOT_DEFAULT_PORTAL_ID = '247117755';
const HUBSPOT_DEFAULT_FORM_GUID = 'e51254fe-9f3f-4de3-93b9-875abb686ba7';
// Every contact-form submission is emailed here.
const CONTACT_TO = ['members@nobackboard.com'];
const DEFAULT_FROM = 'NBBL Website <contact@thecpi.network>';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      ...CORS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Strict-Transport-Security': 'max-age=63072000',
    },
  });
}

function getCookie(request, name) {
  const header = request.headers.get('cookie');
  if (!header) return '';
  const match = header.split(';').map((p) => p.trim()).find((p) => p.startsWith(`${name}=`));
  if (!match) return '';
  try {
    return decodeURIComponent(match.slice(name.length + 1));
  } catch {
    return '';
  }
}

const HUBSPOT_PAGE_NAME = 'NBBL | NBBL Showcase Gym — Gilbert, Arizona';

/**
 * Submits Join the Movement data to HubSpot's PUBLIC (unauthenticated) Forms endpoint.
 * No Authorization header: the NBBL private app token lacks the `forms` scope (403),
 * so the forms submit uses no token. HUBSPOT_PRIVATE_APP_TOKEN (optional) is used only by
 * syncHubSpotMessage below for the CRM message/note write.
 */
async function syncHubSpotForm(env, request, { name, email, message, hutk }) {
  const portalId = env.HUBSPOT_PORTAL_ID || HUBSPOT_DEFAULT_PORTAL_ID;
  const formGuid = env.HUBSPOT_FORM_GUID || HUBSPOT_DEFAULT_FORM_GUID;
  const url = `https://api.hsforms.com/submissions/v3/integration/submit/${portalId}/${formGuid}`;
  const fullName = String(name || '').trim().slice(0, 100);
  const fields = [
    ...(fullName ? [{ name: 'firstname', value: fullName }] : []),
    { name: 'email', value: email },
    ...(message ? [{ name: 'message', value: message }] : []),
  ];
  const referer = request.headers.get('referer') || '';
  let pageUri = '';
  try {
    pageUri = referer ? new URL(referer).toString() : new URL('/', request.url).toString();
  } catch {
    pageUri = new URL('/', request.url).toString();
  }
  const context = { pageUri, pageName: HUBSPOT_PAGE_NAME };
  if (hutk) context.hutk = hutk;
  const ip = request.headers.get('cf-connecting-ip');
  if (ip) context.ipAddress = ip;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields, context }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error('[contact] HubSpot Forms API response:', res.status, JSON.stringify(body));
    throw new Error(body.message || body.error || `HubSpot form submission failed (${res.status})`);
  }
  return body;
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/**
 * Writes the visitor's message onto the contact via the CRM API (private app token,
 * contacts read/write). The collected form e51254fe can't carry `message`, so this
 * runs after the public forms submit. Sets ONLY `message` (never firstname), then adds
 * a Note (scope: crm.objects.contacts.write) associated to the contact so history
 * isn't overwritten. Returns 'ok' | 'failed' | 'skipped'. Never throws.
 */
async function syncHubSpotMessage(env, { name, email, message }) {
  const token = env.HUBSPOT_PRIVATE_APP_TOKEN;
  if (!message || !token) return 'skipped';
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  try {
    const up = await fetch('https://api.hubapi.com/crm/v3/objects/contacts/batch/upsert', {
      method: 'POST',
      headers,
      body: JSON.stringify({ inputs: [{ idProperty: 'email', id: email, properties: { message: message.slice(0, 65000) } }] }),
    });
    const upBody = await up.json().catch(() => ({}));
    if (!up.ok) {
      console.error('[contact] HubSpot message upsert failed:', up.status, JSON.stringify(upBody).slice(0, 500));
      return 'failed';
    }
    const contactId = upBody && upBody.results && upBody.results[0] && upBody.results[0].id;
    if (contactId) {
      const noteBody = `<p><strong>Website contact form (nobackboard.com)</strong></p><p>Name: ${escapeHtml(name)}<br>Email: ${escapeHtml(email)}</p><p>${escapeHtml(message).replace(/\n/g, '<br>')}</p>`;
      const nr = await fetch('https://api.hubapi.com/crm/v3/objects/notes', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          properties: { hs_timestamp: new Date().toISOString(), hs_note_body: noteBody },
          associations: [{ to: { id: contactId }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 202 }] }],
        }),
      });
      if (!nr.ok) {
        const nb = await nr.json().catch(() => ({}));
        console.error('[contact] HubSpot note create failed (message property still saved):', nr.status, JSON.stringify(nb).slice(0, 500));
      }
    }
    return 'ok';
  } catch (err) {
    console.error('[contact] HubSpot message sync error:', err && err.message ? err.message : err);
    return 'failed';
  }
}

async function handleContact(request, env) {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        ...CORS,
        'Cache-Control': 'public, max-age=0, must-revalidate',
        'Strict-Transport-Security': 'max-age=63072000',
      },
    });
  }
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  let body;
  try {
    const raw = await request.text();
    body = raw ? JSON.parse(raw) : {};
  } catch {
    return json({ error: 'Invalid JSON body.' }, 400);
  }
  if (!body || typeof body !== 'object') body = {};

  const name = String(body.name || '').trim();
  const email = String(body.email || '').trim();
  const message = String(body.message || '').trim();
  const honeypot = String(body._gotcha || '').trim();
  const hutk = getCookie(request, 'hubspotutk');

  if (honeypot) return json({ ok: true });
  if (!name || !email) return json({ error: 'Name and email are required.' }, 400);
  if (!env.RESEND_API_KEY) return json({ error: 'Email service is not configured.' }, 500);

  const to = CONTACT_TO;
  const text = [`Name: ${name}`, `Email: ${email}`, '', 'Message:', message || '(none)'].join('\n');

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: env.RESEND_FROM_EMAIL || DEFAULT_FROM,
        to,
        reply_to: email,
        subject: `NBBL Stay in Touch — ${name}`,
        text,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return json({ error: data.message || 'Failed to send email.' }, 500);

    let hubspotSync = 'failed';
    try {
      await syncHubSpotForm(env, request, { name, email, message, hutk });
      hubspotSync = 'ok';
    } catch (err) {
      console.error('[contact] HubSpot sync failed:', err && err.message ? err.message : err);
    }
    const hubspotMessage = await syncHubSpotMessage(env, { name, email, message });
    return json({ ok: true, id: data && data.id, hubspotSync, hubspotMessage });
  } catch (err) {
    return json({ error: (err && err.message) || 'Failed to send email.' }, 500);
  }
}

// ---- /api/360-notify: 360 Edition "Notify me" sign-ups (nobackboard.com/360) ----
// 1. With HUBSPOT_PRIVATE_APP_TOKEN: creates the contact as a marketing contact (hs_marketable_status),
//    falling back to a plain create if HubSpot refuses that property, or finds the contact if it exists.
// 2. Submits to HubSpot's public Forms endpoint on page "nobackboard.com/360" (form HUBSPOT_360_FORM_GUID
//    if set, otherwise the site's collected form), so sign-ups can be listed by form-submission page.
// 3. Adds a Note (piece wanted, consent, UTM tags) to the contact.
// 4. Emails the visitor a confirmation (with the free fan account link) and the team a notice, via Resend.
const NOTIFY_360_PAGE_NAME = 'NBBL | 360 Edition — Notify Me';
const NOTIFY_360_INTERESTS = ['UHoop Set', 'Jersey', 'Hoodie', 'Tee'];
const NOTIFY_360_FAN_URL = 'https://nobackboard.com/fan';

async function hubspot360Contact(token, email, firstname) {
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const base = { email, ...(firstname ? { firstname } : {}) };
  const create = (properties) =>
    fetch('https://api.hubapi.com/crm/v3/objects/contacts', { method: 'POST', headers, body: JSON.stringify({ properties }) });
  let res = await create({ ...base, hs_marketable_status: 'true' });
  let body = await res.json().catch(() => ({}));
  if (res.ok) return { id: body.id, marketing: 'set', created: true };
  if (res.status === 409) {
    const m = String(body.message || '').match(/Existing ID:\s*(\d+)/);
    return { id: m ? m[1] : null, marketing: 'existing-contact', created: false };
  }
  // HubSpot refused the marketing status (read-only on this account): create the contact without it.
  console.error('[360-notify] marketing-status create refused:', res.status, JSON.stringify(body).slice(0, 300));
  res = await create(base);
  body = await res.json().catch(() => ({}));
  if (res.ok) return { id: body.id, marketing: 'refused', created: true };
  if (res.status === 409) {
    const m = String(body.message || '').match(/Existing ID:\s*(\d+)/);
    return { id: m ? m[1] : null, marketing: 'refused', created: false };
  }
  throw new Error('contact create failed: ' + res.status + ' ' + JSON.stringify(body).slice(0, 200));
}

function confirmation360(firstname) {
  const hi = firstname ? `Hi ${firstname},` : 'Hi,';
  const text = [
    hi,
    '',
    "Thanks for signing up. You're on the list for the 360 Edition, No Backboard Basketball League's limited-edition apparel showcasing the UHoop: a jersey, a hoodie and a tee.",
    '',
    'The jersey is personalized with your number on the front and back and your name on the back.',
    '',
    "We'll email you when the Kickstarter goes live on January 1, 2027, and you'll get the Early Bird jersey link before launch.",
    '',
    "You're also eligible for a free NBBL fan account: weekly highlights, event news and a first look at everything NBBL. Create yours here:",
    NOTIFY_360_FAN_URL,
    '(Fan accounts are for adults 18+. A parent or guardian can add a teen, 13 to 17.)',
    '',
    'No Backboard Basketball League',
    '',
    "You're receiving this because you signed up at nobackboard.com/360. To stop 360 Edition updates, reply with \"unsubscribe\".",
  ].join('\n');
  const p = 'margin:0 0 16px;font-size:16px;line-height:1.55;color:#e8e8ec';
  const html =
    '<div style="background:#0b0b0c;padding:32px 16px;font-family:Inter,Arial,Helvetica,sans-serif">' +
    '<div style="max-width:560px;margin:0 auto;background:#141416;border:1px solid #2c2c31;border-radius:16px;overflow:hidden">' +
    '<div style="height:6px;background:linear-gradient(90deg,#ffc72c,#d7261e)"></div>' +
    '<div style="padding:28px 28px 8px">' +
    '<p style="margin:0 0 6px;font-size:12px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#ffc72c">No Backboard Basketball League</p>' +
    '<h1 style="margin:0 0 18px;font-size:30px;line-height:1.1;color:#ffffff">You\'re on the list for the 360 Edition</h1>' +
    `<p style="${p}">${escapeHtml(hi)}</p>` +
    `<p style="${p}">Thanks for signing up. The 360 Edition is our limited-edition apparel showcasing the UHoop: a jersey, a hoodie and a tee.</p>` +
    `<p style="${p}"><strong style="color:#ffc72c">The jersey is personalized with your number on the front and back and your name on the back.</strong></p>` +
    `<p style="${p}">We'll email you when the Kickstarter goes live on <strong style="color:#ffffff">January 1, 2027</strong>, and you'll get the Early Bird jersey link before launch.</p>` +
    '<div style="margin:24px 0;padding:20px;border-radius:12px;background:#1d1d21;border:1px solid #33333a">' +
    '<p style="margin:0 0 8px;font-size:18px;font-weight:700;color:#ffffff">You\'re eligible for a free fan account</p>' +
    `<p style="margin:0 0 16px;font-size:15px;line-height:1.5;color:#c9c9cf">Weekly highlights, event news and a first look at everything NBBL.</p>` +
    `<a href="${NOTIFY_360_FAN_URL}" style="display:inline-block;background:#ffc72c;color:#0b0b0c;text-decoration:none;font-weight:800;font-size:16px;padding:13px 22px;border-radius:10px">Create my free fan account</a>` +
    '<p style="margin:14px 0 0;font-size:12px;line-height:1.5;color:#8d8d96">Fan accounts are for adults 18+. A parent or guardian can add a teen (13 to 17).</p></div>' +
    `<p style="${p}">No Backboard Basketball League</p></div>` +
    '<div style="padding:16px 28px 24px;border-top:1px solid #2c2c31"><p style="margin:0;font-size:12px;line-height:1.5;color:#7d7d86">You\'re receiving this because you signed up at nobackboard.com/360. To stop 360 Edition updates, reply with "unsubscribe".</p></div>' +
    '</div></div>';
  return { text, html };
}

async function send360Email(env, payload, label) {
  if (!env.RESEND_API_KEY) return 'skipped';
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.RESEND_FROM_EMAIL || DEFAULT_FROM, ...payload }),
    });
    if (!res.ok) console.error(`[360-notify] ${label} email failed:`, res.status, (await res.text()).slice(0, 300));
    return res.ok ? 'ok' : 'failed';
  } catch (err) {
    console.error(`[360-notify] ${label} email error:`, err && err.message ? err.message : err);
    return 'failed';
  }
}

async function handle360Notify(request, env) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  let body;
  try {
    body = JSON.parse((await request.text()) || '{}');
  } catch {
    return json({ error: 'Invalid request.' }, 400);
  }
  if (!body || typeof body !== 'object') body = {};
  if (String(body._gotcha || '').trim()) return json({ ok: true });

  const email = String(body.email || '').trim().slice(0, 254);
  const firstname = String(body.firstname || '').trim().replace(/[\r\n]+/g, ' ').slice(0, 100);
  const interest = NOTIFY_360_INTERESTS.includes(body.interest) ? body.interest : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ error: 'Please enter a valid email address.' }, 400);
  if (body.consent !== true) return json({ error: 'Please check the box so we can email you about the drop.' }, 400);

  let pageUri = 'https://nobackboard.com/360';
  try {
    const p = new URL(String(body.page || ''));
    if (p.hostname === 'nobackboard.com' || p.hostname.endsWith('.nobackboard.com')) pageUri = p.toString();
  } catch {}
  const utm = {};
  try {
    for (const [k, v] of new URL(pageUri).searchParams) if (k.startsWith('utm_')) utm[k] = String(v).slice(0, 200);
  } catch {}

  // 1. Contact, as a marketing contact where HubSpot allows it.
  const token = env.HUBSPOT_PRIVATE_APP_TOKEN;
  let contact = null;
  if (token) {
    try {
      contact = await hubspot360Contact(token, email, firstname);
    } catch (err) {
      console.error('[360-notify] HubSpot contact error:', err && err.message ? err.message : err);
    }
  }

  // 2. Form submission on the /360 page.
  const portalId = env.HUBSPOT_PORTAL_ID || HUBSPOT_DEFAULT_PORTAL_ID;
  const formGuid = env.HUBSPOT_360_FORM_GUID || env.HUBSPOT_FORM_GUID || HUBSPOT_DEFAULT_FORM_GUID;
  const context = { pageUri, pageName: NOTIFY_360_PAGE_NAME };
  const hutk = getCookie(request, 'hubspotutk');
  if (hutk) context.hutk = hutk;
  const ip = request.headers.get('cf-connecting-ip');
  if (ip) context.ipAddress = ip;
  const fields = [...(firstname ? [{ name: 'firstname', value: firstname }] : []), { name: 'email', value: email }];
  try {
    const res = await fetch(`https://api.hsforms.com/submissions/v3/integration/submit/${portalId}/${formGuid}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields, context }),
    });
    if (!res.ok) {
      const b = await res.json().catch(() => ({}));
      console.error('[360-notify] HubSpot Forms API response:', res.status, JSON.stringify(b).slice(0, 500));
      if (!contact || !contact.id) {
        const bad = JSON.stringify(b).includes('INVALID_EMAIL');
        return json({ error: bad ? "That email didn't go through. Please double-check it." : 'Something went wrong. Please try again in a moment.' }, bad ? 400 : 502);
      }
    }
  } catch (err) {
    console.error('[360-notify] HubSpot error:', err && err.message ? err.message : err);
    if (!contact || !contact.id) return json({ error: 'Something went wrong. Please try again in a moment.' }, 502);
  }

  // 3. Note on the contact.
  let hubspotNote = 'skipped';
  if (token && contact && contact.id) {
    try {
      const utmLines = Object.entries(utm).map(([k, v]) => `${escapeHtml(k)}: ${escapeHtml(v)}`).join('<br>');
      const noteBody =
        '<p><strong>360 Edition notify-me sign-up (nobackboard.com/360)</strong></p>' +
        `<p>Interested in: ${escapeHtml(interest || 'not given')}<br>Email consent: yes</p>` +
        (utmLines ? `<p>${utmLines}</p>` : '');
      const nr = await fetch('https://api.hubapi.com/crm/v3/objects/notes', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          properties: { hs_timestamp: new Date().toISOString(), hs_note_body: noteBody },
          associations: [{ to: { id: contact.id }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 202 }] }],
        }),
      });
      hubspotNote = nr.ok ? 'ok' : 'failed';
      if (!nr.ok) console.error('[360-notify] HubSpot note failed:', nr.status, (await nr.text()).slice(0, 300));
    } catch (err) {
      hubspotNote = 'failed';
      console.error('[360-notify] HubSpot note error:', err && err.message ? err.message : err);
    }
  }

  // 4. Emails: confirmation to the visitor, notice to the team.
  const conf = confirmation360(firstname);
  const marketing = contact ? contact.marketing : 'no-token';
  const marketingLine = {
    set: 'Marketing contact: yes (set on create)',
    'existing-contact': 'Marketing contact: existing HubSpot contact, status unchanged (set it in HubSpot if needed)',
    refused: 'Marketing contact: HubSpot refused the status; set it in HubSpot',
    'no-token': 'Marketing contact: not set (no HubSpot token)',
  }[marketing] || 'Marketing contact: unknown';
  const noticeTo = env.NOTIFY_360_TO ? env.NOTIFY_360_TO.split(',').map((s) => s.trim()).filter(Boolean) : CONTACT_TO;
  const noticeText = [
    '360 Edition notify-me sign-up (nobackboard.com/360)',
    '',
    `Name: ${firstname || '(not given)'}`,
    `Email: ${email}`,
    `Interested in: ${interest || 'not given'}`,
    'Email consent: yes',
    marketingLine,
    ...Object.entries(utm).map(([k, v]) => `${k}: ${v}`),
    `Page: ${pageUri}`,
  ].join('\n');
  const [confirmation, notification] = await Promise.all([
    send360Email(env, { to: [email], reply_to: CONTACT_TO[0], subject: "You're on the list: NBBL 360 Edition", text: conf.text, html: conf.html }, 'confirmation'),
    send360Email(env, { to: noticeTo, reply_to: email, subject: `360 Edition sign-up: ${firstname || email}${interest ? ` (${interest})` : ''}`, text: noticeText }, 'notification'),
  ]);

  return json({ ok: true, marketing, hubspotNote, confirmation, notification, next: NOTIFY_360_FAN_URL });
}

// ---- /api/azmagic-survey: AZ Magic family survey (nobackboard.com/azmagic) ----
// Emails the answers to the team, adds the family to HubSpot through the public form,
// and (with HUBSPOT_PRIVATE_APP_TOKEN) attaches the full answers as a Note on the contact.
// Recipients come from SURVEY_TO_EMAIL (comma-separated) or SURVEY_DEFAULT_TO.
const SURVEY_DEFAULT_TO = ['members@nobackboard.com'];
const SURVEY_FIELDS = [
  ['parent_name', 'Parent or guardian'],
  ['email', 'Email'],
  ['phone', 'Phone'],
  ['athlete_names', 'Athlete(s)'],
  ['age_group', 'Age group'],
  ['tenure', 'Time at NBBL gym'],
  ['overall', 'Overall rating (1–5)'],
  ['rate_court', 'Court and rim quality'],
  ['rate_coaching', 'Practice structure'],
  ['rate_clean', 'Cleanliness'],
  ['rate_safety', 'Safety and supervision'],
  ['rate_access', 'Location, parking and check-in'],
  ['rate_schedule', 'Practice times'],
  ['no_backboard_effect', 'No-backboard effect'],
  ['like_most', 'Likes most'],
  ['improve', 'Could do better'],
  ['interests', 'Extra session interests'],
  ['price_per_session', 'Price per athlete per 90-minute session'],
  ['sessions_per_week', 'Extra sessions per week'],
  ['payment_pref', 'Payment preference'],
  ['recommend', 'Would recommend (0–10)'],
  ['comments', 'Other comments'],
];

function surveyValue(v) {
  const list = Array.isArray(v) ? v : v == null ? [] : [v];
  return list.map((x) => String(x).trim().slice(0, 2000)).filter(Boolean).join(', ');
}

async function addHubSpotNote(env, email, html) {
  const token = env.HUBSPOT_PRIVATE_APP_TOKEN;
  if (!token) return 'skipped';
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  try {
    const found = await fetch('https://api.hubapi.com/crm/v3/objects/contacts/search', {
      method: 'POST',
      headers,
      body: JSON.stringify({ filterGroups: [{ filters: [{ propertyName: 'email', operator: 'EQ', value: email }] }], limit: 1 }),
    });
    const fb = await found.json().catch(() => ({}));
    let contactId = fb && fb.results && fb.results[0] && fb.results[0].id;
    if (!contactId) {
      const up = await fetch('https://api.hubapi.com/crm/v3/objects/contacts/batch/upsert', {
        method: 'POST',
        headers,
        body: JSON.stringify({ inputs: [{ idProperty: 'email', id: email, properties: {} }] }),
      });
      const ub = await up.json().catch(() => ({}));
      contactId = ub && ub.results && ub.results[0] && ub.results[0].id;
    }
    if (!contactId) return 'failed';
    const nr = await fetch('https://api.hubapi.com/crm/v3/objects/notes', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        properties: { hs_timestamp: new Date().toISOString(), hs_note_body: html },
        associations: [{ to: { id: contactId }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 202 }] }],
      }),
    });
    if (!nr.ok) {
      console.error('[azmagic-survey] HubSpot note failed:', nr.status, (await nr.text()).slice(0, 500));
      return 'failed';
    }
    return 'ok';
  } catch (err) {
    console.error('[azmagic-survey] HubSpot note error:', err && err.message ? err.message : err);
    return 'failed';
  }
}

// Saves a survey response in the back office database (nbbl-backoffice, Surveys page) over the BACKOFFICE service
// binding (wrangler.jsonc), with the shared secret BACKOFFICE_SURVEY_TOKEN (= SURVEY_INTAKE_TOKEN there).
// Returns { saved: true, id } or { saved: false, status, error } and never throws.
const AZMAGIC_SURVEY_SLUG = 'azmagic-2026-12';
async function saveSurveyResponse(env, slug, body) {
  if (!env.BACKOFFICE || !env.BACKOFFICE_SURVEY_TOKEN) return { saved: false, status: 0, error: 'back office not connected' };
  try {
    const r = await env.BACKOFFICE.fetch(`https://backoffice.nobackboard.com/intake/surveys/${encodeURIComponent(slug)}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.BACKOFFICE_SURVEY_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) {
      console.error('[survey] back office refused:', r.status, JSON.stringify(data).slice(0, 300));
      return { saved: false, status: r.status, error: data.error || `HTTP ${r.status}` };
    }
    return { saved: true, id: data.id ?? null };
  } catch (err) {
    console.error('[survey] back office unreachable:', err && err.message ? err.message : err);
    return { saved: false, status: 0, error: 'unreachable' };
  }
}

async function handleAzMagicSurvey(request, env) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  let body;
  try {
    const raw = await request.text();
    if (raw.length > 50000) return json({ error: 'Too large.' }, 413);
    body = raw ? JSON.parse(raw) : {};
  } catch {
    return json({ error: 'Invalid JSON body.' }, 400);
  }
  if (!body || typeof body !== 'object') body = {};
  if (surveyValue(body._gotcha)) return json({ ok: true });

  const name = surveyValue(body.parent_name).slice(0, 100);
  const email = surveyValue(body.email).slice(0, 254);
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: 'Name and a valid email are required.' }, 400);
  if (!surveyValue(body.overall) || !surveyValue(body.price_per_session)) return json({ error: 'Please answer the required questions.' }, 400);
  // The back office database is the record. A closed survey or a rejected answer goes back to the family as is.
  const db = await saveSurveyResponse(env, AZMAGIC_SURVEY_SLUG, body);
  if (db.status === 409) return json({ error: 'This survey is closed. Thank you for your interest!' }, 409);
  if (db.status === 422) return json({ error: db.error }, 422);

  const rows = SURVEY_FIELDS.map(([k, label]) => [label, surveyValue(body[k])]).filter(([, v]) => v);
  const text = ['AZ Magic family survey (nobackboard.com/azmagic)', '', ...rows.map(([l, v]) => `${l}: ${v}`)].join('\n');
  const noteHtml =
    '<p><strong>AZ Magic family survey (nobackboard.com/azmagic)</strong></p><p>' +
    rows.map(([l, v]) => `${escapeHtml(l)}: ${escapeHtml(v)}`).join('<br>') + '</p>';

  const parsedTo = env.SURVEY_TO_EMAIL ? env.SURVEY_TO_EMAIL.split(',').map((s) => s.trim()).filter(Boolean) : [];
  const to = parsedTo.length > 0 ? parsedTo : SURVEY_DEFAULT_TO;

  // The team email is a notice; the response counts once it is saved in the back office or the email went out.
  let emailed = false;
  if (env.RESEND_API_KEY) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: env.RESEND_FROM_EMAIL || DEFAULT_FROM,
          to,
          reply_to: email,
          subject: `AZ Magic survey — ${name} (${surveyValue(body.price_per_session)})${db.saved ? '' : ' [NOT SAVED in back office]'}`,
          text: text + (db.saved ? `\n\nSaved in the back office (Surveys) as response ${db.id}.` : `\n\nNot saved in the back office: ${db.error}.`),
        }),
      });
      emailed = res.ok;
      if (!res.ok) console.error('[azmagic-survey] Resend failed:', res.status, (await res.text()).slice(0, 300));
    } catch (err) {
      console.error('[azmagic-survey] Resend error:', err && err.message ? err.message : err);
    }
  }
  if (!db.saved && !emailed) return json({ error: 'Failed to send. Please try again.' }, 500);

  try {
    let hubspotSync = 'failed';
    try {
      await syncHubSpotForm(env, request, { name, email, message: '', hutk: getCookie(request, 'hubspotutk') });
      hubspotSync = 'ok';
    } catch (err) {
      console.error('[azmagic-survey] HubSpot sync failed:', err && err.message ? err.message : err);
    }
    const hubspotNote = await addHubSpotNote(env, email, noteHtml);
    return json({ ok: true, saved: db.saved, emailed, hubspotSync, hubspotNote });
  } catch (err) {
    return json({ error: (err && err.message) || 'Failed to send.' }, 500);
  }
}

// ---- Videos with Range support (/fan-assets/founding-video/*, see wrangler.jsonc run_worker_first) ----
// The static asset server always answers with the whole file, but Safari and iPhones only play video
// that answers byte-range requests with 206 Partial Content. Serves one range (bytes=a-b, a-, or -n).
async function serveRanged(request, env, url) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
  const asset = await env.ASSETS.fetch(new Request(url.toString(), { method: 'GET' }));
  if (!asset.ok) return asset;
  const type = asset.headers.get('Content-Type') || 'application/octet-stream';
  const base = {
    'Content-Type': type,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=86400',
    'Strict-Transport-Security': 'max-age=63072000',
  };
  const etag = asset.headers.get('ETag');
  if (etag) base.ETag = etag;
  const range = request.headers.get('Range');
  const m = range && /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!m || (m[1] === '' && m[2] === '')) {
    if (request.method === 'HEAD') {
      const len = asset.headers.get('Content-Length');
      return new Response(null, { status: 200, headers: len ? { ...base, 'Content-Length': len } : base });
    }
    return new Response(asset.body, { status: 200, headers: { ...base, ...(asset.headers.get('Content-Length') ? { 'Content-Length': asset.headers.get('Content-Length') } : {}) } });
  }
  const buf = await asset.arrayBuffer();
  const size = buf.byteLength;
  let start, end;
  if (m[1] === '') {
    const n = Number(m[2]);
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  }
  if (!(start <= end) || start >= size) {
    return new Response(null, { status: 416, headers: { ...base, 'Content-Range': `bytes */${size}` } });
  }
  const headers = { ...base, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) };
  return new Response(request.method === 'HEAD' ? null : buf.slice(start, end + 1), { status: 206, headers });
}

// Serves a static .html asset at a clean path with the site's page headers.
async function servePage(env, url, request, file) {
  const r = await env.ASSETS.fetch(new Request(new URL(file, url), request));
  const h = new Headers(r.headers);
  h.set('Content-Type', 'text/html; charset=utf-8');
  h.set('Cache-Control', 'public, max-age=0, must-revalidate');
  h.set('Strict-Transport-Security', 'max-age=63072000');
  return new Response(r.body, { status: r.status, headers: h });
}

// ---- /api/youtube-shorts: latest Shorts from @nobackboards for the homepage Watch section ----
// YouTube's public "Shorts" uploads playlist = "UUSH" + channel ID without its "UC" prefix.
// Its RSS feed needs no API key and lists the newest Shorts first (up to 15).
const YT_CHANNEL_ID = 'UCAS7rRLRsaPVGK3bJkmhRLw'; // youtube.com/@nobackboards
const YT_SHORTS_FEED = `https://www.youtube.com/feeds/videos.xml?playlist_id=UUSH${YT_CHANNEL_ID.slice(2)}`;
const SHORTS_LIMIT = 5;
const SHORTS_CACHE_SECONDS = 900; // re-check YouTube at most every 15 minutes per edge location

function decodeXml(s) {
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

export function parseShortsFeed(xml, limit = SHORTS_LIMIT) {
  const out = [];
  const entries = String(xml).split('<entry>').slice(1);
  for (const entry of entries) {
    const id = (entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/) || [])[1];
    if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) continue;
    const title = decodeXml((entry.match(/<title>([^<]*)<\/title>/) || [])[1] || '').trim();
    const published = (entry.match(/<published>([^<]+)<\/published>/) || [])[1] || null;
    out.push({ id, title, published });
    if (out.length >= limit) break;
  }
  return out;
}

async function handleYouTubeShorts(request, ctx) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return json({ error: 'Method not allowed' }, 405);
  const cache = caches.default;
  const cacheKey = new Request(new URL('/api/youtube-shorts', request.url).toString(), { method: 'GET' });
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Strict-Transport-Security': 'max-age=63072000',
  };
  try {
    const res = await fetch(YT_SHORTS_FEED, { headers: { 'User-Agent': 'nobackboard.com shorts feed' } });
    if (!res.ok) throw new Error(`YouTube feed ${res.status}`);
    const shorts = parseShortsFeed(await res.text());
    if (!shorts.length) throw new Error('YouTube feed had no Shorts');
    const response = new Response(JSON.stringify({ updated: new Date().toISOString(), shorts }), {
      headers: { ...headers, 'Cache-Control': `public, max-age=300, s-maxage=${SHORTS_CACHE_SECONDS}` },
    });
    ctx.waitUntil(cache.put(cacheKey, response.clone()));
    return response;
  } catch (err) {
    console.error('[youtube-shorts]', err && err.message ? err.message : err);
    // The page keeps its built-in Shorts when this fails.
    return new Response(JSON.stringify({ error: 'unavailable', shorts: [] }), {
      status: 502,
      headers: { ...headers, 'Cache-Control': 'no-store' },
    });
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/api/contact') return handleContact(request, env);
    if (url.pathname.startsWith('/fan-assets/founding-video/') && url.pathname.endsWith('.mp4')) return serveRanged(request, env, url);
    if (url.pathname === '/api/youtube-shorts') return handleYouTubeShorts(request, ctx);
    if (url.pathname === '/api/azmagic-survey') return handleAzMagicSurvey(request, env);
    if (url.pathname === '/api/360-notify') return handle360Notify(request, env);
    // 360 Edition limited-edition apparel: "Notify me" page
    if (url.pathname === '/360' || url.pathname === '/360/') return servePage(env, url, request, '/360.html');
    // Free fan sign-up page (opens the NBBL MEMBERS sign-up in a pop-up), then the Founding Member benefits page
    if (url.pathname === '/about' || url.pathname === '/about/') return servePage(env, url, request, '/about.html');
    if (url.pathname === '/fan' || url.pathname === '/fan/') return servePage(env, url, request, '/fan.html');
    if (url.pathname === '/gotofounder' || url.pathname === '/gotofounder/') return servePage(env, url, request, '/gotofounder.html');
    // AZ Magic family survey page: nobackboard.com/azmagic
    if (url.pathname === '/azmagic' || url.pathname === '/azmagic/') {
      const r = await env.ASSETS.fetch(new Request(new URL('/azmagic.html', url), request));
      const h = new Headers(r.headers);
      h.set('Content-Type', 'text/html; charset=utf-8');
      h.set('Cache-Control', 'public, max-age=0, must-revalidate');
      h.set('Strict-Transport-Security', 'max-age=63072000');
      return new Response(r.body, { status: r.status, headers: h });
    }
    // NBBL Contributor Agreement (legal page): nobackboard.com/contributor-agreement
    if (url.pathname === '/contributor-agreement' || url.pathname === '/contributor-agreement/') {
      const r = await env.ASSETS.fetch(new Request(new URL('/contributor-agreement.html', url), request));
      const h = new Headers(r.headers);
      h.set('Content-Type', 'text/html; charset=utf-8');
      h.set('Cache-Control', 'public, max-age=0, must-revalidate');
      h.set('Strict-Transport-Security', 'max-age=63072000');
      return new Response(r.body, { status: r.status, headers: h });
    }
    // AI discovery file (llmstxt.org). Served from the static llms.txt asset with explicit headers.
    if (url.pathname === '/llms.txt') {
      const r = await env.ASSETS.fetch(new Request(new URL('/llms.txt', url), request));
      if (r.ok) {
        const h = new Headers(r.headers);
        h.set('Content-Type', 'text/plain; charset=utf-8');
        h.set('Cache-Control', 'public, max-age=3600');
        h.set('Strict-Transport-Security', 'max-age=63072000');
        return new Response(r.body, { status: 200, headers: h });
      }
    }
    // html_handling is "none" (exact Vercel parity for /index.html and the verification file),
    // so serve "/" from /index.html here.
    if (url.pathname === '/') {
      const r = await env.ASSETS.fetch(new Request(new URL('/index.html', url), request));
      const h = new Headers(r.headers);
      h.set('Content-Type', 'text/html; charset=utf-8');
      h.set('Cache-Control', 'public, max-age=0, must-revalidate');
      h.set('Strict-Transport-Security', 'max-age=63072000');
      h.set('Access-Control-Allow-Origin', '*');
      return new Response(r.body, { status: r.status, headers: h });
    }
    const res = await env.ASSETS.fetch(request);
    if (res.status !== 404) return res;
    // Parity with Vercel's 404 (plain text, same HSTS/cache headers)
    return new Response('The page could not be found\n\nNOT_FOUND\n', {
      status: 404,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=0, must-revalidate',
        'Strict-Transport-Security': 'max-age=63072000',
      },
    });
  },
};
