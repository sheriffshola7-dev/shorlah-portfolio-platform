import { useEffect, useMemo, useState } from 'react'
import { Activity, ArrowDownRight, ArrowUpRight, BarChart3, Eye, ExternalLink, MousePointerClick, RefreshCw, Smartphone, Users } from 'lucide-react'
import { supabase } from '../lib/supabase'
import './analytics.css'

type AnalyticsRow = {
  event_type: string
  visitor_id: string
  session_id: string
  path: string
  project_slug: string | null
  source: string | null
  device_type: string | null
  created_at: string
}

type ProjectRow = { slug: string; title: string }

const ranges = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
  { value: 'all', label: 'All time' },
]

function countBy(rows: AnalyticsRow[], getKey: (row: AnalyticsRow) => string) {
  const counts = new Map<string, number>()
  rows.forEach(row => {
    const key = getKey(row) || 'Direct / unknown'
    counts.set(key, (counts.get(key) || 0) + 1)
  })
  return [...counts.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count)
}

function formatNumber(value: number) {
  return new Intl.NumberFormat().format(value)
}

function dateKey(value: Date) {
  return [value.getFullYear(), String(value.getMonth() + 1).padStart(2, '0'), String(value.getDate()).padStart(2, '0')].join('-')
}

export default function AnalyticsDashboard() {
  const [range, setRange] = useState('30')
  const [events, setEvents] = useState<AnalyticsRow[]>([])
  const [projects, setProjects] = useState<ProjectRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    let active = true
    async function load() {
      if (!supabase) { setError('The analytics database connection is unavailable.'); setLoading(false); return }
      setLoading(true)
      setError('')
      let query = supabase
        .from('portfolio_analytics')
        .select('event_type,visitor_id,session_id,path,project_slug,source,device_type,created_at')
        .order('created_at', { ascending: false })
        .limit(10000)

      if (range !== 'all') {
        const since = new Date()
        since.setDate(since.getDate() - Number(range))
        query = query.gte('created_at', since.toISOString())
      }

      const [eventResult, projectResult] = await Promise.all([
        query,
        supabase.from('projects').select('slug,title').eq('is_published', true),
      ])
      if (!active) return
      if (eventResult.error) setError(eventResult.error.message.includes('portfolio_analytics')
        ? 'Analytics storage is not set up yet. Apply the portfolio analytics database migration, then refresh this page.'
        : eventResult.error.message)
      else setEvents((eventResult.data || []) as AnalyticsRow[])
      setProjects((projectResult.data || []) as ProjectRow[])
      setLoading(false)
    }
    void load()
    return () => { active = false }
  }, [range, refreshKey])

  const pageViews = useMemo(() => events.filter(e => e.event_type === 'page_view'), [events])
  const projectViews = useMemo(() => events.filter(e => e.event_type === 'project_view'), [events])
  const uniqueVisitors = useMemo(() => new Set(pageViews.map(e => e.visitor_id)).size, [pageViews])
  const contactActions = useMemo(() => events.filter(e => e.event_type === 'contact_click' || e.event_type === 'cta_click').length, [events])
  const enquiries = useMemo(() => events.filter(e => e.event_type === 'enquiry_submit').length, [events])
  const conversion = uniqueVisitors ? (enquiries / uniqueVisitors) * 100 : 0

  const topPages = useMemo(() => countBy(pageViews, e => e.path).slice(0, 6), [pageViews])
  const topProjects = useMemo(() => {
    const titles = new Map(projects.map(project => [project.slug, project.title]))
    return countBy(projectViews, e => e.project_slug ? (titles.get(e.project_slug) || e.project_slug) : e.path).slice(0, 6)
  }, [projectViews, projects])
  const sources = useMemo(() => countBy(pageViews, e => e.source || 'Direct').slice(0, 6), [pageViews])
  const devices = useMemo(() => countBy(pageViews, e => e.device_type || 'unknown'), [pageViews])

  const chart = useMemo(() => {
    const now = new Date()
    const buckets: { key: string; label: string; count: number }[] = []
    const count = range === '7' ? 7 : range === '30' ? 14 : 12
    const weekly = range === '90'
    const monthly = range === 'all'
    for (let i = count - 1; i >= 0; i--) {
      const date = new Date(now)
      if (monthly) date.setMonth(date.getMonth() - i, 1)
      else if (weekly) date.setDate(date.getDate() - (i * 7) - date.getDay() + 1)
      else date.setDate(date.getDate() - (i * (range === '30' ? 2 : 1)))
      const key = monthly ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}` : dateKey(date)
      buckets.push({ key, label: monthly ? date.toLocaleDateString(undefined, { month: 'short', year: '2-digit' }) : weekly ? date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), count: 0 })
    }
    pageViews.forEach(event => {
      const date = new Date(event.created_at)
      const key = monthly ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}` : weekly ? (() => { const monday = new Date(date); monday.setDate(monday.getDate() - monday.getDay() + 1); return dateKey(monday) })() : dateKey(date)
      const bucket = buckets.find(item => item.key === key)
      if (bucket) bucket.count++
    })
    return buckets
  }, [pageViews, range])

  const maxChart = Math.max(1, ...chart.map(item => item.count))
  const conversionLabel = conversion >= 10 ? conversion.toFixed(1) : conversion.toFixed(2)

  return <div className="analytics-dashboard">
    <div className="analytics-toolbar">
      <div><span className="eyebrow">AUDIENCE INSIGHTS</span><p>Understand how visitors discover and explore your portfolio.</p></div>
      <div className="analytics-controls">
        <select value={range} onChange={e => setRange(e.target.value)} aria-label="Analytics date range">
          {ranges.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
        <button type="button" className="analytics-refresh" onClick={() => setRefreshKey(value => value + 1)} disabled={loading}><RefreshCw size={15}/> Refresh</button>
      </div>
    </div>

    {error && <div className="analytics-notice">{error}</div>}

    <div className="analytics-stat-grid">
      <article className="analytics-stat"><span><Eye size={16}/> Portfolio views</span><strong>{loading ? '—' : formatNumber(pageViews.length)}</strong><small>Total page visits in this period</small></article>
      <article className="analytics-stat"><span><Users size={16}/> Unique visitors</span><strong>{loading ? '—' : formatNumber(uniqueVisitors)}</strong><small>Anonymous browser identifiers</small></article>
      <article className="analytics-stat"><span><BarChart3 size={16}/> Project views</span><strong>{loading ? '—' : formatNumber(projectViews.length)}</strong><small>Visits to individual case studies</small></article>
      <article className="analytics-stat"><span><MousePointerClick size={16}/> Contact actions</span><strong>{loading ? '—' : formatNumber(contactActions)}</strong><small>Contact links and enquiry buttons</small></article>
      <article className="analytics-stat"><span><ArrowUpRight size={16}/> Enquiries sent</span><strong>{loading ? '—' : formatNumber(enquiries)}</strong><small>Successful portfolio form submissions</small></article>
      <article className="analytics-stat"><span><Activity size={16}/> Visitor to enquiry</span><strong>{loading ? '—' : `${conversionLabel}%`}</strong><small>Enquiries divided by unique visitors</small></article>
    </div>

    <section className="analytics-panel analytics-chart-panel">
      <div className="analytics-panel-heading"><div><h2>Visitor activity</h2><p>Portfolio page views over time</p></div><span className="analytics-legend"><i/> Page views</span></div>
      {loading ? <div className="analytics-empty">Loading visitor activity…</div> : pageViews.length ? <div className="analytics-chart">
        {chart.map((item, index) => <div className="analytics-bar-column" key={item.key} title={`${item.label}: ${item.count} views`}>
          <strong>{item.count || ''}</strong><div className="analytics-bar-track"><i style={{ height: `${Math.max(item.count ? 7 : 2, item.count / maxChart * 100)}%` }}/></div><small>{index % (range === '30' ? 2 : 1) === 0 || index === chart.length - 1 ? item.label : ''}</small>
        </div>)}
      </div> : <div className="analytics-empty"><BarChart3 size={24}/><strong>No visitor data yet</strong><span>Once tracking is installed and visitors open the public portfolio, activity will appear here.</span></div>}
    </section>

    <div className="analytics-breakdown-grid">
      <section className="analytics-panel"><div className="analytics-panel-heading"><div><h2>Traffic sources</h2><p>Where visitors came from</p></div></div>{loading ? <div className="analytics-empty">Loading…</div> : sources.length ? sources.map(item => <div className="analytics-rank-row" key={item.label}><span>{item.label}</span><div><i style={{ width: `${item.count / Math.max(1, sources[0].count) * 100}%` }}/></div><b>{item.count}</b></div>) : <p className="analytics-muted">No source data yet.</p>}</section>
      <section className="analytics-panel"><div className="analytics-panel-heading"><div><h2>Devices</h2><p>How visitors view the site</p></div><Smartphone size={18}/></div>{loading ? <div className="analytics-empty">Loading…</div> : devices.length ? devices.map(item => <div className="analytics-rank-row" key={item.label}><span>{item.label}</span><div><i style={{ width: `${item.count / Math.max(1, devices[0].count) * 100}%` }}/></div><b>{item.count}</b></div>) : <p className="analytics-muted">No device data yet.</p>}</section>
      <section className="analytics-panel"><div className="analytics-panel-heading"><div><h2>Most viewed pages</h2><p>Pages attracting the most attention</p></div><ExternalLink size={17}/></div>{loading ? <div className="analytics-empty">Loading…</div> : topPages.length ? topPages.map(item => <div className="analytics-simple-row" key={item.label}><span>{item.label}</span><b>{item.count}</b></div>) : <p className="analytics-muted">No page views recorded yet.</p>}</section>
      <section className="analytics-panel"><div className="analytics-panel-heading"><div><h2>Popular projects</h2><p>Case studies visitors open most</p></div><ArrowDownRight size={18}/></div>{loading ? <div className="analytics-empty">Loading…</div> : topProjects.length ? topProjects.map(item => <div className="analytics-simple-row" key={item.label}><span>{item.label}</span><b>{item.count}</b></div>) : <p className="analytics-muted">No project views recorded yet.</p>}</section>
    </div>
    <p className="analytics-privacy">Privacy-conscious, first-party analytics. No names, email addresses, precise locations or IP addresses are collected. Visitors who block browser storage or enable Do Not Track are not counted. Unique visitor counts are estimates based on an anonymous browser ID.</p>
    {events.length >= 10000 && <p className="analytics-muted">Showing the latest 10,000 events. Export and longer history can be added if traffic grows.</p>}
  </div>
}
