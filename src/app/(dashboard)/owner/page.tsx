'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import styles from './page.module.css'
import { createClient } from '@/lib/supabase/client'
import { processRecurringExpenses, deleteFinancialTransaction } from '@/app/actions/finance'
import DeleteRecurringExpenseModal from '@/components/DeleteRecurringExpenseModal'
import { payPetshopSale } from '@/app/actions/petshop'
import { updatePackagePaymentStatus } from '@/app/actions/package'
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, Legend, BarChart, Bar, XAxis, YAxis, CartesianGrid } from 'recharts'

type ServiceArea = 'all' | 'banho_tosa' | 'creche' | 'hotel'

interface FinancialMetrics {
    revenue: number
    expenses: number
    profit: number
    pendingPayments: number
    forecastPayments: number
    monthlyGrowth: number
    expenseGrowth: number
}

interface PetToday {
    id: string
    name: string
    breed: string
    area: ServiceArea
    service: string
    status: 'waiting' | 'in_progress' | 'done'
    checkedInAt: string | null
    ownerName: string
}

const areaLabels: Record<ServiceArea, string> = {
    all: 'Todas as Áreas',
    banho_tosa: '🛁 Banho + Tosa',
    creche: '🐕 Creche',
    hotel: '🏨 Hotel'
}

const areaIcons: Record<ServiceArea, string> = {
    all: '📊',
    banho_tosa: '🛁',
    creche: '🐕',
    hotel: '🏨'
}

const statusLabels: Record<string, string> = {
    waiting: 'Aguardando',
    in_progress: 'Em Atendimento',
    done: 'Finalizado'
}

