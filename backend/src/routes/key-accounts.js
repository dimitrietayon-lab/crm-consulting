const express = require('express')
const router = express.Router()
const { PrismaClient } = require('@prisma/client')
const prisma = new PrismaClient()
const { callActiveLlm } = require('../lib/llm')

function computeHealthScore(account) {
  let score = 0
  const now = new Date()

  // Last activity points
  const activities = account.activities || []
  if (activities.length > 0) {
    const latest = activities.reduce((a, b) => (a.date > b.date ? a : b))
    const daysDiff = (now - new Date(latest.date)) / (1000 * 60 * 60 * 24)
    if (daysDiff <= 30) score += 25
    else if (daysDiff <= 90) score += 15
  }

  // Open deals
  const openDeals = (account.deals || []).filter(
    (d) => !['Won', 'Lost'].includes(d.stage)
  )
  if (openDeals.length > 0) score += 20

  // Active projects
  const activeProjects = (account.projects || []).filter((p) => p.status === 'Active')
  if (activeProjects.length > 0) score += 20

  // Latest NPS
  const npsScores = account.npsScores || []
  if (npsScores.length > 0) {
    const latestNps = npsScores.reduce((a, b) => (a.date > b.date ? a : b))
    if (latestNps.score >= 8) score += 20
    else if (latestNps.score >= 6) score += 10
  }

  // Won deal value last 12 months
  const twelveMonthsAgo = new Date(now)
  twelveMonthsAgo.setFullYear(twelveMonthsAgo.getFullYear() - 1)
  const wonValue = (account.deals || [])
    .filter((d) => d.stage === 'Won' && new Date(d.updatedAt) >= twelveMonthsAgo)
    .reduce((sum, d) => sum + (d.value || 0), 0)
  if (wonValue > 0) score += 15

  return Math.min(score, 100)
}

// GET /api/key-accounts
router.get('/', async (req, res) => {
  try {
    const accounts = await prisma.account.findMany({
      where: { isKeyAccount: true },
      include: {
        activities: { orderBy: { date: 'desc' }, take: 5, select: { date: true } },
        deals: { select: { stage: true, value: true, updatedAt: true } },
        projects: { select: { status: true } },
        npsScores: { orderBy: { date: 'desc' }, take: 1 },
        assignedConsultant: { select: { id: true, name: true } },
      },
    })

    const result = accounts.map((acc) => {
      const healthScore = computeHealthScore(acc)
      const lastActivity =
        acc.activities.length > 0 ? acc.activities[0].date : null
      const openPipeline = acc.deals
        .filter((d) => !['Won', 'Lost'].includes(d.stage))
        .reduce((sum, d) => sum + (d.value || 0), 0)

      return {
        id: acc.id,
        companyName: acc.companyName,
        institutionType: acc.institutionType,
        country: acc.country,
        healthScore,
        lastActivity,
        openPipeline,
        assignedConsultant: acc.assignedConsultant,
        latestNps: acc.npsScores[0]?.score ?? null,
      }
    })

    res.json(result)
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: err.message })
  }
})

