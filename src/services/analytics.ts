import { supabase } from '../lib/supabase'

type AnalyticsEvent = 'page_view' | 'project_view' | 'contact_click' | 'cta_click' | 'enquiry_submit'

type EventDetails = {
  project_slug?: string
}

const VISITOR_KEY = 'shorlah:analytics:visitor'
const SESSION_KEY = 'shorlah:analytics:session'
const ATTRIBUTION_KEY = 'shorlah:analytics:attribution'

function makeId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16)
  })
}

let fallbackVisitorId = ''
let fallbackSessionId = ''

function storageId(kind: 'local' | 'session', key: string) {
  try {
    const storage = kind === 'local' ? window.localStorage : window.sessionStorage
    let value = storage.getItem(key)
    if (!value) {
      value = makeId()
      storage.setItem(key, value)
    }
    return value
  } catch {
    if (kind === 'local') {
      if (!fallbackVisitorId) fallbackVisitorId = makeId()
      return fallbackVisitorId
    }
    if (!fallbackSessionId) fallbackSessionId = makeId()
    return fallbackSessionId
  }
}

function getAttribution() {
  try {
    const saved = sessionStorage.getItem(ATTRIBUTION_KEY)
    if (saved) return JSON.parse(saved)
  } catch {
    // Storage may be disabled. Continue with the current page's attribution.
  }

  const params = new URLSearchParams(window.location.search)
  const utmSource = params.get('utm_source')
  const utmMedium = params.get('utm_medium')
  const utmCampaign = params.get('utm_campaign')
  let referrer = ''
  let source = utmSource || 'Direct'

  try {
    if (document.referrer) {
      const url = new URL(document.referrer)
      referrer = url.origin + url.pathname
      if (!utmSource && url.hostname !== window.location.hostname) {
        const host = url.hostname.replace(/^www\./, '').toLowerCase()
        if (host.includes('google.') || host.includes('bing.')) source = host.includes('google.') ? 'Google' : 'Bing'
        else if (host.includes('instagram.')) source = 'Instagram'
        else if (host.includes('linkedin.')) source = 'LinkedIn'
        else if (host.includes('facebook.') || host === 'fb.com') source = 'Facebook'
        else if (host.includes('pinterest.')) source = 'Pinterest'
        else if (host.includes('tiktok.')) source = 'TikTok'
        else if (host.includes('twitter.') || host === 't.co' || host.includes('x.com')) source = 'X'
        else source = host
      }
    }
  } catch {
    referrer = ''
  }

  const attribution = { source, medium: utmMedium || '', campaign: utmCampaign || '', referrer }
  try { sessionStorage.setItem(ATTRIBUTION_KEY, JSON.stringify(attribution)) } catch { /* optional */ }
  return attribution
}

function deviceType() {
  if (typeof window === 'undefined') return 'unknown'
  if (window.matchMedia('(max-width: 700px)').matches) return 'mobile'
  if (window.matchMedia('(max-width: 1024px)').matches) return 'tablet'
  return 'desktop'
}

export async function trackPortfolioEvent(eventType: AnalyticsEvent, details: EventDetails = {}) {
  if (!supabase || typeof window === 'undefined') return
  if (window.location.pathname.startsWith('/admin')) return
  if (navigator.doNotTrack === '1') return

  const attribution = getAttribution()
  const payload = {
    event_type: eventType,
    visitor_id: storageId('local', VISITOR_KEY),
    session_id: storageId('session', SESSION_KEY),
    path: window.location.pathname.slice(0, 500) || '/',
    page_title: document.title.slice(0, 200),
    project_slug: details.project_slug || null,
    referrer: attribution.referrer || null,
    source: String(attribution.source || 'Direct').slice(0, 120),
    medium: String(attribution.medium || '').slice(0, 120) || null,
    campaign: String(attribution.campaign || '').slice(0, 160) || null,
    device_type: deviceType(),
  }

  try {
    await supabase.from('portfolio_analytics').insert(payload)
  } catch {
    // Analytics must never interrupt the public portfolio experience.
  }
}