function getCurrentMonthRange() {
    const now = new Date()
    const year = now.getFullYear()
    const month = now.getMonth() // 0-indexed
    const startStr = `${year}-${String(month + 1).padStart(2, '0')}-01`
    const lastDay = new Date(year, month + 1, 0).getDate()
    const endStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`
    return { startDate: startStr, endDate: endStr }
}

const getCleanDate = (dateStr?: string | null): string => {
    if (!dateStr) return ''
    if (dateStr.length >= 10 && dateStr.charAt(4) === '-' && dateStr.charAt(7) === '-') {
        if (dateStr.includes('T')) {
            const d = new Date(dateStr)
            const y = d.getFullYear()
            const m = String(d.getMonth() + 1).padStart(2, '0')
            const day = String(d.getDate()).padStart(2, '0')
            return `${y}-${m}-${day}`
        }
        return dateStr.slice(0, 10)
    }
    const d = new Date(dateStr)
    if (isNaN(d.getTime())) return ''
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
}

const getTimeFromDate = (dateStr?: string | null): number => {
    if (!dateStr) return 0
    if (dateStr.length >= 10 && dateStr.charAt(4) === '-' && dateStr.charAt(7) === '-') {
        const y = parseInt(dateStr.slice(0, 4), 10)
        const m = parseInt(dateStr.slice(5, 7), 10) - 1
        const d = parseInt(dateStr.slice(8, 10), 10)
        return new Date(y, m, d).getTime()
    }
    const t = new Date(dateStr).getTime()
    return isNaN(t) ? 0 : t
}

const formatDateBR = (dateStr?: string | null): string => {
    if (!dateStr) return '-'
    if (dateStr.length >= 10 && dateStr.charAt(4) === '-' && dateStr.charAt(7) === '-') {
        const y = dateStr.slice(0, 4)
        const m = dateStr.slice(5, 7)
        const d = dateStr.slice(8, 10)
        return `${d}/${m}/${y}`
    }
    const d = new Date(dateStr)
    return isNaN(d.getTime()) ? '-' : d.toLocaleDateString('pt-BR')
}

export default function OwnerDashboard() {
    const supabase = createClient()
    const [selectedArea, setSelectedArea] = useState<ServiceArea>('all')
    const [startDate, setStartDate] = useState(() => getCurrentMonthRange().startDate)
    const [endDate, setEndDate] = useState(() => getCurrentMonthRange().endDate)
    const [applyPeriodFilterToPending, setApplyPeriodFilterToPending] = useState(true)
    const [financials, setFinancials] = useState<FinancialMetrics>({
        revenue: 0,
        expenses: 0,
        profit: 0,
        pendingPayments: 0,
        forecastPayments: 0,
        monthlyGrowth: 0,
        expenseGrowth: 0
    })
    const router = useRouter()
    const pathname = usePathname()
    const [petsToday, setPetsToday] = useState<PetToday[]>([])
    const [loading, setLoading] = useState(true)
    const [stats, setStats] = useState({
        tutors: 0,
        pets: 0,
        appointmentsToday: 0
    })
    const [recentExpenses, setRecentExpenses] = useState<any[]>([])
    const [recurringDeleteTargetTx, setRecurringDeleteTargetTx] = useState<any | null>(null)
    const [isDeletingRecurring, setIsDeletingRecurring] = useState(false)
    
    // Novas estatísticas para gráficos
    const [petDistribution, setPetDistribution] = useState<{
        gender: { name: string, value: number, color: string }[],
        species: { name: string, value: number, color: string }[],
        services: { name: string, value: number, color: string }[]
    }>({
        gender: [],
        species: [],
        services: []
    })
    const [activePackagesCount, setActivePackagesCount] = useState(0)

    // Aniversariantes do Mês
    interface BirthdayUser {
        id: string
        full_name: string
        role: string
        birth_date: string
        day: number
        isToday: boolean
    }
    const [birthdayUsers, setBirthdayUsers] = useState<BirthdayUser[]>([])

    // Records for drill-down
    const [extractRecords, setExtractRecords] = useState<{
        type: 'revenue' | 'expenses' | 'pending' | null;
        appointments: any[];
        transactions: any[];
        allPending: any[];
        pendingSales: any[];
        pendingPackages: any[];
        partialTxs: any[];
    }>({
        type: null,
        appointments: [],
        transactions: [],
        allPending: [],
        pendingSales: [],
        pendingPackages: [],
        partialTxs: []
    })

    const [isExtractModalOpen, setIsExtractModalOpen] = useState(false)
    const [extractSearchTerm, setExtractSearchTerm] = useState('')
    const [pendingTab, setPendingTab] = useState<'realized' | 'forecast' | 'all'>('realized')
    const [pendingSortField, setPendingSortField] = useState<'date' | 'name' | 'amount'>('date')
    const [pendingSortDirection, setPendingSortDirection] = useState<'asc' | 'desc'>('asc')

    const isApptRealized = (a: any) => {
        if (a.status === 'no_show' || a.status === 'cancelled' || a.status === 'canceled') return false
        if (a.status === 'done' || a.status === 'completed') return true
        if (a.scheduled_at) {
            const sched = new Date(a.scheduled_at)
            const todayEnd = new Date()
            todayEnd.setHours(23, 59, 59, 999)
            return sched <= todayEnd
        }
        return false
    }

    const getPackageEffectiveDate = (pkg: any): string => {
        if (pkg.payment_due_date) return pkg.payment_due_date
        if (pkg.package_schedule_slots && pkg.package_schedule_slots.length > 0) {
            const sortedSlots = [...pkg.package_schedule_slots].sort((a: any, b: any) => (a.slot_date || '').localeCompare(b.slot_date || ''))
            if (sortedSlots[0]?.slot_date) return sortedSlots[0].slot_date
        }
        return pkg.purchased_at ? pkg.purchased_at.split('T')[0] : ''
    }

    const isPackageRealized = (pkg: any): boolean => {
        if (pkg.package_schedule_slots?.some((s: any) => s.status === 'done')) {
            return true
        }
        const effectiveDateStr = getPackageEffectiveDate(pkg)
        if (!effectiveDateStr) return true
        
        const effectiveDate = new Date(effectiveDateStr + 'T00:00:00')
        const todayEnd = new Date()
        todayEnd.setHours(23, 59, 59, 999)
        return effectiveDate <= todayEnd
    }

    const getPackageContractedAmount = (p: any): number => {
        const discount = Number(p.discount_percent || 0)
        if (discount >= 100) return 0
        if (p.total_paid != null && p.total_paid !== '' && Number(p.total_paid) > 0) {
            return Number(p.total_paid)
        }
        const base = Number(p.calculated_price || 0)
        if (discount > 0 && base > 0) {
            return parseFloat((base * (1 - discount / 100)).toFixed(2))
        }
        return base
    }

    const getPackageOriginalAmount = (p: any): number => {
        const spTotal = Number(p.service_packages?.total_price || 0)
        const taxi = p.has_taxi ? Number(p.taxi_fee || 0) : 0
        if (spTotal > 0) return parseFloat((spTotal + taxi).toFixed(2))

        const contracted = getPackageContractedAmount(p)
        const calc = Number(p.calculated_price || 0)
        const discount = Number(p.discount_percent || 0)
        if (calc > contracted) return calc
        if (discount > 0 && discount < 100 && contracted > 0) {
            return parseFloat((contracted / (1 - discount / 100)).toFixed(2))
        }
        return calc || contracted
    }

    const getPackagePartialPaid = (pkgId: string, partialTxsList: any[] = extractRecords.partialTxs): number => {
        return (partialTxsList || [])
            .filter(t => t.reference_id === pkgId || (typeof t.description === 'string' && t.description.includes(pkgId)))
            .reduce((sum, t) => sum + Number(t.amount || 0), 0)
    }

    const getPackageAmount = (p: any, partialTxsList: any[] = extractRecords.partialTxs): number => {
        const contracted = getPackageContractedAmount(p)
        const partialPaid = getPackagePartialPaid(p.id, partialTxsList)
        return Math.max(0, parseFloat((contracted - partialPaid).toFixed(2)))
    }

    const isPackageAppt = (a: any): boolean => {
        return !!(a.package_credit_id || a.package_slot_id)
    }

    const isBillableAppt = (a: any): boolean => {
        if (['cancelled', 'canceled', 'no_show'].includes(a.status)) return false
        if (!isPackageAppt(a)) return true
        return Number(a.extras_fee || 0) > 0
    }

    const getApptAmount = (a: any): number => {
        if (a.discount_percent === 100) return 0
        if (isPackageAppt(a)) {
            return Number(a.extras_fee || 0)
        }
        return Number(a.final_price ?? a.calculated_price ?? 0)
    }

    
    useEffect(() => {
        if (isExtractModalOpen) {
            document.body.style.overflow = 'hidden';
        } else {
            document.body.style.overflow = 'unset';
        }
        return () => { document.body.style.overflow = 'unset'; }
    }, [isExtractModalOpen]);

    useEffect(() => {
        const fetchDashboardData = async () => {
            try {
                const { data: { user } } = await supabase.auth.getUser()
                if (!user) return

                // Get user's organization
                const { data: profileData } = await supabase
                    .from('profiles')
                    .select('org_id, role')
                    .eq('id', user.id)
                    .single()

                const profile = profileData as { org_id: string; role: string } | null

                if (!profile?.org_id) return

                // Basic Authorization Check
                if (profile.role !== 'admin' && profile.role !== 'staff' && profile.role !== 'superadmin') {
                    router.push('/')
                    return
                }

                // 1. Process recurring expenses incrementally (throttled to once per session) BEFORE fetching transactions
                const lastSync = sessionStorage.getItem('last_recurring_sync')
                const today = new Date().toISOString().split('T')[0]
                
                if (lastSync !== today) {
                    await processRecurringExpenses()
                    sessionStorage.setItem('last_recurring_sync', today)
                }

                // 2. Fetch Financial Data (Espelhado 100% com /owner/financeiro)
                const now = new Date()
                const startObj = new Date(startDate + 'T00:00:00')
                const prevMonthYear = startObj.getMonth() === 0 ? startObj.getFullYear() - 1 : startObj.getFullYear()
                const prevMonthIdx = startObj.getMonth() === 0 ? 11 : startObj.getMonth() - 1
                const prevStartDate = `${prevMonthYear}-${String(prevMonthIdx + 1).padStart(2, '0')}-01`
                const prevLastDay = new Date(prevMonthYear, prevMonthIdx + 1, 0).getDate()
                const prevEndDate = `${prevMonthYear}-${String(prevMonthIdx + 1).padStart(2, '0')}-${String(prevLastDay).padStart(2, '0')}`

                const filterByPeriod = (dateStr?: string | null) => {
                    const clean = getCleanDate(dateStr)
                    if (!clean) return false
                    return clean >= startDate && clean <= endDate
                }

                const [
                    currentMonthApptsRes,
                    allPendingApptsRes,
                    prevMonthApptsRes,
                    pendingSalesRes,
                    pendingPackagesRes,
                    allTxsRes,
                    partialTxsRes
                ] = await Promise.all([
                    supabase
                        .from('appointments')
                        .select(`
                            id, status, final_price, calculated_price, discount_percent, extras_fee, payment_status, scheduled_at, paid_at, package_credit_id, package_slot_id,
                            pets ( name, customers ( name ) ),
                            services ( name, service_categories ( name ) )
                        `)
                        .eq('org_id', profile.org_id)
                        .not('status', 'in', '("cancelled","canceled","no_show")')
                        .or(`and(scheduled_at.gte.${startDate}T00:00:00,scheduled_at.lte.${endDate}T23:59:59Z),and(payment_status.eq.paid,paid_at.gte.${startDate}T00:00:00,paid_at.lte.${endDate}T23:59:59Z)`)
                        .limit(5000),
                    supabase
                        .from('appointments')
                        .select(`
                            id, status, final_price, calculated_price, discount_percent, extras_fee, payment_status, package_credit_id, package_slot_id, scheduled_at, paid_at,
                            pets ( name, customers ( name ) ),
                            services ( name, service_categories ( name ) )
                        `)
                        .eq('org_id', profile.org_id)
                        .neq('payment_status', 'paid')
                        .not('status', 'in', '("cancelled","canceled","no_show")')
                        .order('scheduled_at', { ascending: true })
                        .limit(5000),
                    supabase
                        .from('appointments')
                        .select('id, status, final_price, calculated_price, discount_percent, extras_fee, payment_status, package_credit_id, package_slot_id, scheduled_at, paid_at')
                        .eq('org_id', profile.org_id)
                        .eq('payment_status', 'paid')
                        .not('status', 'in', '("cancelled","canceled","no_show")')
                        .or(`and(scheduled_at.gte.${prevStartDate}T00:00:00,scheduled_at.lte.${prevEndDate}T23:59:59Z),and(payment_status.eq.paid,paid_at.gte.${prevStartDate}T00:00:00,paid_at.lte.${prevEndDate}T23:59:59Z)`)
                        .limit(5000),
                    supabase
                        .from('petshop_sales')
                        .select('id, product_name, total_price, payment_status, created_at, pets ( name, customers ( name ) )')
                        .eq('org_id', profile.org_id)
                        .eq('payment_status', 'pending')
                        .order('created_at', { ascending: true }),
                    supabase
                        .from('customer_packages')
                        .select('id, total_paid, calculated_price, discount_percent, has_taxi, taxi_fee, payment_status, is_active, purchased_at, payment_due_date, period_label, pets ( name, customers ( name ) ), customers ( name ), service_packages ( name, total_price ), package_schedule_slots ( slot_date, status )')
                        .eq('org_id', profile.org_id)
                        .eq('payment_status', 'pending')
                        .or('is_active.is.null,is_active.eq.true')
                        .order('purchased_at', { ascending: true }),
                    supabase
                        .from('financial_transactions')
                        .select('*')
                        .eq('org_id', profile.org_id)
                        .gte('date', `${prevStartDate < startDate ? prevStartDate : startDate}T00:00:00`)
                        .order('date', { ascending: false })
                        .limit(5000),
                    supabase
                        .from('financial_transactions')
                        .select('id, amount, reference_id, description')
                        .eq('org_id', profile.org_id)
                        .eq('type', 'income')
                        .eq('category', 'Pagamento Parcial')
                ])

                const currentMonthAppts = currentMonthApptsRes.data || []
                const allPendingAppts = allPendingApptsRes.data || []
                const prevMonthAppts = prevMonthApptsRes.data || []
                const pendingSalesData = pendingSalesRes.data || []
                const pendingPackagesData = pendingPackagesRes.data || []
                const allTxs = allTxsRes.data || []
                const partialTxsData = partialTxsRes.data || []

                const activeAppts = currentMonthAppts.filter(a =>
                    isBillableAppt(a) &&
                    filterByPeriod(a.payment_status === 'paid' ? (a.paid_at || a.scheduled_at) : a.scheduled_at)
                )
                const paidAppts = activeAppts.filter(a => a.payment_status === 'paid')
                const pendingAppts = allPendingAppts.filter(a => isBillableAppt(a))
                
                const currentApptRevenue = paidAppts.reduce((sum, a) => sum + getApptAmount(a), 0)

                // Pendências do período (Mês Atual por padrão)
                const periodRealizedAppts = pendingAppts.filter(a => isApptRealized(a) && filterByPeriod(a.scheduled_at))
                const periodForecastAppts = pendingAppts.filter(a => !isApptRealized(a) && filterByPeriod(a.scheduled_at))

                const periodSales = pendingSalesData.filter(s => filterByPeriod(s.created_at))

                const periodRealizedPackages = pendingPackagesData.filter(p => isPackageRealized(p) && filterByPeriod(getPackageEffectiveDate(p)))
                const periodForecastPackages = pendingPackagesData.filter(p => !isPackageRealized(p) && filterByPeriod(getPackageEffectiveDate(p)))

                const periodRealizedPendingTotal = periodRealizedAppts.reduce((sum, a) => sum + getApptAmount(a), 0)
                    + periodSales.reduce((sum, s) => sum + Number(s.total_price || 0), 0)
                    + periodRealizedPackages.reduce((sum, p) => sum + getPackageAmount(p, partialTxsData), 0)

                const periodForecastPendingTotal = periodForecastAppts.reduce((sum, a) => sum + getApptAmount(a), 0)
                    + periodForecastPackages.reduce((sum, p) => sum + getPackageAmount(p, partialTxsData), 0)

                const activeTxs = allTxs.filter(t => filterByPeriod(t.date))
                const prevTxs = allTxs.filter(t => {
                    const clean = getCleanDate(t.date)
                    return clean >= prevStartDate && clean <= prevEndDate
                })

                const incomeTxs = activeTxs.filter(t => t.type === 'income')
                const expenseTxs = activeTxs.filter(t => t.type === 'expense')

                const productRevenue = incomeTxs.reduce((sum, t) => sum + Number(t.amount || 0), 0)
                const expenses = expenseTxs.reduce((sum, t) => sum + Number(t.amount || 0), 0)

                const totalRevenue = currentApptRevenue + productRevenue

                // Previous month total revenue and expenses for growth comparison
                const prevApptRevenue = prevMonthAppts
                    .filter(a => a.payment_status === 'paid' && isBillableAppt(a) && ((cleanDate) => cleanDate >= prevStartDate && cleanDate <= prevEndDate)(getCleanDate(a.paid_at || a.scheduled_at)))
                    .reduce((sum, a) => sum + getApptAmount(a), 0)
                const prevTxIncome = prevTxs
                    .filter(t => t.type === 'income')
                    .reduce((sum, t) => sum + Number(t.amount || 0), 0)
                const prevTotalRevenue = prevApptRevenue + prevTxIncome
                const revenueGrowth = prevTotalRevenue > 0 ? ((totalRevenue - prevTotalRevenue) / prevTotalRevenue) * 100 : 0

                const prevExpenses = prevTxs
                    .filter(t => t.type === 'expense')
                    .reduce((sum, t) => sum + Number(t.amount || 0), 0)
                const expenseGrowth = prevExpenses > 0 ? ((expenses - prevExpenses) / prevExpenses) * 100 : 0

                setRecentExpenses(expenseTxs.slice(0, 5))

                setFinancials({
                    revenue: totalRevenue,
                    expenses,
                    profit: totalRevenue - expenses,
                    pendingPayments: periodRealizedPendingTotal,
                    forecastPayments: periodForecastPendingTotal,
                    monthlyGrowth: parseFloat(revenueGrowth.toFixed(1)),
                    expenseGrowth: parseFloat(expenseGrowth.toFixed(1))
                })

                // Store records for extract
                setExtractRecords({
                    type: null, // Keep null until a card is clicked
                    appointments: activeAppts,
                    transactions: activeTxs,
                    allPending: pendingAppts,
                    pendingSales: pendingSalesData,
                    pendingPackages: pendingPackagesData,
                    partialTxs: partialTxsData
                })

                // 2. Fetch Operational Stats
                const { count: tutorsCount } = await supabase
                    .from('customers')
                    .select('*', { count: 'exact', head: true })
                    .eq('org_id', profile.org_id)

                const { count: petsCount } = await supabase
                    .from('pets')
                    .select('*', { count: 'exact', head: true })

                // Today's appointments for petsToday list and count
                const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString()
                const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59).toISOString()
                const { data: appts, error: apptError } = await supabase
                    .from('appointments')
                    .select(`
                        id, scheduled_at, status, check_in_date, check_out_date,
                        pets ( id, name, breed, species, customers ( name ) ),
                        services ( name, service_categories ( name ) )
                    `)
                    .eq('org_id', profile.org_id)
                    // Match today's single-day spots OR multi-day checking where today is inside the range
                    .or(`and(scheduled_at.gte.${todayStart},scheduled_at.lte.${todayEnd}),and(check_in_date.lte.${todayStart.split('T')[0]},check_out_date.gte.${todayStart.split('T')[0]})`)
                    .neq('status', 'cancelled')
                    .order('scheduled_at', { ascending: true })

                if (apptError) {
                    console.error("Error fetching owner appointments:", apptError)
                }

                let mappedPets: PetToday[] = []
                if (appts) {
                    mappedPets = appts.map(a => {
                        const catName = (a.services as any)?.service_categories?.name || ''
                        let area: ServiceArea = 'all'
                        if (catName.includes('Banho') || catName.includes('Tosa')) area = 'banho_tosa'
                        else if (catName.includes('Creche')) area = 'creche'
                        else if (catName.includes('Hospedagem') || catName.includes('Hotel')) area = 'hotel'

                        return {
                            id: a.id,
                            name: (a.pets as any)?.name || 'Desconhecido',
                            breed: (a.pets as any)?.breed || '',
                            area,
                            service: (a.services as any)?.name || '',
                            status: a.status === 'done' ? 'done' : a.status === 'in_progress' ? 'in_progress' : 'waiting',
                            checkedInAt: new Date(a.scheduled_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
                            ownerName: (a.pets as any)?.customers?.name || 'Cliente'
                        }
                    })
                    setPetsToday(mappedPets)
                }

                setStats({
                    tutors: tutorsCount || 0,
                    pets: petsCount || 0,
                    appointmentsToday: mappedPets.length
                })

                // 3. Fetch Pet Distribution Data (Gender, Species and Modalities)
                const { data: petData } = await supabase
                    .from('pets')
                    .select('gender, species')
                
                // Modalidades: Buscamos agendamentos recentes (últimos 90 dias / futuros) e pacotes ativos para mapear pets por serviço
                const ninetyDaysAgo = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000).toISOString()
                const { data: recentModalitiesAppts } = await supabase
                    .from('appointments')
                    .select(`
                        pet_id,
                        services (
                            name,
                            service_categories ( name )
                        )
                    `)
                    .eq('org_id', profile.org_id)
                    .gte('scheduled_at', ninetyDaysAgo)
                    .neq('status', 'cancelled')

                const { data: activePkgModalities } = await supabase
                    .from('customer_packages')
                    .select(`
                        pet_id,
                        service_packages ( name )
                    `)
                    .eq('org_id', profile.org_id)
                    .eq('is_active', true)

                const crechePets = new Set<string>()
                const hotelPets = new Set<string>()
                const banhoPets = new Set<string>()

                ;(recentModalitiesAppts || []).forEach((a: any) => {
                    if (!a.pet_id) return
                    const cat = (a.services as any)?.service_categories?.name || a.services?.name || ''
                    if (cat.includes('Creche')) crechePets.add(a.pet_id)
                    else if (cat.includes('Hospedagem') || cat.includes('Hotel')) hotelPets.add(a.pet_id)
                    else if (cat.includes('Banho') || cat.includes('Tosa')) banhoPets.add(a.pet_id)
                })

                ;(activePkgModalities || []).forEach((p: any) => {
                    if (!p.pet_id) return
                    const name = p.service_packages?.name?.toUpperCase() || ''
                    if (name.includes('CRECHE')) crechePets.add(p.pet_id)
                    else if (name.includes('HOTEL') || name.includes('HOSPEDAGEM')) hotelPets.add(p.pet_id)
                    else if (name.includes('BANHO') || name.includes('TOSA') || name.includes('ESSENCIAL') || name.includes('PREMIUM')) banhoPets.add(p.pet_id)
                })

                const serviceModalityData = [
                    { name: 'Banho e Tosa', value: banhoPets.size, color: '#2563EB' },
                    { name: 'Creche', value: crechePets.size, color: '#10B981' },
                    { name: 'Hotel / Hosp.', value: hotelPets.size, color: '#F97316' }
                ]

                if (petData) {
                    const genderCounts = petData.reduce((acc: any, pet) => {
                        const g = pet.gender === 'female' ? 'Fêmeas' : pet.gender === 'male' ? 'Machos' : 'Não Inf.'
                        acc[g] = (acc[g] || 0) + 1
                        return acc
                    }, {})

                    const speciesCounts = petData.reduce((acc: any, pet) => {
                        const s = pet.species === 'dog' ? 'Cachorros' : pet.species === 'cat' ? 'Gatos' : 'Outros'
                        acc[s] = (acc[s] || 0) + 1
                        return acc
                    }, {})

                    setPetDistribution({
                        gender: Object.entries(genderCounts).map(([name, value]) => ({
                            name,
                            value: value as number,
                            color: name === 'Fêmeas' ? '#ec4899' : name === 'Machos' ? '#3b82f6' : '#94a3b8'
                        })),
                        species: Object.entries(speciesCounts).map(([name, value]) => ({
                            name,
                            value: value as number,
                            color: name === 'Cachorros' ? '#f59e0b' : name === 'Gatos' ? '#06b6d4' : '#8b5cf6'
                        })),
                        services: serviceModalityData
                    })
                }

                // 4. Fetch Active Packages Count
                const { count: activePkgs } = await supabase
                    .from('customer_packages')
                    .select('*', { count: 'exact', head: true })
                    .eq('org_id', profile.org_id)
                    .eq('is_active', true)
                
                setActivePackagesCount(activePkgs || 0)

                // 5. Fetch Staff / User Birthdays of the Month
                try {
                    let staffProfiles: any[] = []
                    const { data: profilesList, error: pError } = await supabase
                        .from('profiles')
                        .select('id, full_name, email, role, birth_date, is_active')
                        .eq('org_id', profile.org_id)
                        .neq('role', 'customer')
                        .eq('is_active', true)

                    if (!pError && profilesList) {
                        staffProfiles = profilesList
                    } else {
                        const { data: fallbackProfiles } = await supabase
                            .from('profiles')
                            .select('id, full_name, email, role, is_active')
                            .eq('org_id', profile.org_id)
                            .neq('role', 'customer')
                            .eq('is_active', true)
                        staffProfiles = fallbackProfiles || []
                    }

                    const currentMonth = now.getMonth() + 1 // 1-12
                    const currentDay = now.getDate()

                    const currentMonthBirthdays: BirthdayUser[] = []
                    staffProfiles.forEach((user: any) => {
                        if (!user.birth_date) return
                        const parts = user.birth_date.split('-').map(Number)
                        const m = parts[1]
                        const d = parts[2]
                        if (m === currentMonth) {
                            currentMonthBirthdays.push({
                                id: user.id,
                                full_name: user.full_name || user.email,
                                role: user.role === 'admin' || user.role === 'superadmin' ? 'Administrador' : 'Staff',
                                birth_date: user.birth_date,
                                day: d,
                                isToday: d === currentDay
                            })
                        }
                    })

                    currentMonthBirthdays.sort((a, b) => a.day - b.day)
                    setBirthdayUsers(currentMonthBirthdays)
                } catch (bErr) {
                    console.warn('Erro ao carregar aniversariantes:', bErr)
                }

            } catch (error) {
                console.error('Erro ao carregar dashboard:', error)
            } finally {
                setLoading(false)
            }
        }

        fetchDashboardData()
    }, [supabase, startDate, endDate])

    const handleOpenExtract = (type: 'revenue' | 'expenses' | 'pending') => {
        setExtractRecords(prev => ({ ...prev, type }))
        setIsExtractModalOpen(true)
    }

    const handleConfirmPayment = async (appointmentId: string) => {
        try {
            const { error } = await supabase
                .from('appointments')
                .update({
                    payment_status: 'paid',
                    paid_at: new Date().toISOString()
                })
                .eq('id', appointmentId)

            if (error) throw error

            alert('Pagamento confirmado com sucesso!')
            window.location.reload()
        } catch (error) {
            console.error('Erro ao confirmar pagamento:', error)
            alert('Erro ao confirmar pagamento.')
        }
    }

    const handleConfirmPetshopPayment = async (saleId: string, productName: string, price: number) => {
        if (confirm(`Confirmar pagamento de R$ ${price.toFixed(2).replace('.', ',')} para ${productName}?`)) {
            const paymentMethod = prompt('Qual a forma de pagamento? (pix, cash, credit, debit)', 'pix')
            if (paymentMethod) {
                const res = await payPetshopSale(saleId, paymentMethod)
                if (res.success) {
                    alert(res.message)
                    window.location.reload()
                } else {
                    alert(res.message)
                }
            }
        }
    }

    const handleConfirmPackagePayment = async (packageId: string, packageName: string, price: number) => {
        if (confirm(`Confirmar pagamento de R$ ${price.toFixed(2).replace('.', ',')} para o pacote ${packageName}?`)) {
            const paymentMethod = prompt('Qual a forma de pagamento? (pix, cash, credit, debit)', 'pix')
            if (paymentMethod) {
                const res = await updatePackagePaymentStatus(packageId, 'paid', paymentMethod)
                if (res.success) {
                    alert(res.message)
                    window.location.reload()
                } else {
                    alert(res.message)
                }
            }
        }
    }

    const handlePartialPayment = async (type: 'appointment' | 'sale' | 'package', id: string, currentAmount: number, description: string) => {
        const amountStr = prompt(`Valor pendente atual: R$ ${currentAmount.toFixed(2).replace('.', ',')}\n\nQuanto o cliente deseja pagar agora?`)
        if (!amountStr) return
        const amountPaid = parseFloat(amountStr.replace(',', '.'))
        if (isNaN(amountPaid) || amountPaid <= 0) {
            alert('Valor inválido.')
            return
        }

        if (amountPaid >= currentAmount) {
            if (type === 'appointment') return handleConfirmPayment(id)
            if (type === 'sale') return handleConfirmPetshopPayment(id, description, currentAmount)
            if (type === 'package') return handleConfirmPackagePayment(id, description, currentAmount)
        }

        const paymentMethod = prompt('Qual a forma de pagamento? (pix, cash, credit, debit)', 'pix')
        if (!paymentMethod) return

        try {
            const { data: { user } } = await supabase.auth.getUser()
            const { data: profile } = await supabase.from('profiles').select('org_id').eq('id', user?.id).single()
            if (!profile?.org_id) return

            const res = await supabase.from('financial_transactions').insert({
                org_id: profile.org_id,
                type: 'income',
                category: 'Pagamento Parcial',
                amount: amountPaid,
                description: `Pagamento parcial (${type === 'package' ? `Pacote ID: ${id}` : description})`,
                payment_method: paymentMethod,
                reference_id: id,
                date: new Date().toISOString()
            })

            if (res.error) throw res.error

            const remaining = Math.max(0, currentAmount - amountPaid)

            if (type === 'appointment') {
                await supabase.from('appointments').update({ final_price: remaining }).eq('id', id)
            } else if (type === 'sale') {
                await supabase.from('petshop_sales').update({ total_price: remaining }).eq('id', id)
            } else if (type === 'package') {
                // O abatimento do saldo pendente de pacotes é calculado dinamicamente a partir das transações de 'Pagamento Parcial'
                // vinculadas, preservando calculated_price (valor base) e total_paid (valor contratado com desconto).
            }

            alert('Pagamento parcial registrado. O valor pendente foi atualizado!')
            window.location.reload()
        } catch (error) {
            console.error('Erro no pagamento parcial:', error)
            alert('Erro ao processar pagamento parcial.')
        }
    }


    const handlePayAllFiltered = async (appts: any[], sales: any[], pkgs: any[], total: number) => {
        if (!confirm(`Deseja quitar todos os ${appts.length + sales.length + pkgs.length} itens filtrados no valor total de ${formatCurrency(total)}?`)) return;

        const paymentMethod = prompt('Qual a forma de pagamento para TODOS os itens? (pix, cash, credit, debit)', 'pix');
        if (!paymentMethod) return;

        setLoading(true);
        try {
            for (const appt of appts) {
                await supabase.from('appointments').update({
                    payment_status: 'paid',
                    paid_at: new Date().toISOString()
                }).eq('id', appt.id);
            }
            for (const sale of sales) {
                await payPetshopSale(sale.id, paymentMethod);
            }
            for (const pkg of pkgs) {
                await updatePackagePaymentStatus(pkg.id, 'paid', paymentMethod);
            }
            alert('Todos os itens filtrados foram pagos com sucesso!');
            window.location.reload();
        } catch (error) {
            console.error('Erro ao pagar tudo:', error);
            alert('Houve um erro ao tentar quitar os itens.');
            setLoading(false);
        }
    }


    const handleDeleteTransaction = async (txId: string) => {
        const tx = recentExpenses.find(t => t.id === txId) || extractRecords.transactions.find(t => t.id === txId)
        if (!tx) return

        if (tx.recurring_id) {
            setRecurringDeleteTargetTx(tx)
            return
        }

        if (!confirm('Tem certeza que deseja excluir esta transação?')) return

        try {
            const res = await deleteFinancialTransaction(txId)

            if (res.success) {
                alert(res.message)
                window.location.reload()
            } else {
                alert(res.message)
            }
        } catch (error) {
            console.error('Erro ao excluir transação:', error)
            alert('Erro ao excluir transação.')
        }
    }

    const handleConfirmOwnerRecurringDelete = async (mode: 'permanent' | 'skip') => {
        if (!recurringDeleteTargetTx) return
        setIsDeletingRecurring(true)
        try {
            const res = await deleteFinancialTransaction(
                recurringDeleteTargetTx.id,
                mode === 'permanent' ? { cancelRecurrence: true } : { skipMonth: true }
            )
            setRecurringDeleteTargetTx(null)
            alert(res.message)
            if (res.success) {
                window.location.reload()
            }
        } catch (error) {
            console.error('Erro ao excluir despesa fixa:', error)
            alert('Erro ao excluir despesa fixa.')
        } finally {
            setIsDeletingRecurring(false)
        }
    }

    const filteredPets = selectedArea === 'all'
        ? petsToday
        : petsToday.filter(p => p.area === selectedArea)

    const formatCurrency = (value: number) => {
        return new Intl.NumberFormat('pt-BR', {
            style: 'currency',
            currency: 'BRL'
        }).format(value)
    }

    const getAreaStats = () => {
        const todayCount = selectedArea === 'all'
            ? petsToday.length
            : petsToday.filter(p => p.area === selectedArea).length

        const monthAppts = extractRecords.appointments.filter(a => {
            if (selectedArea === 'all') return true
            const catName = (a.services as any)?.service_categories?.name || ''
            if (selectedArea === 'banho_tosa') return catName.includes('Banho') || catName.includes('Tosa')
            if (selectedArea === 'creche') return catName.includes('Creche')
            if (selectedArea === 'hotel') return catName.includes('Hospedagem') || catName.includes('Hotel')
            return false
        })

        const monthCount = monthAppts.length
        const revenue = monthAppts
            .filter(a => a.payment_status === 'paid')
            .reduce((sum, a) => sum + getApptAmount(a), 0)

        return { todayCount, monthCount, revenue }
    }

    if (loading) {
        return (
            <div className={styles.loading}>
                <div className={styles.spinner} />
                <p>Carregando dashboard...</p>
            </div>
        )
    }

    const currentStats = getAreaStats()

    return (
        <div className={styles.container}>
            {/* Header */}
            <div className={styles.header}>
                <div>
                    <h1 className={styles.title}>👋 Olá, Proprietário</h1>
                    <p className={styles.subtitle}>Painel de Gestão do Pet Shop</p>
                </div>
            </div>

            {/* Operational Stats */}
            <div className={styles.financialGrid}>
                <div className={styles.financialCard}>
                    <div className={styles.cardIcon}>👤</div>
                    <div className={styles.cardContent}>
                        <span className={styles.cardValue}>{stats.tutors}</span>
                        <span className={styles.cardLabel}>Total de Tutores</span>
                    </div>
                </div>
                <div className={styles.financialCard}>
                    <div className={styles.cardIcon}>🐾</div>
                    <div className={styles.cardContent}>
                        <span className={styles.cardValue}>{stats.pets}</span>
                        <span className={styles.cardLabel}>Pets Cadastrados</span>
                    </div>
                </div>
                <div className={styles.financialCard}>
                    <div className={styles.cardIcon}>📅</div>
                    <div className={styles.cardContent}>
                        <span className={styles.cardValue}>{stats.appointmentsToday}</span>
                        <span className={styles.cardLabel}>Agendamentos Hoje</span>
                    </div>
                </div>
                <div className={styles.financialCard}>
                    <div className={styles.cardIcon}>🎂</div>
                    <div className={styles.cardContent}>
                        <span className={styles.cardValue}>{birthdayUsers.length}</span>
                        <span className={styles.cardLabel}>Aniversariantes do Mês</span>
                    </div>
                </div>
            </div>

            {/* Card Detalhado Aniversariantes do Mês */}
            <div className={styles.birthdayCard} style={{ marginBottom: '2rem' }}>
                <div className={styles.birthdayHeader}>
                    <h3 className={styles.birthdayTitle}>
                        <span>🎂</span> Aniversariantes do Mês (Colaboradores & Equipe)
                    </h3>
                    <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
                        <span className={styles.birthdayBadge}>
                            {birthdayUsers.length} {birthdayUsers.length === 1 ? 'aniversariante' : 'aniversariantes'} em {new Date().toLocaleString('pt-BR', { month: 'long' })}
                        </span>
                        <Link href="/owner/usuarios" style={{ fontSize: '0.85rem', color: '#c084fc', textDecoration: 'none', fontWeight: 600 }}>
                            Gerenciar Usuários →
                        </Link>
                    </div>
                </div>

                {birthdayUsers.length > 0 ? (
                    <div className={styles.birthdayList}>
                        {birthdayUsers.map(bUser => (
                            <div key={bUser.id} className={styles.birthdayItem}>
                                <div className={styles.birthdayUser}>
                                    <div className={styles.birthdayAvatar}>
                                        {bUser.full_name.charAt(0).toUpperCase()}
                                    </div>
                                    <div className={styles.birthdayInfo}>
                                        <span className={styles.birthdayName}>{bUser.full_name}</span>
                                        <span className={styles.birthdayRole}>{bUser.role}</span>
                                    </div>
                                </div>
                                <div className={`${styles.birthdayDateTag} ${bUser.isToday ? styles.birthdayToday : ''}`}>
                                    {bUser.isToday ? '🎉 É HOJE!' : `Dia ${bUser.day.toString().padStart(2, '0')}`}
                                </div>
                            </div>
                        ))}
                    </div>
                ) : (
                    <div className={styles.birthdayEmpty}>
                        🎉 Nenhum colaborador ou funcionário faz aniversário neste mês.
                    </div>
                )}
            </div>

            {/* Financial Summary */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.75rem' }}>
                <h2 className={styles.sectionTitle} style={{ margin: 0 }}>💰 Resumo Financeiro</h2>
                <Link href="/owner/financeiro" style={{ fontSize: '0.85rem', color: '#c084fc', textDecoration: 'none', fontWeight: 600 }}>
                    Controle Financeiro Completo →
                </Link>
            </div>

            <div className={styles.financialFilterBar}>
                <div className={styles.financialFilterControls}>
                    <div className={styles.financialDateGroup}>
                        <label>De:</label>
                        <input
                            type="date"
                            value={startDate}
                            onChange={e => setStartDate(e.target.value)}
                            className={styles.financialDateInput}
                        />
                    </div>
                    <div className={styles.financialDateGroup}>
                        <label>Até:</label>
                        <input
                            type="date"
                            value={endDate}
                            onChange={e => setEndDate(e.target.value)}
                            className={styles.financialDateInput}
                        />
                    </div>
                </div>
                <div className={styles.financialQuickBtns}>
                    <button
                        type="button"
                        onClick={() => {
                            const range = getCurrentMonthRange()
                            setStartDate(range.startDate)
                            setEndDate(range.endDate)
                        }}
                        className={styles.financialQuickBtn}
                    >
                        📅 Mês Atual (Completo)
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            const range = getCurrentMonthRange()
                            const now = new Date()
                            const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
                            setStartDate(range.startDate)
                            setEndDate(todayStr)
                        }}
                        className={styles.financialQuickBtn}
                    >
                        ⏱️ Até Hoje
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            const startObj = new Date(startDate + 'T00:00:00')
                            const prevYear = startObj.getMonth() === 0 ? startObj.getFullYear() - 1 : startObj.getFullYear()
                            const prevMonth = startObj.getMonth() === 0 ? 11 : startObj.getMonth() - 1
                            const pStart = `${prevYear}-${String(prevMonth + 1).padStart(2, '0')}-01`
                            const pLastDay = new Date(prevYear, prevMonth + 1, 0).getDate()
                            const pEnd = `${prevYear}-${String(prevMonth + 1).padStart(2, '0')}-${String(pLastDay).padStart(2, '0')}`
                            setStartDate(pStart)
                            setEndDate(pEnd)
                        }}
                        className={styles.financialQuickBtn}
                    >
                        ⏪ Mês Anterior
                    </button>
                </div>
            </div>

            <div className={styles.financialGrid}>
                <div
                    className={`${styles.financialCard} ${styles.clickable}`}
                    onClick={() => handleOpenExtract('revenue')}
                >
                    <div className={styles.cardIcon}>💰</div>
                    <div className={styles.cardContent}>
                        <span className={styles.cardValue}>{formatCurrency(financials.revenue)}</span>
                        <span className={styles.cardLabel}>
                            {startDate === getCurrentMonthRange().startDate && endDate === getCurrentMonthRange().endDate ? 'Faturamento (Mês Atual)' : 'Faturamento (Período)'}
                        </span>
                    </div>
                    <span className={`${styles.growth} ${financials.monthlyGrowth >= 0 ? styles.positive : styles.negative}`}>
                        {financials.monthlyGrowth >= 0 ? '+' : ''}{financials.monthlyGrowth}%
                    </span>
                </div>
                <div
                    className={`${styles.financialCard} ${styles.clickable}`}
                    onClick={() => handleOpenExtract('expenses')}
                >
                    <div className={styles.cardIcon}>📉</div>
                    <div className={styles.cardContent}>
                        <span className={`${styles.cardValue} ${styles.expense}`}>{formatCurrency(financials.expenses)}</span>
                        <span className={styles.cardLabel}>
                            {startDate === getCurrentMonthRange().startDate && endDate === getCurrentMonthRange().endDate ? 'Despesas (Mês Atual)' : 'Despesas (Período)'}
                        </span>
                    </div>
                    <span className={`${styles.growth} ${financials.expenseGrowth <= 0 ? styles.positive : styles.negative}`}>
                        {financials.expenseGrowth >= 0 ? '+' : ''}{financials.expenseGrowth}%
                    </span>
                </div>
                <div
                    className={`${styles.financialCard} ${styles.clickable}`}
                    onClick={() => handleOpenExtract('revenue')}
                >
                    <div className={styles.cardIcon}>📈</div>
                    <div className={styles.cardContent}>
                        <span className={`${styles.cardValue} ${styles.profit} ${financials.profit < 0 ? styles.negative : ''}`}>
                            {formatCurrency(financials.profit)}
                        </span>
                        <span className={styles.cardLabel}>Lucro Líquido</span>
                    </div>
                </div>
                <div
                    className={`${styles.financialCard} ${styles.clickable}`}
                    onClick={() => handleOpenExtract('pending')}
                >
                    <div className={styles.cardIcon}>⏳</div>
                    <div className={styles.cardContent}>
                        <span className={styles.cardValue} style={{ color: '#f59e0b' }}>{formatCurrency(financials.pendingPayments)}</span>
                        <span className={styles.cardLabel}>
                            {startDate === getCurrentMonthRange().startDate && endDate === getCurrentMonthRange().endDate ? 'A Receber (Mês Atual)' : 'A Receber (Período)'}
                        </span>
                        <span style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.65)', marginTop: '0.2rem', display: 'block' }}>
                            + {formatCurrency(financials.forecastPayments)} previstos no período
                        </span>
                    </div>
                </div>
            </div>

            {/* New Stats Charts Section */}
            <h2 className={styles.sectionTitle}>📊 Perfil dos Pets & Contratos</h2>
            <div className={styles.statsGrid}>
                <div className={styles.chartCard}>
                    <h3 className={styles.chartTitle}>Gênero dos Pets</h3>
                    <div className={styles.chartWrapper}>
                        <ResponsiveContainer width="100%" height={250}>
                            <PieChart>
                                    <Pie
                                        data={petDistribution.gender}
                                        cx="50%"
                                        cy="50%"
                                        innerRadius={60}
                                        outerRadius={80}
                                        paddingAngle={5}
                                        dataKey="value"
                                        label={false}
                                        labelLine={false}
                                    >
                                        {petDistribution.gender.map((entry, index) => (
                                            <Cell key={`cell-${index}`} fill={entry.color} />
                                        ))}
                                    </Pie>
                                <Tooltip 
                                    contentStyle={{ background: 'rgba(0,0,0,0.8)', border: 'none', borderRadius: '8px', color: '#fff' }}
                                    itemStyle={{ color: '#fff' }}
                                />
                                <Legend 
                                    verticalAlign="bottom" 
                                    height={40} 
                                    wrapperStyle={{ paddingTop: '30px', fontSize: '12px' }}
                                    formatter={(value, entry: any) => `${value} (${entry.payload.value})`}
                                />
                            </PieChart>
                        </ResponsiveContainer>
                    </div>
                </div>

                <div className={styles.chartCard}>
                    <h3 className={styles.chartTitle}>Espécie dos Pets</h3>
                    <div className={styles.chartWrapper}>
                        <ResponsiveContainer width="100%" height={250}>
                            <PieChart>
                                    <Pie
                                        data={petDistribution.species}
                                        cx="50%"
                                        cy="50%"
                                        innerRadius={60}
                                        outerRadius={80}
                                        paddingAngle={5}
                                        dataKey="value"
                                        label={false}
                                        labelLine={false}
                                    >
                                        {petDistribution.species.map((entry, index) => (
                                            <Cell key={`cell-${index}`} fill={entry.color} />
                                        ))}
                                    </Pie>
                                <Tooltip 
                                    contentStyle={{ background: 'rgba(0,0,0,0.8)', border: 'none', borderRadius: '8px', color: '#fff' }}
                                    itemStyle={{ color: '#fff' }}
                                />
                                <Legend 
                                    verticalAlign="bottom" 
                                    height={36} 
                                    wrapperStyle={{ paddingTop: '20px' }}
                                    formatter={(value, entry: any) => `${value} (${entry.payload.value})`}
                                />
                            </PieChart>
                        </ResponsiveContainer>
                    </div>
                </div>

                <div className={styles.chartCard}>
                    <h3 className={styles.chartTitle}>Pets por Modalidade</h3>
                    <div className={styles.chartWrapper}>
                        <ResponsiveContainer width="100%" height={250}>
                            <PieChart>
                                <Pie
                                    data={petDistribution.services}
                                    cx="50%"
                                    cy="50%"
                                    innerRadius={60}
                                    outerRadius={80}
                                    paddingAngle={5}
                                    dataKey="value"
                                    label={false}
                                    labelLine={false}
                                >
                                    {petDistribution.services.map((entry, index) => (
                                        <Cell key={`cell-${index}`} fill={entry.color} />
                                    ))}
                                </Pie>
                                <Tooltip 
                                    contentStyle={{ background: 'rgba(0,0,0,0.8)', border: 'none', borderRadius: '8px', color: '#fff' }}
                                    itemStyle={{ color: '#fff' }}
                                />
                                <Legend 
                                    verticalAlign="bottom" 
                                    height={36} 
                                    wrapperStyle={{ paddingTop: '20px', fontSize: '11px' }}
                                    formatter={(value, entry: any) => `${value} (${entry.payload.value})`}
                                />
                            </PieChart>
                        </ResponsiveContainer>
                    </div>
                </div>

                <div className={styles.counterCard}>
                    <div className={styles.counterIcon}>📦</div>
                    <div className={styles.counterContent}>
                        <span className={styles.counterValue}>{activePackagesCount}</span>
                        <span className={styles.counterLabel}>Pacotes em Contrato</span>
                        <Link href="/owner/packages" className={styles.counterLink}>Gerenciar Pacotes</Link>
                    </div>
                </div>
            </div>

            {/* Area Filter Tabs */}
            <div className={styles.areaTabs}>
                {(['all', 'banho_tosa', 'creche', 'hotel'] as ServiceArea[]).map(area => (
                    <button
                        key={area}
                        className={`${styles.areaTab} ${selectedArea === area ? styles.active : ''}`}
                        onClick={() => setSelectedArea(area)}
                    >
                        <span>{areaIcons[area]}</span>
                        <span>{area === 'all' ? 'Todas' : areaLabels[area].split(' ').slice(1).join(' ')}</span>
                        <span className={styles.tabCount}>
                            {area === 'all'
                                ? petsToday.length
                                : petsToday.filter(p => p.area === area).length}
                        </span>
                    </button>
                ))}
            </div>

            {/* Dashboard Content Grid */}
            <div className={styles.mainGrid}>
                {/* Pets List */}
                <div className={styles.petsSection}>
                    <h2 className={styles.sectionTitle}>
                        {areaLabels[selectedArea]} - Pets de Hoje
                    </h2>

                    <div className={styles.petsList}>
                        {filteredPets.map(pet => (
                            <div key={pet.id} className={styles.petCard}>
                                <div className={styles.petAvatar}>
                                    <span>{areaIcons[pet.area]}</span>
                                </div>
                                <div className={styles.petInfo}>
                                    <div className={styles.petHeader}>
                                        <span className={styles.petName}>{pet.name}</span>
                                        <span className={`${styles.statusBadge} ${styles[pet.status]}`}>
                                            {statusLabels[pet.status]}
                                        </span>
                                    </div>
                                    <span className={styles.petBreed}>{pet.breed}</span>
                                    <span className={styles.petService}>{pet.service}</span>
                                </div>
                                <div className={styles.petMeta}>
                                    <span className={styles.ownerName}>{pet.ownerName}</span>
                                    {pet.checkedInAt && (
                                        <span className={styles.checkInTime}>Check-in: {pet.checkedInAt}</span>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>

                    {filteredPets.length === 0 && (
                        <div className={styles.emptyState}>
                            <span>🐾</span>
                            <p>Nenhum pet nesta área hoje (Agendamentos em breve)</p>
                        </div>
                    )}
                </div>

                {/* Recent Expenses Section */}
                <div className={styles.sidebarSection}>
                    <div className={styles.sectionHeader}>
                        <h2 className={styles.sectionTitle}>📉 Últimas Despesas</h2>
                        <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
                            <Link href="/owner/financeiro" className={styles.addExpenseBtn}>+ Nova</Link>
                            <Link href="/owner/financeiro" className={styles.viewMoreLink}>Ver Tudo</Link>
                        </div>
                    </div>
                    <div className={styles.recentExpensesList}>
                        {recentExpenses.map(expense => (
                            <div key={expense.id} className={styles.expenseItem}>
                                <div className={styles.expenseMain}>
                                    <span className={styles.expenseName}>{expense.name || expense.category}</span>
                                    <span className={styles.expenseDate}>
                                        {new Date(expense.date).toLocaleDateString('pt-BR')}
                                    </span>
                                </div>
                                <span className={styles.expenseAmount}>
                                    {formatCurrency(expense.amount)}
                                </span>
                            </div>
                        ))}
                        {recentExpenses.length === 0 && (
                            <div className={styles.emptyRecent}>
                                <p>Nenhuma despesa registrada.</p>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Extract Modal */}
            {isExtractModalOpen && extractRecords.type && (
                <div className={styles.modalOverlay} onClick={() => setIsExtractModalOpen(false)}>
                    <div className={styles.modalContent} onClick={e => e.stopPropagation()}>
                        <button className={styles.closeButton} onClick={() => setIsExtractModalOpen(false)}>×</button>

                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', borderBottom: '1px solid rgba(255,255,255,0.1)', paddingBottom: '1rem', paddingRight: '2rem', gap: '1rem', flexWrap: 'wrap' }}>
                            <h2 style={{ margin: 0 }}>
                                {extractRecords.type === 'revenue' && '📜 Extrato de Faturamento'}
                                {extractRecords.type === 'expenses' && '📉 Extrato de Despesas'}
                                {extractRecords.type === 'pending' && '⏳ Contas a Receber & Previsões'}
                            </h2>
                            <div style={{ flex: 1, minWidth: '200px' }}>
                                <input
                                    type="text"
                                    placeholder="🔍 Pesquisar por nome..."
                                    value={extractSearchTerm}
                                    onChange={(e) => setExtractSearchTerm(e.target.value)}
                                    style={{
                                        width: '100%',
                                        padding: '0.4rem 0.8rem',
                                        background: 'rgba(0,0,0,0.2)',
                                        border: '1px solid rgba(255,255,255,0.1)',
                                        borderRadius: '6px',
                                        color: 'white',
                                        fontSize: '0.9rem'
                                    }}
                                />
                            </div>
                        </div>

                        {extractRecords.type === 'pending' && (
                            <div style={{
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '0.75rem',
                                marginBottom: '1.25rem',
                                background: 'rgba(255,255,255,0.03)',
                                padding: '0.85rem 1rem',
                                borderRadius: '10px',
                                border: '1px solid rgba(255,255,255,0.08)'
                            }}>
                                {/* Abas de Visualização */}
                                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                                    <button
                                        type="button"
                                        onClick={() => setPendingTab('realized')}
                                        style={{
                                            padding: '0.45rem 0.9rem',
                                            borderRadius: '6px',
                                            border: 'none',
                                            cursor: 'pointer',
                                            fontSize: '0.85rem',
                                            fontWeight: 600,
                                            background: pendingTab === 'realized' ? '#e67e22' : 'rgba(255,255,255,0.08)',
                                            color: 'white',
                                            boxShadow: pendingTab === 'realized' ? '0 2px 8px rgba(230, 126, 34, 0.4)' : 'none',
                                            transition: 'all 0.2s'
                                        }}
                                    >
                                        🚨 Pendências Reais ({formatCurrency(financials.pendingPayments)})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setPendingTab('forecast')}
                                        style={{
                                            padding: '0.45rem 0.9rem',
                                            borderRadius: '6px',
                                            border: 'none',
                                            cursor: 'pointer',
                                            fontSize: '0.85rem',
                                            fontWeight: 600,
                                            background: pendingTab === 'forecast' ? '#3498db' : 'rgba(255,255,255,0.08)',
                                            color: 'white',
                                            boxShadow: pendingTab === 'forecast' ? '0 2px 8px rgba(52, 152, 219, 0.4)' : 'none',
                                            transition: 'all 0.2s'
                                        }}
                                    >
                                        📅 Previsão de Recebimentos ({formatCurrency(financials.forecastPayments)})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setPendingTab('all')}
                                        style={{
                                            padding: '0.45rem 0.9rem',
                                            borderRadius: '6px',
                                            border: 'none',
                                            cursor: 'pointer',
                                            fontSize: '0.85rem',
                                            fontWeight: 600,
                                            background: pendingTab === 'all' ? 'rgba(255,255,255,0.25)' : 'rgba(255,255,255,0.08)',
                                            color: 'white',
                                            transition: 'all 0.2s'
                                        }}
                                    >
                                        📑 Todos ({formatCurrency(financials.pendingPayments + financials.forecastPayments)})
                                    </button>
                                </div>

                                {/* Ordenação */}
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', fontSize: '0.85rem' }}>
                                    <span style={{ color: 'rgba(255,255,255,0.7)' }}>Ordenar por:</span>
                                    <select
                                        value={pendingSortField}
                                        onChange={(e) => setPendingSortField(e.target.value as any)}
                                        style={{
                                            background: 'rgba(0,0,0,0.4)',
                                            border: '1px solid rgba(255,255,255,0.15)',
                                            color: 'white',
                                            padding: '0.35rem 0.6rem',
                                            borderRadius: '6px',
                                            fontSize: '0.85rem',
                                            cursor: 'pointer'
                                        }}
                                    >
                                        <option value="date">📅 Data</option>
                                        <option value="name">🔤 Nome do Pet</option>
                                        <option value="amount">💰 Valor</option>
                                    </select>
                                    <button
                                        type="button"
                                        onClick={() => setPendingSortDirection(prev => prev === 'asc' ? 'desc' : 'asc')}
                                        style={{
                                            background: 'rgba(255,255,255,0.1)',
                                            border: '1px solid rgba(255,255,255,0.2)',
                                            color: 'white',
                                            padding: '0.35rem 0.7rem',
                                            borderRadius: '6px',
                                            cursor: 'pointer',
                                            fontSize: '0.85rem',
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '0.3rem'
                                        }}
                                        title="Alternar entre ordem crescente e decrescente"
                                    >
                                        {pendingSortDirection === 'asc' ? '⬆️ Ordem Crescente' : '⬇️ Ordem Decrescente'}
                                    </button>
                                </div>

                                <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer', color: 'rgba(255,255,255,0.85)', userSelect: 'none', fontSize: '0.85rem' }}>
                                    <input
                                        type="checkbox"
                                        checked={applyPeriodFilterToPending}
                                        onChange={(e) => setApplyPeriodFilterToPending(e.target.checked)}
                                        style={{ cursor: 'pointer' }}
                                    />
                                    <span>Filtrar pelo período selecionado ({startDate} até {endDate})</span>
                                </label>
                            </div>
                        )}

                        <div className={styles.extractList}>
{(() => {
    const filterByPeriod = (dateStr?: string | null) => {
        const clean = getCleanDate(dateStr)
        if (!clean) return false
        return clean >= startDate && clean <= endDate
    }

    // 1. Filtragem de Agendamentos
    let apptsSource = extractRecords.type === 'revenue' 
        ? extractRecords.appointments.filter(a => a.payment_status === 'paid')
        : (extractRecords.type === 'pending' ? extractRecords.allPending : [])

    if (extractRecords.type === 'pending') {
        if (pendingTab === 'realized') {
            apptsSource = apptsSource.filter(a => isApptRealized(a))
        } else if (pendingTab === 'forecast') {
            apptsSource = apptsSource.filter(a => !isApptRealized(a))
        }

        if (applyPeriodFilterToPending) {
            apptsSource = apptsSource.filter(a => filterByPeriod(a.scheduled_at))
        }
    }

    const filteredAppts = apptsSource
        .filter(a => {
            if (!extractSearchTerm) return true
            const search = extractSearchTerm.toLowerCase()
            return a.pets?.name?.toLowerCase().includes(search) || 
                   a.services?.name?.toLowerCase().includes(search) ||
                   a.pets?.customers?.name?.toLowerCase().includes(search)
        })

    // 2. Filtragem de Vendas (Petshop)
    let salesSource = extractRecords.type === 'pending' && pendingTab !== 'forecast'
        ? extractRecords.pendingSales
        : []

    if (extractRecords.type === 'pending' && applyPeriodFilterToPending) {
        salesSource = salesSource.filter(s => filterByPeriod(s.created_at))
    }

    const filteredSales = salesSource
        .filter(s => {
            if (!extractSearchTerm) return true
            const search = extractSearchTerm.toLowerCase()
            return (s.product_name || s.description || '')?.toLowerCase().includes(search) || 
                   s.pets?.name?.toLowerCase().includes(search) ||
                   s.pets?.customers?.name?.toLowerCase().includes(search)
        })

    // 3. Filtragem de Pacotes
    let pkgsSource = extractRecords.type === 'pending'
        ? extractRecords.pendingPackages
        : []

    if (extractRecords.type === 'pending') {
        if (pendingTab === 'realized') {
            pkgsSource = pkgsSource.filter(p => isPackageRealized(p))
        } else if (pendingTab === 'forecast') {
            pkgsSource = pkgsSource.filter(p => !isPackageRealized(p))
        }

        if (applyPeriodFilterToPending) {
            pkgsSource = pkgsSource.filter(p => filterByPeriod(getPackageEffectiveDate(p)))
        }
    }

    const filteredPackages = pkgsSource
        .filter(p => {
            if (!extractSearchTerm) return true
            const search = extractSearchTerm.toLowerCase()
            return p.service_packages?.name?.toLowerCase().includes(search) || 
                   p.pets?.name?.toLowerCase().includes(search) ||
                   p.pets?.customers?.name?.toLowerCase().includes(search) ||
                   p.customers?.name?.toLowerCase().includes(search)
        })

    // 4. Filtragem de Transações de Receitas/Despesas
    const filteredTxs = extractRecords.type !== 'pending' ? extractRecords.transactions
        .filter(t => extractRecords.type === 'revenue' ? t.type === 'income' : t.type === 'expense')
        .filter(t => {
            if (!extractSearchTerm) return true
            const search = extractSearchTerm.toLowerCase()
            return t.name?.toLowerCase().includes(search) || 
                   t.category?.toLowerCase().includes(search) ||
                   (t.description || '').toLowerCase().includes(search)
        }) : []

    // 5. Unificação e ordenação para Pendências
    type PendingDisplayItem = {
        id: string
        type: 'appointment' | 'sale' | 'package'
        petName: string
        customerName: string
        title: string
        date: string
        amount: number
        isRealized: boolean
        originalAmount?: number
        discountPercent?: number
        partialPaid?: number
        raw: any
    }

    const pendingItems: PendingDisplayItem[] = extractRecords.type === 'pending' ? [
        ...filteredAppts.map(appt => ({
            id: appt.id,
            type: 'appointment' as const,
            petName: appt.pets?.name || 'Pet',
            customerName: appt.pets?.customers?.name || 'Sem tutor',
            title: `${appt.pets?.name || 'Pet'} (${appt.pets?.customers?.name || 'Sem tutor'}) • ${appt.services?.name || 'Serviço'}${appt.package_credit_id ? ' (Adicional de Pacote)' : ''}`,
            date: appt.scheduled_at,
            amount: getApptAmount(appt),
            isRealized: isApptRealized(appt),
            raw: appt
        })),
        ...filteredSales.map(sale => ({
            id: sale.id,
            type: 'sale' as const,
            petName: sale.pets?.name || 'Avulso',
            customerName: sale.pets?.customers?.name || 'Sem tutor',
            title: `🛍️ ${sale.product_name || 'Venda Petshop'} (${sale.pets?.customers?.name || 'Sem tutor'})`,
            date: sale.created_at,
            amount: Number(sale.total_price || 0),
            isRealized: true,
            raw: sale
        })),
        ...filteredPackages.map(pkg => {
            const petName = pkg.pets?.name || 'Pet'
            const tutorName = pkg.pets?.customers?.name || pkg.customers?.name || 'Sem tutor'
            const effectiveDate = getPackageEffectiveDate(pkg)
            const isRealized = isPackageRealized(pkg)
            const originalAmount = getPackageOriginalAmount(pkg)
            const discountPercent = Number(pkg.discount_percent || 0)
            const partialPaid = getPackagePartialPaid(pkg.id)
            return {
                id: pkg.id,
                type: 'package' as const,
                petName,
                customerName: tutorName,
                title: `${petName} (${tutorName}) • Pacote: ${pkg.service_packages?.name || 'Serviço'}`,
                date: effectiveDate || pkg.purchased_at,
                amount: getPackageAmount(pkg),
                isRealized,
                originalAmount,
                discountPercent,
                partialPaid,
                raw: pkg
            }
        })
    ].sort((a, b) => {
        if (pendingSortField === 'date') {
            const timeA = getTimeFromDate(a.date)
            const timeB = getTimeFromDate(b.date)
            return pendingSortDirection === 'asc' ? timeA - timeB : timeB - timeA
        }
        if (pendingSortField === 'amount') {
            return pendingSortDirection === 'asc' ? a.amount - b.amount : b.amount - a.amount
        }
        // nome
        const comp = a.petName.localeCompare(b.petName)
        return pendingSortDirection === 'asc' ? comp : -comp
    }) : []

    const totalFiltered = extractRecords.type === 'pending'
        ? pendingItems.reduce((acc, item) => acc + item.amount, 0)
        : filteredAppts.reduce((acc, a) => acc + getApptAmount(a), 0) +
          filteredTxs.reduce((acc, t) => acc + Number(t.amount || 0), 0)

    const isEmpty = extractRecords.type === 'pending'
        ? pendingItems.length === 0
        : (filteredAppts.length === 0 && filteredTxs.length === 0)

    return (
        <>
            {!isEmpty && (
                <div style={{ padding: '0.8rem 1rem', background: 'rgba(255,255,255,0.05)', borderRadius: '8px', marginBottom: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <strong>{extractRecords.type === 'pending' ? 'Total em Exibição:' : 'Total Filtrado:'}</strong>
                        <span style={{ fontSize: '1.15rem', fontWeight: 'bold', color: extractRecords.type === 'expenses' ? '#ef4444' : '#10b981' }}>
                            {formatCurrency(totalFiltered)}
                        </span>
                        {extractRecords.type === 'pending' && (
                            <span style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.6)' }}>
                                ({pendingItems.length} {pendingItems.length === 1 ? 'item' : 'itens'})
                            </span>
                        )}
                    </div>
                    
                    {extractRecords.type === 'pending' && pendingItems.length > 0 && (
                        <button
                            className={styles.confirmPayBtn}
                            style={{ backgroundColor: '#10b981', padding: '0.4rem 1rem', fontSize: '0.85rem' }}
                            onClick={() => handlePayAllFiltered(filteredAppts, filteredSales, filteredPackages, totalFiltered)}
                        >
                            Pagar Tudo Exibido ({formatCurrency(totalFiltered)})
                        </button>
                    )}
                </div>
            )}

            {/* Renderização de itens pendentes unificados e ordenados */}
            {extractRecords.type === 'pending' && pendingItems.map(item => (
                <div key={`${item.type}-${item.id}`} className={styles.extractItem}>
                    <div className={styles.extractInfo}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                            <strong>{item.title}</strong>
                            {(item.type === 'appointment' || item.type === 'package') && (
                                item.isRealized ? (
                                    <span style={{ fontSize: '0.7rem', padding: '2px 6px', borderRadius: '4px', background: 'rgba(230, 126, 34, 0.2)', color: '#e67e22', border: '1px solid rgba(230, 126, 34, 0.4)', fontWeight: 600 }}>
                                        ⚠️ Realizado
                                    </span>
                                ) : (
                                    <span style={{ fontSize: '0.7rem', padding: '2px 6px', borderRadius: '4px', background: 'rgba(52, 152, 219, 0.2)', color: '#3498db', border: '1px solid rgba(52, 152, 219, 0.4)', fontWeight: 600 }}>
                                        📅 Previsto
                                    </span>
                                )
                            )}
                            {item.type === 'sale' && (
                                <span style={{ fontSize: '0.7rem', padding: '2px 6px', borderRadius: '4px', background: 'rgba(16, 185, 129, 0.2)', color: '#10b981', border: '1px solid rgba(16, 185, 129, 0.4)', fontWeight: 600 }}>
                                    🛍️ Venda Petshop
                                </span>
                            )}
                            {item.type === 'package' && (
                                <>
                                    <span style={{ fontSize: '0.7rem', padding: '2px 6px', borderRadius: '4px', background: 'rgba(155, 89, 182, 0.2)', color: '#9b59b6', border: '1px solid rgba(155, 89, 182, 0.4)', fontWeight: 600 }}>
                                        📦 Pacote
                                    </span>
                                    {(item.discountPercent || 0) > 0 && (
                                        <span style={{ fontSize: '0.7rem', padding: '2px 6px', borderRadius: '4px', background: 'rgba(16, 185, 129, 0.2)', color: '#10b981', border: '1px solid rgba(16, 185, 129, 0.4)', fontWeight: 600 }}>
                                            🏷️ -{item.discountPercent}% desc.
                                        </span>
                                    )}
                                    {(item.partialPaid || 0) > 0 && (
                                        <span style={{ fontSize: '0.7rem', padding: '2px 6px', borderRadius: '4px', background: 'rgba(243, 156, 18, 0.2)', color: '#f39c12', border: '1px solid rgba(243, 156, 18, 0.4)', fontWeight: 600 }}>
                                            💳 Pago parcial: {formatCurrency(item.partialPaid || 0)}
                                        </span>
                                    )}
                                </>
                            )}
                        </div>
                        <span style={{ fontSize: '0.8rem', color: 'rgba(255,255,255,0.6)' }}>
                            {item.type === 'appointment' ? 'Agendado para: ' : (item.type === 'package' ? 'Previsão / Vencimento: ' : 'Data: ')}
                            {item.date ? new Date(item.date.includes('T') ? item.date : item.date + 'T12:00:00').toLocaleDateString('pt-BR') : '-'}
                        </span>
                    </div>
                    <div className={styles.extractActions}>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
                            {item.type === 'package' && (item.discountPercent || 0) > 0 && (item.originalAmount || 0) > item.amount && (
                                <span style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.45)', textDecoration: 'line-through' }}>
                                    {formatCurrency(item.originalAmount || 0)}
                                </span>
                            )}
                            <span className={styles.extractAmount}>
                                {formatCurrency(item.amount)}
                            </span>
                        </div>
                        <div style={{ display: 'flex', gap: '0.5rem' }}>
                            {item.type === 'appointment' && (
                                <>
                                    <button
                                        className={styles.confirmPayBtn}
                                        onClick={() => handleConfirmPayment(item.id)}
                                    >
                                        Confirmar Pago
                                    </button>
                                    <button
                                        className={styles.confirmPayBtn}
                                        style={{ backgroundColor: '#f39c12' }}
                                        onClick={() => handlePartialPayment('appointment', item.id, item.amount, item.title)}
                                    >
                                        Pagar Parcial
                                    </button>
                                </>
                            )}
                            {item.type === 'sale' && (
                                <>
                                    <button
                                        className={styles.confirmPayBtn}
                                        onClick={() => handleConfirmPetshopPayment(item.id, item.raw.product_name || 'Venda', item.amount)}
                                    >
                                        Confirmar Pago
                                    </button>
                                    <button
                                        className={styles.confirmPayBtn}
                                        style={{ backgroundColor: '#f39c12' }}
                                        onClick={() => handlePartialPayment('sale', item.id, item.amount, item.title)}
                                    >
                                        Pagar Parcial
                                    </button>
                                </>
                            )}
                            {item.type === 'package' && (
                                <>
                                    <button
                                        className={styles.confirmPayBtn}
                                        onClick={() => handleConfirmPackagePayment(item.id, item.raw.service_packages?.name || 'Pacote', item.amount)}
                                    >
                                        Confirmar Pago
                                    </button>
                                    <button
                                        className={styles.confirmPayBtn}
                                        style={{ backgroundColor: '#f39c12' }}
                                        onClick={() => handlePartialPayment('package', item.id, item.amount, item.title)}
                                    >
                                        Pagar Parcial
                                    </button>
                                </>
                            )}
                        </div>
                    </div>
                </div>
            ))}

            {/* Renderização de itens de receita paga - UNIFICADO E ORDENADO POR DATA CRESCENTE */}
            {extractRecords.type === 'revenue' && (() => {
                const revenueItems = [
                    ...filteredAppts.map(appt => ({
                        id: `appt_${appt.id}`,
                        type: 'appointment' as const,
                        title: `${appt.pets?.name || 'Pet'} (${appt.pets?.customers?.name || 'Sem tutor'}) • ${appt.services?.name || 'Serviço'}${appt.package_credit_id ? ' (Adicional de Pacote)' : ''}`,
                        description: '',
                        rawDate: appt.paid_at || appt.scheduled_at,
                        amount: getApptAmount(appt),
                        category: (appt.services as any)?.service_categories?.name || 'Serviços',
                        rawTx: null as any
                    })),
                    ...filteredTxs.map(tx => ({
                        id: `tx_${tx.id}`,
                        type: 'transaction' as const,
                        title: tx.name ? `${tx.name}${tx.description ? ` - ${tx.description}` : ''}` : (tx.description || tx.category || 'Receita'),
                        description: tx.description || '',
                        rawDate: tx.date,
                        amount: Number(tx.amount || 0),
                        category: tx.category || 'Outros',
                        rawTx: tx
                    }))
                ].sort((a, b) => {
                    const timeDiff = getTimeFromDate(a.rawDate) - getTimeFromDate(b.rawDate)
                    if (timeDiff !== 0) return timeDiff
                    return a.title.localeCompare(b.title)
                })

                return revenueItems.map(item => (
                    <div key={item.id} className={styles.extractItem}>
                        <div className={styles.extractInfo}>
                            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'baseline', flexWrap: 'wrap' }}>
                                <strong>{item.title}</strong>
                                <span style={{ fontSize: '0.75rem', opacity: 0.7 }}>({item.category})</span>
                            </div>
                            {item.description && <span>{item.description}</span>}
                            <span>{formatDateBR(item.rawDate)}</span>
                        </div>
                        <div className={styles.extractActions}>
                            <span className={styles.extractAmount}>
                                {formatCurrency(item.amount)}
                            </span>
                            {item.type === 'transaction' && item.rawTx && (
                                <button
                                    className={styles.deleteBtn}
                                    onClick={() => handleDeleteTransaction(item.rawTx.id)}
                                >
                                    Excluir
                                </button>
                            )}
                        </div>
                    </div>
                ))
            })()}

            {/* Renderização de despesas - ORDENADO POR DATA CRESCENTE */}
            {extractRecords.type === 'expenses' && (() => {
                const sortedExpenses = [...filteredTxs].sort((a, b) => {
                    const timeDiff = getTimeFromDate(a.date) - getTimeFromDate(b.date)
                    if (timeDiff !== 0) return timeDiff
                    return (a.name || a.category || '').localeCompare(b.name || b.category || '')
                })

                return sortedExpenses.map(tx => (
                    <div key={tx.id} className={styles.extractItem}>
                        <div className={styles.extractInfo}>
                            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'baseline', flexWrap: 'wrap' }}>
                                <strong>{tx.name || tx.category}</strong>
                                <span style={{ fontSize: '0.75rem', opacity: 0.7 }}>({tx.category})</span>
                            </div>
                            {tx.description && <span>{tx.description}</span>}
                            <span>{formatDateBR(tx.date)}</span>
                        </div>
                        <div className={styles.extractActions}>
                            <span className={`${styles.extractAmount} ${styles.negativeValue}`}>
                                {formatCurrency(tx.amount)}
                            </span>
                            <button
                                className={styles.deleteBtn}
                                onClick={() => handleDeleteTransaction(tx.id)}
                            >
                                Excluir
                            </button>
                        </div>
                    </div>
                ))
            })()}

            {isEmpty && (
                <p className={styles.emptyExtract}>Nenhum registro encontrado para este termo/período.</p>
            )}
        </>
    )
})()}
                        </div>
                    </div>
                </div>
            )}

            <DeleteRecurringExpenseModal
                isOpen={recurringDeleteTargetTx !== null}
                mode="transaction"
                expenseName={recurringDeleteTargetTx?.name || recurringDeleteTargetTx?.category || 'Despesa Fixa'}
                expenseCategory={recurringDeleteTargetTx?.category}
                expenseAmount={recurringDeleteTargetTx ? Number(recurringDeleteTargetTx.amount || 0) : undefined}
                expenseDateLabel={recurringDeleteTargetTx ? `Lançamento: ${formatDateBR(recurringDeleteTargetTx.date)}` : undefined}
                isDeleting={isDeletingRecurring}
                onClose={() => setRecurringDeleteTargetTx(null)}
                onConfirmPermanent={() => handleConfirmOwnerRecurringDelete('permanent')}
                onConfirmSkipMonth={() => handleConfirmOwnerRecurringDelete('skip')}
            />
        </div>
    )
}