// GET /api/key-accounts/:id/churn-risk
router.get('/:id/churn-risk', async (req, res) => {
  const { id } = req.params
  try {
    const account = await prisma.account.findUnique({
      where: { id },
      select: {
        companyName: true,
        activities:  { orderBy: { date: 'desc' }, take: 10, select: { date: true, type: true } },
        deals:       { select: { stage: true, value: true } },
        projects:    { select: { status: true } },
        npsScores:   { orderBy: { date: 'asc' }, select: { score: true, date: true } },
      },
    })
    if (!account) return res.status(404).json({ error: 'Not found' })

    const now = new Date()
    const factors = []
    let riskScore = 0

    // Letzter Kontakt
    const lastActivity = account.activities[0]?.date
    const daysSince = lastActivity
      ? Math.floor((now - new Date(lastActivity)) / 86400000)
      : 999
    if (daysSince > 90) {
      riskScore += 35
      factors.push(`Kein Kontakt seit ${daysSince} Tagen`)
    } else if (daysSince > 45) {
      riskScore += 15
      factors.push(`Wenig Kontakt (${daysSince} Tage)`)
    }

    // NPS
    const nps = account.npsScores
    const latestNps = nps.length > 0 ? nps[nps.length - 1].score : null
    if (latestNps === null) {
      riskScore += 10
      factors.push('Kein NPS erfasst')
    } else if (latestNps < 6) {
      riskScore += 30
      factors.push(`Niedriger NPS: ${latestNps}/10`)
    } else if (latestNps < 8) {
      riskScore += 10
      factors.push(`Mittlerer NPS: ${latestNps}/10`)
    }
    if (nps.length >= 2) {
      const trend = latestNps - nps[nps.length - 2].score
      if (trend <= -2) {
        riskScore += 20
        factors.push(`NPS fiel um ${Math.abs(trend)} Punkte`)
      }
    }

    // Keine offenen Deals
    const activeDeals = account.deals.filter((d) => !['Won', 'Lost'].includes(d.stage))
    if (activeDeals.length === 0) {
      riskScore += 15
      factors.push('Keine offenen Deals')
    }

    // Keine aktiven Projekte
    const activeProjects = account.projects.filter((p) => p.status === 'Active')
    if (activeProjects.length === 0) {
      riskScore += 10
      factors.push('Keine aktiven Projekte')
    }

    riskScore = Math.min(riskScore, 100)
    const level = riskScore >= 60 ? 'high' : riskScore >= 30 ? 'medium' : 'low'

    // LLM-Einschätzung (optional)
    let summary = null
    try {
      const prompt = `Du bist CRM-Analyst. Bewerte das Churn-Risiko für diesen Key Account in 1-2 direkten deutschen Sätzen.

Account: ${account.companyName}
Risikostufe: ${level === 'high' ? 'Hoch' : level === 'medium' ? 'Mittel' : 'Niedrig'} (${riskScore}/100)
Risikofaktoren: ${factors.length > 0 ? factors.join(', ') : 'Keine'}

Schreibe handlungsorientiert, keine Floskeln, maximal 2 Sätze.`
      summary = await callActiveLlm(prompt, { maxTokens: 120 })
    } catch { /* LLM optional */ }

    res.json({ level, score: riskScore, factors, summary })
  } catch (err) {
    console.error(err)
    res.status(500).json({ error: err.message })
  }
})

// POST /api/key-accounts/:id/briefing
router.post('/:id/briefing', async (req, res) => {
  const { id } = req.params
  try {
    const [account, plan, npsScores] = await Promise.all([
      prisma.account.findUnique({
        where: { id },
        include: {
          activities: { orderBy: { date: 'desc' }, take: 5, select: { date: true, type: true, summary: true } },
          deals:      { select: { title: true, stage: true, value: true } },
          projects:   { select: { name: true, status: true, endDate: true } },
          contacts:   { include: { contact: { select: { name: true, title: true } } }, take: 8 },
        },
      }),
      prisma.accountPlan.findUnique({
        where: { accountId: id },
        include: { actions: { where: { done: false }, select: { description: true, dueDate: true } } },
      }),
      prisma.npsScore.findMany({ where: { accountId: id }, orderBy: { date: 'desc' }, take: 3 }),
    ])

    if (!account) return res.status(404).json({ error: 'Not found' })

    const healthScore = computeHealthScore({ ...account, npsScores })
    const activeDeals    = account.deals.filter((d) => !['Won', 'Lost'].includes(d.stage))
    const activeProjects = account.projects.filter((p) => p.status === 'Active')
    const latestNps      = npsScores[0]
    const npsLabel       = latestNps
      ? `${latestNps.score}/10 (${new Date(latestNps.date).toLocaleDateString('de-DE')})`
      : 'Nicht erfasst'

    const lines = (arr, fn) => arr.length > 0 ? arr.map(fn).join('\n') : 'Keine'

    const prompt = `Du bist ein erfahrener Berater. Erstelle ein kurzes Meeting-Briefing auf Deutsch für ein internes Team vor einem Kundentermin.

**Account:** ${account.companyName} (${account.institutionType || 'k.A.'})
**Health Score:** ${healthScore}/100
**Letzter NPS:** ${npsLabel}

**Aktive Deals:**
${lines(activeDeals, (d) => `- ${d.title}: ${d.stage}${d.value ? ` · ${(d.value / 1000).toFixed(0)}k€` : ''}`)}

**Aktive Projekte:**
${lines(activeProjects, (p) => `- ${p.name}${p.endDate ? ` (bis ${new Date(p.endDate).toLocaleDateString('de-DE')})` : ''}`)}

**Wichtige Kontakte:**
${lines(account.contacts.slice(0, 5), (c) => `- ${(c.contact || c).name}${(c.contact || c).title ? ` (${(c.contact || c).title})` : ''}${c.role ? ` [${c.role}]` : ''}`)}

**Letzte Aktivitäten:**
${lines(account.activities, (a) => `- ${new Date(a.date).toLocaleDateString('de-DE')}: ${a.type}${a.summary ? ` – ${a.summary}` : ''}`)}

**Offene Aktionspunkte:**
${lines(plan?.actions || [], (a) => `- ${a.description}${a.dueDate ? ` (fällig ${new Date(a.dueDate).toLocaleDateString('de-DE')})` : ''}`)}

**Strategische Ziele (intern):**
${plan?.strategicGoals || 'Nicht erfasst'}

Erstelle ein strukturiertes Briefing mit genau diesen Abschnitten:
## Kurzfazit
(2-3 Sätze: Beziehungsstatus, wichtigste Themen)

## Offene Punkte
(Bullet-Liste, was aktuell läuft oder aussteht)

## Gesprächsempfehlungen
(2-4 konkrete Themen für das Gespräch)

## Risiken & Hinweise
(nur wenn relevant, sonst weglassen)

Schreibe präzise und direkt, ohne Füllwörter.`

    const briefing = await callActiveLlm(prompt, { maxTokens: 700 })
    res.json({ briefing, generatedAt: new Date().toISOString() })
  } catch (err) {
    console.error(err)
    if (err.message?.includes('Keine aktive KI')) return res.status(503).json({ error: err.message })
    res.status(500).json({ error: err.message })
  }
})

// GET /api/key-accounts/:id/plan
router.get('/:id/plan', async (req, res) => {
  try {
    const { id } = req.params
    let plan = await prisma.accountPlan.findUnique({
      where: { accountId: id },
      include: {
        actions: {
          include: { owner: { select: { id: true, name: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
    })
    if (!plan) {
      plan = await prisma.accountPlan.create({
        data: { accountId: id },
        include: { actions: true },
      })
    }
    res.json(plan)
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// PUT /api/key-accounts/:id/plan
router.put('/:id/plan', async (req, res) => {
  try {
    const { id } = req.params
    const { strategicGoals, ourPositioning } = req.body
    const plan = await prisma.accountPlan.upsert({
      where: { accountId: id },
      create: { accountId: id, strategicGoals, ourPositioning },
      update: { strategicGoals, ourPositioning },
    })
    res.json(plan)
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// POST /api/key-accounts/:id/plan/actions
router.post('/:id/plan/actions', async (req, res) => {
  try {
    const { id } = req.params
    const { description, ownerId, dueDate } = req.body
    if (!description) return res.status(400).json({ error: 'description required' })

    let plan = await prisma.accountPlan.findUnique({ where: { accountId: id } })
    if (!plan) {
      plan = await prisma.accountPlan.create({ data: { accountId: id } })
    }

    const action = await prisma.accountPlanAction.create({
      data: {
        accountPlanId: plan.id,
        description,
        ownerId: ownerId || null,
        dueDate: dueDate ? new Date(dueDate) : null,
      },
      include: { owner: { select: { id: true, name: true } } },
    })
    res.status(201).json(action)
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// PUT /api/key-accounts/:id/plan/actions/:actionId
router.put('/:id/plan/actions/:actionId', async (req, res) => {
  try {
    const { actionId } = req.params
    const { done, description, ownerId, dueDate } = req.body
    const action = await prisma.accountPlanAction.update({
      where: { id: actionId },
      data: {
        ...(done !== undefined && { done }),
        ...(description !== undefined && { description }),
        ...(ownerId !== undefined && { ownerId }),
        ...(dueDate !== undefined && { dueDate: dueDate ? new Date(dueDate) : null }),
      },
      include: { owner: { select: { id: true, name: true } } },
    })
    res.json(action)
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// DELETE /api/key-accounts/:id/plan/actions/:actionId
router.delete('/:id/plan/actions/:actionId', async (req, res) => {
  try {
    await prisma.accountPlanAction.delete({ where: { id: req.params.actionId } })
    res.json({ success: true })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// POST /api/key-accounts/:id/nps
router.post('/:id/nps', async (req, res) => {
  try {
    const { id } = req.params
    const { score, comment } = req.body
    if (score === undefined || score < 0 || score > 10) {
      return res.status(400).json({ error: 'score must be 0–10' })
    }
    const nps = await prisma.npsScore.create({
      data: { accountId: id, score: parseInt(score), comment },
    })
    res.status(201).json(nps)
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// GET /api/key-accounts/:id/nps
router.get('/:id/nps', async (req, res) => {
  try {
    const scores = await prisma.npsScore.findMany({
      where: { accountId: req.params.id },
      orderBy: { date: 'asc' },
    })
    res.json(scores)
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

module.exports = router
