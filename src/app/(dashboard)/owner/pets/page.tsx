
'use client'

import { useState, useEffect, useCallback, useMemo, useActionState, Suspense, useRef } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import styles from './page.module.css'
import { createClient } from '@/lib/supabase/client'
import { createPet, updatePet, deletePet, updatePetVaccineCard, searchPets } from '@/app/actions/pet'
import { sellPackageToPet, getPetPackagesWithUsage, deleteCustomerPackage, renewCustomerPackage } from '@/app/actions/package'
import { getPetAssessment } from '@/app/actions/petAssessment'
import { getPetAppointmentsByCategory as getPetAppointments, updateAppointmentStatus } from '@/app/actions/appointment'
import { getPetshopHistory, payPetshopSale, deletePetshopSale, createPetshopSale } from '@/app/actions/petshop'
import { createVaccine, deleteVaccine, getPetVaccines } from '@/app/actions/vaccine'
import PetAssessmentForm from '@/components/PetAssessmentForm'
import ImageUpload from '@/components/ImageUpload'
import PackagePaymentControls from '@/components/PackagePaymentControls'
import { maskPhone, getWhatsAppLink } from '@/utils/mask'
import BookingModal from '@/components/BookingModal'
import EditAppointmentModal from '@/components/EditAppointmentModal'

// Interfaces
interface Pet {
    id: string
    name: string
    species: 'dog' | 'cat' | 'other'
    breed: string | null
    gender: 'male' | 'female'
    size: 'small' | 'medium' | 'large' | 'giant' | null
    birth_date: string | null
    weight_kg: number | null
    is_neutered: boolean
    existing_conditions: string | null
    perfume_allowed?: boolean | null
    accessories_allowed?: boolean | null
    allergies?: string | null
    special_care?: string | null
    responsible2_name: string | null
    responsible2_phone: string | null
    // vaccination_up_to_date: boolean (remodelado: removido da UI)
    customer_id: string
    customers: { id: string, name: string, phone_1: string | null } | null
    photo_url?: string | null
    vaccine_card_urls?: string[] | null
    is_adapted?: boolean
    color?: string | null
    characteristics?: string | null
    is_deceased?: boolean
    is_active?: boolean
}

interface Customer {
    id: string
    name: string
    phone_1: string | null
}

const initialState = {
    message: '',
    success: false
}

function PetsContent() {
    const router = useRouter()
    const supabase = createClient()
    const [pets, setPets] = useState<Pet[]>([])
    const [customers, setCustomers] = useState<Customer[]>([])
    const [loading, setLoading] = useState(true)
    const [showModal, setShowModal] = useState(false)
    const [selectedPet, setSelectedPet] = useState<Pet | null>(null)
    const [returnToUrl, setReturnToUrl] = useState<string | null>(null)

    // Package States
    const [petPackages, setPetPackages] = useState<any[]>([])
    const [availablePackages, setAvailablePackages] = useState<any[]>([])
    const [selectedPackageId, setSelectedPackageId] = useState('')
    const [isSelling, setIsSelling] = useState(false)
    const [prefWeekdays, setPrefWeekdays] = useState<number[]>([])
    const [prefTime, setPrefTime] = useState('')
    // Define a data atual considerando o fuso horário local para o campo Data de Início
    const todayLocal = new Date(new Date().getTime() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0]
    const [scheduleStartDate, setScheduleStartDate] = useState(todayLocal) // Data de início das sessões
    const [packagePaymentDueDate, setPackagePaymentDueDate] = useState(todayLocal) // Data prevista de pagamento / vencimento
    const [hasTaxiPackage, setHasTaxiPackage] = useState(false)
    const [taxiFeePackage, setTaxiFeePackage] = useState(0)
    const [isAutoSchedule, setIsAutoSchedule] = useState(true)
    const [isAutoRenew, setIsAutoRenew] = useState(true)
    const [packageDiscountType, setPackageDiscountType] = useState<'percent' | 'fixed'>('percent')
    const [packageDiscountValue, setPackageDiscountValue] = useState<number>(0)
    const [petSlots, setPetSlots] = useState<Record<string, any[]>>({})
    const [expandedSlotPackage, setExpandedSlotPackage] = useState<string | null>(null)
    const [reschedulingSlot, setReschedulingSlot] = useState<any | null>(null)
    const [slotNewDate, setSlotNewDate] = useState('')
    const [slotNewTime, setSlotNewTime] = useState('')

    // Categorização e agrupamento dos pacotes disponíveis
    const getPackageCategory = useCallback((pkg: any): string => {
        if (pkg.package_items && Array.isArray(pkg.package_items) && pkg.package_items.length > 0) {
            for (const item of pkg.package_items) {
                const catName = item.services?.service_categories?.name || item.services?.category
                if (catName) {
                    const norm = catName.trim().toLowerCase()
                    if (norm.includes('creche')) return 'Creche'
                    if (norm.includes('banho') || norm.includes('tosa')) return 'Banho e Tosa'
                    if (norm.includes('hospedagem') || norm.includes('hotel')) return 'Hospedagem'
                    if (norm.includes('veterin')) return 'Veterinário'
                    if (norm.includes('adestram') || norm.includes('treino')) return 'Adestramento'
                    return item.services?.service_categories?.name || catName
                }
            }
        }

        const nameNorm = (pkg.name || '').toLowerCase()
        if (nameNorm.includes('creche')) return 'Creche'
        if (nameNorm.includes('banho') || nameNorm.includes('tosa')) return 'Banho e Tosa'
        if (nameNorm.includes('hospedagem') || nameNorm.includes('hotel')) return 'Hospedagem'
        if (nameNorm.includes('veterin')) return 'Veterinário'
        if (nameNorm.includes('adestram') || nameNorm.includes('treino')) return 'Adestramento'

        return 'Outros'
    }, [])

    const packageCategoryOrder = ['Creche', 'Banho e Tosa', 'Hospedagem', 'Veterinário', 'Adestramento', 'Outros']

    const groupedPackages = useMemo(() => {
        const groups: Record<string, any[]> = {}
        for (const pkg of availablePackages) {
            const cat = getPackageCategory(pkg)
            if (!groups[cat]) groups[cat] = []
            groups[cat].push(pkg)
        }
        return groups
    }, [availablePackages, getPackageCategory])

    const sortedPackageCategories = useMemo(() => {
        return Object.keys(groupedPackages).sort((a, b) => {
            const idxA = packageCategoryOrder.indexOf(a)
            const idxB = packageCategoryOrder.indexOf(b)
            if (idxA !== -1 && idxB !== -1) return idxA - idxB
            if (idxA !== -1) return -1
            if (idxB !== -1) return 1
            return a.localeCompare(b)
        })
    }, [groupedPackages])
    
    // Pagination
    const [displayLimit, setDisplayLimit] = useState(50)
    const [hasMore, setHasMore] = useState(false)

    // Vaccine State
    const [vaccines, setVaccines] = useState<any[]>([])
    const [isVaccineLoading, setIsVaccineLoading] = useState(false)

    // Assessment State
    const [petAssessment, setPetAssessment] = useState<any>(null)
    const [isViewingAssessment, setIsViewingAssessment] = useState(false)
    const [isEditingAssessment, setIsEditingAssessment] = useState(false)

    // Booking Modal States
    const [showBookingModal, setShowBookingModal] = useState(false)
    const [bookingCategory, setBookingCategory] = useState<string | undefined>(undefined)
    const [allServices, setAllServices] = useState<any[]>([])
    const [scheduleBlocks, setScheduleBlocks] = useState<any[]>([])

    // Server Action State
    const [createState, createAction, isCreatePending] = useActionState(createPet, initialState)
    const [updateState, updateAction, isUpdatePending] = useActionState(updatePet, initialState)
    const [responsible2Phone, setResponsible2Phone] = useState('')
    const [selectedCustomerId, setSelectedCustomerId] = useState('')
    const [expandedVaccineCard, setExpandedVaccineCard] = useState<string | null>(null)
    
    // Update Vaccine Modal States
    const [updateVaccineModalOpen, setUpdateVaccineModalOpen] = useState(false)
    const [selectedUpdateVaccine, setSelectedUpdateVaccine] = useState<any>(null)
    const [vacNewAppDate, setVacNewAppDate] = useState('')
    const [vacNewExpDate, setVacNewExpDate] = useState('')
    const [vacNewBatch, setVacNewBatch] = useState('')
    const [isSavingVacUpdate, setIsSavingVacUpdate] = useState(false)

    const handleOpenVacUpdateModal = (vac: any) => {
        setSelectedUpdateVaccine(vac)
        setVacNewAppDate(new Date().toISOString().split('T')[0])
        setVacNewExpDate('')
        setVacNewBatch('')
        setUpdateVaccineModalOpen(true)
    }

    const handleSaveVacUpdate = async () => {
        if (!selectedUpdateVaccine || !vacNewAppDate || !vacNewExpDate) {
            alert('Preencha as datas de aplicação e vencimento.')
            return
        }
        setIsSavingVacUpdate(true)
        const { data: { user } } = await supabase.auth.getUser()
        const { data: profile } = await supabase.from('profiles').select('org_id').eq('id', user?.id).single()

        if (!profile) {
            setIsSavingVacUpdate(false)
            return
        }

        const { error } = await supabase.from('pet_vaccines').insert({
            pet_id: selectedPet?.id,
            name: selectedUpdateVaccine.name,
            batch_number: vacNewBatch || null,
            application_date: vacNewAppDate,
            expiry_date: vacNewExpDate
        })

        setIsSavingVacUpdate(false)
        if (error) {
            console.error('Erro ao atualizar vacina', error)
            alert('Erro ao atualizar a vacina.')
        } else {
            alert('Vacina atualizada com sucesso! O histórico foi mantido.')
            setUpdateVaccineModalOpen(false)
            if (selectedPet) {
                getPetVaccines(selectedPet.id).then(setVaccines)
            }
        }
    }

    // Service Report Modal States (Banho e Tosa, Creche, Hospedagem)
    const [serviceReportModalOpen, setServiceReportModalOpen] = useState(false)
    const [serviceReportCategory, setServiceReportCategory] = useState<'Banho e Tosa' | 'Creche' | 'Hospedagem'>('Banho e Tosa')
    const [serviceReportStartDate, setServiceReportStartDate] = useState(() => {
        const now = new Date()
        return new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split('T')[0]
    })
    const [serviceReportEndDate, setServiceReportEndDate] = useState(() => {
        return new Date().toISOString().split('T')[0]
    })
    const [isGeneratingServiceReport, setIsGeneratingServiceReport] = useState(false)

    const handleOpenServiceReportModal = (category: 'Banho e Tosa' | 'Creche' | 'Hospedagem') => {
        setServiceReportCategory(category)
        const now = new Date()
        const firstDay = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split('T')[0]
        const today = now.toISOString().split('T')[0]
        setServiceReportStartDate(firstDay)
        setServiceReportEndDate(today)
        setServiceReportModalOpen(true)
    }

    const handleQuickDateRange = (range: 'current_month' | 'last_month' | 'last_30_days' | 'current_year' | 'all') => {
        const now = new Date()
        if (range === 'current_month') {
            const firstDay = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split('T')[0]
            const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().split('T')[0]
            setServiceReportStartDate(firstDay)
            setServiceReportEndDate(lastDay)
        } else if (range === 'last_month') {
            const firstDay = new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString().split('T')[0]
            const lastDay = new Date(now.getFullYear(), now.getMonth(), 0).toISOString().split('T')[0]
            setServiceReportStartDate(firstDay)
            setServiceReportEndDate(lastDay)
        } else if (range === 'last_30_days') {
            const past30 = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
            const today = now.toISOString().split('T')[0]
            setServiceReportStartDate(past30)
            setServiceReportEndDate(today)
        } else if (range === 'current_year') {
            const firstDay = `${now.getFullYear()}-01-01`
            const today = now.toISOString().split('T')[0]
            setServiceReportStartDate(firstDay)
            setServiceReportEndDate(today)
        } else if (range === 'all') {
            setServiceReportStartDate('2020-01-01')
            const today = now.toISOString().split('T')[0]
            setServiceReportEndDate(today)
        }
    }

    const handleGenerateServiceReport = async () => {
        if (!selectedPet) return
        if (!serviceReportStartDate || !serviceReportEndDate) {
            alert('Por favor, informe a data inicial e a data final.')
            return
        }
        if (serviceReportStartDate > serviceReportEndDate) {
            alert('A data inicial não pode ser posterior à data final.')
            return
        }

        setIsGeneratingServiceReport(true)
        try {
            const { data: { user } } = await supabase.auth.getUser()
            const { data: profile } = await supabase.from('profiles').select('org_id').eq('id', user?.id).single()

            if (!profile?.org_id) {
                alert('Não foi possível identificar a organização.')
                setIsGeneratingServiceReport(false)
                return
            }

            // Buscar agendamentos do pet no período (usando campos nativos da tabela appointments)
            const { data: appts, error } = await supabase
                .from('appointments')
                .select(`
                    id, scheduled_at, status, notes,
                    has_taxi, taxi_fee, has_extras, extras_fee, extras,
                    check_in_date, check_out_date,
                    package_credit_id, package_usage_index,
                    services (
                        id, name, base_price, category,
                        service_categories ( id, name )
                    )
                `)
                .eq('pet_id', selectedPet.id)
                .eq('org_id', profile.org_id)
                .gte('scheduled_at', `${serviceReportStartDate}T00:00:00`)
                .lte('scheduled_at', `${serviceReportEndDate}T23:59:59`)
                .order('scheduled_at', { ascending: false })

            if (error) {
                console.error('Erro ao buscar atendimentos para relatório:', error)
                alert(`Erro ao buscar dados dos atendimentos: ${error.message || 'Verifique sua conexão.'}`)
                setIsGeneratingServiceReport(false)
                return
            }

            // Filtrar no JS pela categoria de forma inteligente e tolerante a variações
            const categoryNorm = serviceReportCategory.toLowerCase()
            const filteredAppts = (appts || []).filter((a: any) => {
                const serv = Array.isArray(a.services) ? a.services[0] : a.services
                const cat = Array.isArray(serv?.service_categories) ? serv?.service_categories[0] : serv?.service_categories
                const catName = (cat?.name || serv?.category || serv?.name || '').toLowerCase()

                if (serviceReportCategory === 'Banho e Tosa') {
                    return catName.includes('banho') || catName.includes('tosa')
                }
                if (serviceReportCategory === 'Creche') {
                    return catName.includes('creche')
                }
                if (serviceReportCategory === 'Hospedagem') {
                    return catName.includes('hospedagem') || catName.includes('hotel')
                }
                return catName.includes(categoryNorm)
            })

            if (!filteredAppts || filteredAppts.length === 0) {
                const sFormatted = new Date(serviceReportStartDate + 'T00:00:00').toLocaleDateString('pt-BR')
                const eFormatted = new Date(serviceReportEndDate + 'T00:00:00').toLocaleDateString('pt-BR')
                alert(`Nenhum atendimento de "${serviceReportCategory}" encontrado no período de ${sFormatted} a ${eFormatted}.`)
                setIsGeneratingServiceReport(false)
                return
            }

            const { exportServiceReportPDF } = await import('@/utils/serviceReportPdf')
            exportServiceReportPDF({
                pet: {
                    name: selectedPet.name,
                    breed: selectedPet.breed,
                    species: selectedPet.species,
                    customers: selectedPet.customers
                },
                category: serviceReportCategory,
                startDate: serviceReportStartDate,
                endDate: serviceReportEndDate,
                appointments: filteredAppts as any
            })

            setServiceReportModalOpen(false)
        } catch (err: any) {
            console.error('Erro ao gerar relatório:', err)
            alert(`Ocorreu um erro ao gerar o relatório em PDF: ${err?.message || 'Erro desconhecido.'}`)
        } finally {
            setIsGeneratingServiceReport(false)
        }
    }

    const handleGenerateGeneralStatement = async () => {
        if (!selectedPet) return
        if (!statementStartDate || !statementEndDate) {
            alert('Por favor, selecione a data inicial e final do período.')
            return
        }

        const anyModuleSelected = Object.values(statementModules).some(Boolean)
        if (!anyModuleSelected) {
            alert('Por favor, selecione pelo menos um módulo para incluir no extrato.')
            return
        }

        const sanitizeDateInput = (d: string) => {
            if (!d) return ''
            const parts = d.split('-')
            if (parts.length === 3) {
                const year = parseInt(parts[0], 10)
                const month = parseInt(parts[1], 10)
                let day = parseInt(parts[2], 10)
                if (!isNaN(year) && !isNaN(month) && !isNaN(day)) {
                    const lastDay = new Date(year, month, 0).getDate()
                    if (day > lastDay) day = lastDay
                    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
                }
            }
            return d
        }

        const cleanStartDate = sanitizeDateInput(statementStartDate)
        const cleanEndDate = sanitizeDateInput(statementEndDate)

        setIsGeneratingGeneralStatement(true)
        try {
            const { data: { user } } = await supabase.auth.getUser()
            const { data: profile } = await supabase.from('profiles').select('org_id').eq('id', user?.id).single()

            if (!profile?.org_id) {
                alert('Não foi possível identificar a organização.')
                setIsGeneratingGeneralStatement(false)
                return
            }

            const includedNames: string[] = []

            // 1. Atendimentos no período
            const needsAppointments = statementModules.banho || statementModules.creche || statementModules.hotel || statementModules.packages
            let appts: any[] = []
            if (needsAppointments) {
                const { data: apptsData, error: apptError } = await supabase
                    .from('appointments')
                    .select(`
                        id, scheduled_at, status, notes,
                        has_taxi, taxi_fee, has_extras, extras_fee, extras,
                        final_price, calculated_price, payment_status,
                        package_credit_id, package_slot_id, package_usage_index,
                        check_in_date, check_out_date,
                        services (
                            id, name, base_price, category,
                            service_categories ( id, name )
                        )
                    `)
                    .eq('pet_id', selectedPet.id)
                    .eq('org_id', profile.org_id)
                    .gte('scheduled_at', `${cleanStartDate}T00:00:00`)
                    .lte('scheduled_at', `${cleanEndDate}T23:59:59`)
                    .order('scheduled_at', { ascending: false })

                if (apptError) {
                    console.error('Erro ao buscar atendimentos para extrato:', apptError)
                } else if (apptsData) {
                    appts = apptsData
                }
            }

            // 2. Pacotes de Serviços
            let packagesList: any[] = []
            const hasServiceCategorySelected = statementModules.banho || statementModules.creche || statementModules.hotel
            const shouldFetchPackages = statementModules.packages || hasServiceCategorySelected

            const includedPkgIds = new Set<string>()
            const includedCreditIds = new Set<string>()
            const includedSlotIds = new Set<string>()
            const includedPkgApptIds = new Set<string>()

            if (statementModules.packages) includedNames.push('Pacotes')

            if (shouldFetchPackages) {
                const { data: pkgsData, error: pkgError } = await supabase
                    .from('customer_packages')
                    .select(`
                        id, total_paid, calculated_price, payment_status, discount_percent, purchased_at, payment_due_date, period_label,
                        service_packages ( id, name, total_price ),
                        package_credits ( id, total_quantity, used_quantity, remaining_quantity, services ( id, name, service_categories ( id, name ) ) ),
                        package_schedule_slots (
                            id, slot_date, slot_time, status, period_label, appointment_id,
                            services ( id, name, service_categories ( id, name ) )
                        )
                    `)
                    .eq('pet_id', selectedPet.id)
                    .eq('org_id', profile.org_id)
                    .order('purchased_at', { ascending: false })

                if (pkgError) {
                    console.error('Erro ao buscar pacotes do pet:', pkgError)
                } else if (pkgsData) {
                    const classifyServiceCategory = (nameOrCat: string): 'banho' | 'creche' | 'hotel' | 'other' => {
                        const lower = (nameOrCat || '').toLowerCase()
                        if (lower.includes('creche') || lower.includes('aula') || lower.includes('day use')) return 'creche'
                        if (lower.includes('hospedagem') || lower.includes('hotel') || lower.includes('diária') || lower.includes('diaria')) return 'hotel'
                        if (lower.includes('banho') || lower.includes('tosa') || lower.includes('higiênica') || lower.includes('higienica') || lower.includes('hidrata')) return 'banho'
                        return 'other'
                    }

                    const getPackageCategories = (p: any): Set<'banho' | 'creche' | 'hotel' | 'other'> => {
                        const cats = new Set<'banho' | 'creche' | 'hotel' | 'other'>()
                        ;(p.package_credits || []).forEach((c: any) => {
                            const s = Array.isArray(c.services) ? c.services[0] : c.services
                            const sc = Array.isArray(s?.service_categories) ? s.service_categories[0] : s?.service_categories
                            const cat = classifyServiceCategory(sc?.name || s?.name || '')
                            if (cat !== 'other') cats.add(cat)
                        })
                        ;(p.package_schedule_slots || []).forEach((sl: any) => {
                            const s = Array.isArray(sl.services) ? sl.services[0] : sl.services
                            const sc = Array.isArray(s?.service_categories) ? s.service_categories[0] : s?.service_categories
                            const cat = classifyServiceCategory(sc?.name || s?.name || '')
                            if (cat !== 'other') cats.add(cat)
                        })
                        if (cats.size === 0) {
                            const pkgName = (p.service_packages as any)?.name || ''
                            cats.add(classifyServiceCategory(pkgName))
                        }
                        return cats
                    }

                    // Filtrar pacotes relevantes para o extrato (período + categoria selecionada)
                    const relevantPkgs = pkgsData.filter((p: any) => {
                        const pkgDate = p.payment_due_date || p.purchased_at
                        const dStr = pkgDate ? pkgDate.split('T')[0] : ''
                        const isInPeriod = dStr >= cleanStartDate && dStr <= cleanEndDate

                        const hasSlotInPeriod = (p.package_schedule_slots || []).some((s: any) => {
                            const sDate = s.slot_date ? s.slot_date.split('T')[0] : ''
                            return sDate >= cleanStartDate && sDate <= cleanEndDate
                        })

                        const pkgCreditIds = (p.package_credits || []).map((c: any) => c.id)
                        const pkgSlotIds = (p.package_schedule_slots || []).map((s: any) => s.id)
                        const hasApptInPeriod = appts.some(a => {
                            const aDate = a.scheduled_at ? a.scheduled_at.split('T')[0] : ''
                            const inDate = aDate >= cleanStartDate && aDate <= cleanEndDate
                            return inDate && (
                                pkgCreditIds.includes(a.package_credit_id) ||
                                a.package_credit_id === p.id ||
                                pkgSlotIds.includes(a.package_slot_id)
                            )
                        })

                        if (!isInPeriod && !hasSlotInPeriod && !hasApptInPeriod) return false

                        const pkgCats = getPackageCategories(p)
                        const matchesCategory = !hasServiceCategorySelected
                            ? statementModules.packages
                            : (
                                (statementModules.banho && pkgCats.has('banho')) ||
                                (statementModules.creche && pkgCats.has('creche')) ||
                                (statementModules.hotel && pkgCats.has('hotel')) ||
                                (statementModules.packages && pkgCats.has('other'))
                            )

                        return matchesCategory
                    })

                    relevantPkgs.forEach((p: any) => {
                        includedPkgIds.add(p.id)
                        ;(p.package_credits || []).forEach((c: any) => {
                            if (c.id) includedCreditIds.add(c.id)
                        })
                        ;(p.package_schedule_slots || []).forEach((s: any) => {
                            if (s.id) includedSlotIds.add(s.id)
                            if (s.appointment_id) includedPkgApptIds.add(s.appointment_id)
                        })
                    })

                    // Buscar agendamentos vinculados a slots apenas dos pacotes relevantes (mantendo appts restrito ao período)
                    const relevantSlotApptIds = relevantPkgs.flatMap((p: any) => (p.package_schedule_slots || []).map((s: any) => s.appointment_id)).filter(Boolean)
                    const missingApptIds = relevantSlotApptIds.filter((id: string) => !appts.some(a => a.id === id))
                    let packageAppts = appts

                    if (missingApptIds.length > 0) {
                        const { data: missingAppts } = await supabase
                            .from('appointments')
                            .select(`
                                id, scheduled_at, status, notes,
                                has_taxi, taxi_fee, has_extras, extras_fee, extras,
                                final_price, calculated_price, payment_status,
                                package_credit_id, package_slot_id, package_usage_index,
                                check_in_date, check_out_date,
                                services (
                                    id, name, base_price, category,
                                    service_categories ( id, name )
                                )
                            `)
                            .in('id', missingApptIds)

                        if (missingAppts && missingAppts.length > 0) {
                            packageAppts = [...appts, ...missingAppts]
                        }
                    }

                    packagesList = relevantPkgs.map((p: any) => {
                        const pkgDate = p.payment_due_date || p.purchased_at
                        const pkgName = (p.service_packages as any)?.name || 'Pacote de Serviços'

                        // 1. Valor contratado com desconto já deduzido
                        const pkgDiscount = Number(p.discount_percent || 0)
                        const pkgAmount = pkgDiscount >= 100
                            ? 0
                            : (p.total_paid != null && (p.total_paid as any) !== '' && Number(p.total_paid) > 0
                                ? Number(p.total_paid)
                                : (pkgDiscount > 0 && Number(p.calculated_price || 0) > 0
                                    ? parseFloat((Number(p.calculated_price) * (1 - pkgDiscount / 100)).toFixed(2))
                                    : Number(p.calculated_price || 0)))

                        // 2. Total de sessões contratadas
                        const totalCreditsQty = (p.package_credits || []).reduce((sum: number, c: any) => sum + (Number(c.total_quantity) || 0), 0)
                        const slotsCount = (p.package_schedule_slots || []).length
                        const totalSessions = totalCreditsQty > 0 ? totalCreditsQty : (slotsCount > 0 ? slotsCount : 1)

                        // 3. Valor unitário de cada sessão
                        const unitPrice = totalSessions > 0 ? parseFloat((pkgAmount / totalSessions).toFixed(2)) : 0

                        // 4. Mapear sessões
                        const sortedSlots = [...(p.package_schedule_slots || [])].sort((a: any, b: any) => {
                            return (a.slot_date || '').localeCompare(b.slot_date || '')
                        })

                        const pkgCreditIds = (p.package_credits || []).map((c: any) => c.id)
                        const slotApptIds = sortedSlots.map((s: any) => s.appointment_id).filter(Boolean)
                        const slotIds = sortedSlots.map((s: any) => s.id)

                        const sessions: any[] = []

                        if (sortedSlots.length > 0) {
                            sortedSlots.forEach((slot: any, idx: number) => {
                                const linkedAppt = packageAppts.find(a => a.id === slot.appointment_id || a.package_slot_id === slot.id)

                                const rawServiceName = slot.services?.name || linkedAppt?.services?.name || pkgName || 'Sessão'

                                let serviceDisplayName = rawServiceName
                                const lowerName = rawServiceName.toLowerCase()
                                if (lowerName.includes('creche') || lowerName.includes('aula')) {
                                    serviceDisplayName = 'AULA'
                                } else if (lowerName.includes('banho')) {
                                    serviceDisplayName = 'Banho'
                                } else if (lowerName.includes('tosa')) {
                                    serviceDisplayName = 'Tosa'
                                } else if (lowerName.includes('hotel') || lowerName.includes('hospedagem')) {
                                    serviceDisplayName = 'Diária'
                                }

                                const sessionIndex = idx + 1
                                const formattedService = `${serviceDisplayName} ${sessionIndex}/${totalSessions}`

                                const extraNames: string[] = []
                                let extraTotalFee = 0

                                if (linkedAppt?.has_extras && linkedAppt?.extras_fee) {
                                    extraTotalFee += Number(linkedAppt.extras_fee)
                                    if (Array.isArray(linkedAppt.extras) && linkedAppt.extras.length > 0) {
                                        linkedAppt.extras.forEach((ext: any) => {
                                            const extName = typeof ext === 'string' ? ext : ext.name || 'Extra'
                                            extraNames.push(extName.toUpperCase())
                                        })
                                    } else {
                                        extraNames.push('EXTRA')
                                    }
                                }

                                if (linkedAppt?.has_taxi && linkedAppt?.taxi_fee) {
                                    extraTotalFee += Number(linkedAppt.taxi_fee)
                                    extraNames.push('TÁXI DOG')
                                }

                                const sessStatus = linkedAppt?.status || slot.status || 'scheduled'

                                sessions.push({
                                    id: slot.id,
                                    date: slot.slot_date || linkedAppt?.scheduled_at || p.purchased_at,
                                    serviceName: formattedService,
                                    sessionIndex,
                                    totalSessions,
                                    servicePrice: unitPrice,
                                    status: sessStatus,
                                    hasExtras: extraNames.length > 0,
                                    extrasDescription: extraNames.join(' + '),
                                    extrasAmount: extraTotalFee,
                                    extrasPaymentStatus: linkedAppt?.payment_status || 'pending',
                                    notes: linkedAppt?.notes
                                })
                            })

                            // Adicionar atendimentos do pacote que consumiram créditos mas não tinham slot registrado
                            const unslottedAppts = packageAppts.filter(a =>
                                (pkgCreditIds.includes(a.package_credit_id) || a.package_credit_id === p.id) &&
                                !slotApptIds.includes(a.id) &&
                                !slotIds.includes(a.package_slot_id)
                            )

                            unslottedAppts.forEach((a: any, uIdx: number) => {
                                const serv = Array.isArray(a.services) ? a.services[0] : a.services
                                const rawServiceName = serv?.name || pkgName || 'Sessão'
                                let serviceDisplayName = rawServiceName
                                const lowerName = rawServiceName.toLowerCase()
                                if (lowerName.includes('creche') || lowerName.includes('aula')) serviceDisplayName = 'AULA'
                                else if (lowerName.includes('banho')) serviceDisplayName = 'Banho'
                                else if (lowerName.includes('tosa')) serviceDisplayName = 'Tosa'

                                const sessionIndex = sortedSlots.length + uIdx + 1
                                const formattedService = `${serviceDisplayName} ${sessionIndex}/${totalSessions}`

                                const extraNames: string[] = []
                                let extraTotalFee = 0

                                if (a.has_extras && a.extras_fee) {
                                    extraTotalFee += Number(a.extras_fee)
                                    if (Array.isArray(a.extras) && a.extras.length > 0) {
                                        a.extras.forEach((ext: any) => {
                                            const extName = typeof ext === 'string' ? ext : ext.name || 'Extra'
                                            extraNames.push(extName.toUpperCase())
                                        })
                                    } else {
                                        extraNames.push('EXTRA')
                                    }
                                }

                                if (a.has_taxi && a.taxi_fee) {
                                    extraTotalFee += Number(a.taxi_fee)
                                    extraNames.push('TÁXI DOG')
                                }

                                sessions.push({
                                    id: a.id,
                                    date: a.scheduled_at,
                                    serviceName: formattedService,
                                    sessionIndex,
                                    totalSessions,
                                    servicePrice: unitPrice,
                                    status: a.status,
                                    hasExtras: extraNames.length > 0,
                                    extrasDescription: extraNames.join(' + '),
                                    extrasAmount: extraTotalFee,
                                    extrasPaymentStatus: a.payment_status || 'pending',
                                    notes: a.notes
                                })
                            })
                        } else {
                            // Fallback se não tiver slots gerados
                            const pkgAppts = packageAppts.filter(a => pkgCreditIds.includes(a.package_credit_id) || a.package_credit_id === p.id)
                            pkgAppts.forEach((a: any, idx: number) => {
                                const serv = Array.isArray(a.services) ? a.services[0] : a.services
                                const rawServiceName = serv?.name || pkgName || 'Sessão'
                                let serviceDisplayName = rawServiceName
                                const lowerName = rawServiceName.toLowerCase()
                                if (lowerName.includes('creche') || lowerName.includes('aula')) serviceDisplayName = 'AULA'
                                else if (lowerName.includes('banho')) serviceDisplayName = 'Banho'
                                else if (lowerName.includes('tosa')) serviceDisplayName = 'Tosa'

                                const sessionIndex = a.package_usage_index || idx + 1
                                const formattedService = `${serviceDisplayName} ${sessionIndex}/${totalSessions}`

                                const extraNames: string[] = []
                                let extraTotalFee = 0

                                if (a.has_extras && a.extras_fee) {
                                    extraTotalFee += Number(a.extras_fee)
                                    if (Array.isArray(a.extras) && a.extras.length > 0) {
                                        a.extras.forEach((ext: any) => {
                                            const extName = typeof ext === 'string' ? ext : ext.name || 'Extra'
                                            extraNames.push(extName.toUpperCase())
                                        })
                                    } else {
                                        extraNames.push('EXTRA')
                                    }
                                }

                                if (a.has_taxi && a.taxi_fee) {
                                    extraTotalFee += Number(a.taxi_fee)
                                    extraNames.push('TÁXI DOG')
                                }

                                sessions.push({
                                    id: a.id,
                                    date: a.scheduled_at,
                                    serviceName: formattedService,
                                    sessionIndex,
                                    totalSessions,
                                    servicePrice: unitPrice,
                                    status: a.status,
                                    hasExtras: extraNames.length > 0,
                                    extrasDescription: extraNames.join(' + '),
                                    extrasAmount: extraTotalFee,
                                    extrasPaymentStatus: a.payment_status || 'pending',
                                    notes: a.notes
                                })
                            })
                        }

                        // Ordenar sessões cronologicamente
                        sessions.sort((s1, s2) => new Date(s1.date).getTime() - new Date(s2.date).getTime())

                        const isRealizedStatus = (st: string) => ['done', 'concluido', 'concluído', 'realizado', 'realizada'].includes((st || '').toLowerCase().trim())
                        const realizedCount = sessions.filter(s => isRealizedStatus(s.status)).length
                        const realizedAmount = parseFloat((realizedCount * unitPrice).toFixed(2))

                        return {
                            id: p.id,
                            name: pkgName,
                            date: pkgDate,
                            amount: pkgAmount,
                            unitPrice,
                            totalSessions,
                            realizedAmount,
                            paymentStatus: p.payment_status || 'pending',
                            periodLabel: p.period_label,
                            discountPercent: p.discount_percent,
                            sessions
                        }
                    })
                }
            }

            // 3. Atendimentos Avulsos (Banho, Creche, Hotel sem pacote)
            const standaloneItems: any[] = []

            if (statementModules.banho) includedNames.push('Banho e Tosa')
            if (statementModules.creche) includedNames.push('Creche')
            if (statementModules.hotel) includedNames.push('Hospedagem')

            appts.forEach((a: any) => {
                // Garantir que apenas atendimentos dentro do período selecionado entrem nos avulsos
                const apptDateStr = a.scheduled_at ? a.scheduled_at.split('T')[0] : ''
                if (apptDateStr && (apptDateStr < cleanStartDate || apptDateStr > cleanEndDate)) return

                // Se já foi contemplado na seção de pacotes deste extrato, não duplicar em avulsos
                const isCoveredByIncludedPackage =
                    includedPkgApptIds.has(a.id) ||
                    (a.package_credit_id && (includedCreditIds.has(a.package_credit_id) || includedPkgIds.has(a.package_credit_id))) ||
                    (a.package_slot_id && includedSlotIds.has(a.package_slot_id))
                if (isCoveredByIncludedPackage) return

                const serv = Array.isArray(a.services) ? a.services[0] : a.services
                const cat = Array.isArray(serv?.service_categories) ? serv?.service_categories[0] : serv?.service_categories
                const catName = (cat?.name || serv?.category || serv?.name || '').toLowerCase()

                let itemType: 'Banho e Tosa' | 'Creche' | 'Hospedagem' = 'Banho e Tosa'
                if (catName.includes('banho') || catName.includes('tosa')) itemType = 'Banho e Tosa'
                else if (catName.includes('creche')) itemType = 'Creche'
                else if (catName.includes('hospedagem') || catName.includes('hotel')) itemType = 'Hospedagem'

                const isBanhoSelected = itemType === 'Banho e Tosa' && statementModules.banho
                const isCrecheSelected = itemType === 'Creche' && statementModules.creche
                const isHotelSelected = itemType === 'Hospedagem' && statementModules.hotel

                if (isBanhoSelected || isCrecheSelected || isHotelSelected) {
                    const details: string[] = []
                    if (a.has_taxi && a.taxi_fee) details.push(`+ Táxi Dog (R$ ${Number(a.taxi_fee).toFixed(2).replace('.', ',')})`)
                    if (a.has_extras && a.extras_fee) details.push(`+ Extra (R$ ${Number(a.extras_fee).toFixed(2).replace('.', ',')})`)
                    if (a.notes && a.notes.trim()) details.push(`Obs: ${a.notes.trim()}`)

                    const hasPkgLink = !!(a.package_credit_id || a.package_slot_id)
                    const fallbackAddons = (a.has_extras ? Number(a.extras_fee || 0) : 0) + (a.has_taxi ? Number(a.taxi_fee || 0) : 0)
                    const rawPrice = hasPkgLink
                        ? (Number(a.final_price || 0) > 0 ? Number(a.final_price) : fallbackAddons)
                        : (a.final_price ?? a.calculated_price ?? serv?.base_price ?? 0)

                    standaloneItems.push({
                        id: a.id,
                        date: a.scheduled_at,
                        type: itemType,
                        description: serv?.name || itemType,
                        status: a.status,
                        amount: Number(rawPrice) || 0,
                        paymentStatus: a.payment_status || 'pending',
                        details
                    })
                }
            })

            // 4. Pedidos Avulsos / Pet Shop
            if (statementModules.petshop) {
                includedNames.push('Pet Shop')
                const { data: sales, error: salesError } = await supabase
                    .from('petshop_sales')
                    .select('id, product_name, quantity, unit_price, total_price, payment_status, payment_method, created_at, updated_at, financial_transactions(id, date, payment_method)')
                    .eq('pet_id', selectedPet.id)
                    .eq('org_id', profile.org_id)
                    .order('created_at', { ascending: false })

                if (salesError) {
                    console.error('Erro ao buscar compras de petshop:', salesError)
                } else if (sales) {
                    const relevantSales = sales.filter((s: any) => {
                        const purchaseDate = s.created_at ? s.created_at.split('T')[0] : ''
                        const paidDate = s.financial_transactions?.date
                            ? s.financial_transactions.date.split('T')[0]
                            : (s.payment_status === 'paid' && s.updated_at ? s.updated_at.split('T')[0] : '')

                        const purchaseInPeriod = purchaseDate >= cleanStartDate && purchaseDate <= cleanEndDate
                        const paymentInPeriod = paidDate ? (paidDate >= cleanStartDate && paidDate <= cleanEndDate) : false

                        return purchaseInPeriod || paymentInPeriod
                    })

                    relevantSales.forEach((s: any) => {
                        const details: string[] = []
                        const paidDateRaw = s.financial_transactions?.date || (s.payment_status === 'paid' ? s.updated_at : null)
                        const payMethod = (s.payment_method || s.financial_transactions?.payment_method || '').toUpperCase()

                        if (s.quantity && s.quantity > 1) {
                            details.push(`Qtd: ${s.quantity}x (Unitário: R$ ${Number(s.unit_price || 0).toFixed(2).replace('.', ',')})`)
                        }
                        if (s.payment_status === 'paid' && paidDateRaw) {
                            const paidDateFormatted = new Date(paidDateRaw.includes('T') ? paidDateRaw : paidDateRaw + 'T12:00:00').toLocaleDateString('pt-BR')
                            details.push(`Pago em: ${paidDateFormatted}${payMethod ? ` (${payMethod})` : ''}`)
                        } else if (s.payment_status !== 'paid') {
                            details.push('Pagamento: Pendente')
                        }

                        standaloneItems.push({
                            id: s.id,
                            date: s.created_at,
                            paidAt: paidDateRaw,
                            type: 'Pet Shop' as const,
                            description: s.product_name,
                            status: s.payment_status === 'paid' ? 'Pago' : 'Pendente',
                            amount: Number(s.total_price) || 0,
                            paymentStatus: s.payment_status || 'pending',
                            details
                        })
                    })
                }
            }

            if (packagesList.length === 0 && standaloneItems.length === 0) {
                const sFormatted = new Date(cleanStartDate + 'T00:00:00').toLocaleDateString('pt-BR')
                const eFormatted = new Date(cleanEndDate + 'T00:00:00').toLocaleDateString('pt-BR')
                alert(`Nenhum lançamento encontrado para os filtros selecionados no período de ${sFormatted} a ${eFormatted}.`)
                setIsGeneratingGeneralStatement(false)
                return
            }

            const { exportGeneralStatementPDF } = await import('@/utils/petGeneralStatementPdf')
            exportGeneralStatementPDF({
                pet: {
                    name: selectedPet.name,
                    breed: selectedPet.breed,
                    species: selectedPet.species,
                    customers: selectedPet.customers
                },
                startDate: cleanStartDate,
                endDate: cleanEndDate,
                includedCategories: includedNames,
                packages: packagesList,
                standaloneItems
            })
        } catch (err: any) {
            console.error('Erro ao emitir extrato geral:', err)
            alert(`Erro ao gerar o extrato em PDF: ${err?.message || 'Erro desconhecido.'}`)
        } finally {
            setIsGeneratingGeneralStatement(false)
        }
    }

    const isPending = isCreatePending || isUpdatePending

    const calculateAge = (birthDate: string | null) => {
        if (!birthDate) return '-'
        const today = new Date()
        const birth = new Date(birthDate)
        let years = today.getFullYear() - birth.getFullYear()
        let months = today.getMonth() - birth.getMonth()
        if (months < 0 || (months === 0 && today.getDate() < birth.getDate())) {
            years--
            months += 12
        }
        if (years === 0) return `${months} meses`
        if (years === 1) return months > 0 ? `1 ano e ${months} m` : `1 ano`
        return `${years} anos`
    }

    // Accordion State
    const [accordions, setAccordions] = useState({ details: false, bathGrooming: false, packages: false, creche: false, hotel: false, assessment: false, vaccines: false, petshop: false, generalStatement: false })

    // General Statement (Extrato Geral) States
    const [statementStartDate, setStatementStartDate] = useState(() => {
        const d = new Date()
        return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().split('T')[0]
    })
    const [statementEndDate, setStatementEndDate] = useState(() => {
        return new Date().toISOString().split('T')[0]
    })
    const [statementModules, setStatementModules] = useState({
        banho: true,
        creche: true,
        hotel: true,
        petshop: true,
        packages: true
    })
    const [isGeneratingGeneralStatement, setIsGeneratingGeneralStatement] = useState(false)

    const toggleAccordion = async (key: keyof typeof accordions) => {
        setAccordions(prev => {
            const newState = { ...prev, [key]: !prev[key] }

            // Fetch Assessment manually if opening relevant sections
            // We use setTimeout to allow state update or just call async here referencing !prev[key]
            return newState
        })

        const isOpen = !accordions[key]

        if (isOpen && (key === 'assessment' || key === 'creche' || key === 'hotel')) {
            // Only fetch if we have a pet and no assessment yet
            // Wait, selectedPet might be changing? No, accordion toggling happens when pet is selected.
            if (selectedPet && !petAssessment) {
                try {
                    console.log('[DEBUG] Fetching assessment for accordion:', key)
                    const data = await getPetAssessment(selectedPet.id)
                    setPetAssessment(data)
                } catch (error) {
                    console.error('Error fetching assessment:', error)
                }
            }
        }
    }

    const manualCheckAssessment = async () => {
        if (!selectedPet) return
        try {
            const data = await getPetAssessment(selectedPet.id)
            if (data) {
                setPetAssessment(data)
                // Force open sections if needed or just notify
                alert('Avaliação encontrada e carregada!')
            } else {
                alert('Nenhuma avaliação encontrada para este pet.')
            }
        } catch (error) {
            console.error(error)
            alert('Erro ao verificar avaliação.')
        }
    }

    // History State
    const [crecheHistory, setCrecheHistory] = useState<any[]>([])
    const [hotelHistory, setHotelHistory] = useState<any[]>([])
    const [bathHistory, setBathHistory] = useState<any[]>([])
    const [editingHistoryAppointment, setEditingHistoryAppointment] = useState<{
        appt: any
        category: 'Banho e Tosa' | 'Creche' | 'Hospedagem'
    } | null>(null)

    const formatDateOnlyBR = (dateStr?: string | null) => {
        if (!dateStr) return '-'
        const normalized = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? `${dateStr}T12:00:00` : dateStr
        const d = new Date(normalized)
        return isNaN(d.getTime()) ? '-' : d.toLocaleDateString('pt-BR')
    }

    const formatDateTimeBR = (iso?: string | null) => {
        if (!iso) return ''
        const d = new Date(iso)
        return isNaN(d.getTime()) ? '' : d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
    }
    const [petshopHistory, setPetshopHistory] = useState<any[]>([])
    const [petshopProducts, setPetshopProducts] = useState<Array<{ id: string; name: string; category: string; price: number; stock_quantity: number }>>([])
    const [showPetshopSaleForm, setShowPetshopSaleForm] = useState(false)
    const [petshopProductSearch, setPetshopProductSearch] = useState('')
    const [petshopSaleForm, setPetshopSaleForm] = useState({
        productId: '',
        quantity: 1,
        discountType: 'percent' as 'percent' | 'fixed',
        discountValue: '0',
        paymentStatus: 'paid' as 'paid' | 'pending',
        paymentMethod: 'cash'
    })
    const [isSavingPetshopSale, setIsSavingPetshopSale] = useState(false)

    const computePetshopSalePricing = (
        unitPrice: number,
        quantity: number,
        discountType: 'percent' | 'fixed',
        rawDiscountValue: string
    ) => {
        const safeQty = Math.max(1, Math.floor(Number(quantity) || 1))
        const subtotal = Number((unitPrice * safeQty).toFixed(2))
        const parsedVal = Math.max(0, parseFloat(String(rawDiscountValue || '0').replace(',', '.')) || 0)
        let discountAmount = 0
        let effectiveDiscountPercent = 0

        if (discountType === 'percent') {
            const pct = Math.min(100, parsedVal)
            discountAmount = Number(((subtotal * pct) / 100).toFixed(2))
            effectiveDiscountPercent = Number(pct.toFixed(2))
        } else {
            discountAmount = Math.min(subtotal, Number(parsedVal.toFixed(2)))
            effectiveDiscountPercent = subtotal > 0 ? Number(((discountAmount / subtotal) * 100).toFixed(2)) : 0
        }

        const finalTotal = Math.max(0, Number((subtotal - discountAmount).toFixed(2)))
        return { safeQty, subtotal, discountAmount, effectiveDiscountPercent, finalTotal }
    }

    const handleCreatePetPetshopSale = async () => {
        if (!selectedPet || !petshopSaleForm.productId || isSavingPetshopSale) return
        const selectedProd = petshopProducts.find(p => p.id === petshopSaleForm.productId)
        if (!selectedProd) return

        setIsSavingPetshopSale(true)
        try {
            const { safeQty, effectiveDiscountPercent, finalTotal } = computePetshopSalePricing(
                selectedProd.price,
                petshopSaleForm.quantity,
                petshopSaleForm.discountType,
                petshopSaleForm.discountValue
            )

            const res = await createPetshopSale({
                pet_id: selectedPet.id,
                product_id: selectedProd.id,
                product_name: selectedProd.name,
                quantity: safeQty,
                unit_price: selectedProd.price,
                total_price: finalTotal,
                discount_percent: effectiveDiscountPercent,
                payment_status: petshopSaleForm.paymentStatus,
                payment_method: petshopSaleForm.paymentMethod || 'cash'
            })

            if (!res.success) {
                alert(res.message || 'Erro ao registrar venda.')
                return
            }

            const histRes = await getPetshopHistory(selectedPet.id)
            setPetshopHistory(histRes.data || [])
            setPetshopProducts(prev => prev.map(p => p.id === selectedProd.id ? { ...p, stock_quantity: p.stock_quantity - safeQty } : p))
            setPetshopProductSearch('')
            setPetshopSaleForm({
                productId: '',
                quantity: 1,
                discountType: 'percent',
                discountValue: '0',
                paymentStatus: 'paid',
                paymentMethod: 'cash'
            })
            setShowPetshopSaleForm(false)
            alert(
                petshopSaleForm.paymentStatus === 'paid'
                    ? `Venda lançada com sucesso!\n\nTotal: R$ ${finalTotal.toFixed(2)}\nStatus: Pago e registrado no financeiro.`
                    : `Venda lançada como PENDENTE!\n\nTotal: R$ ${finalTotal.toFixed(2)}\nStatus: Aguardando pagamento.`
            )
        } catch (err) {
            console.error('Erro ao lançar venda na ficha do pet:', err)
            alert('Erro inesperado ao registrar venda.')
        } finally {
            setIsSavingPetshopSale(false)
        }
    }
    const [searchTerm, setSearchTerm] = useState('')
    const [debouncedSearch, setDebouncedSearch] = useState('')
    const [petTab, setPetTab] = useState<'active' | 'inactive' | 'deceased'>('active')
    const [speciesFilter, setSpeciesFilter] = useState<'all' | 'dog' | 'cat'>('all')
    const [counts, setCounts] = useState({ active: 0, inactive: 0, deceased: 0 })

    const displayedPets = useMemo(() => {
        let list = pets
        if (petTab === 'deceased') {
            list = list.filter(p => !!p.is_deceased)
        } else if (petTab === 'inactive') {
            list = list.filter(p => !p.is_deceased && p.is_active === false)
        } else {
            list = list.filter(p => !p.is_deceased && p.is_active !== false)
        }
        if (speciesFilter !== 'all') {
            list = list.filter(p => p.species === speciesFilter)
        }
        return list
    }, [pets, petTab, speciesFilter])

    // Debounce search term
    useEffect(() => {
        const timer = setTimeout(() => {
            setDebouncedSearch(searchTerm)
        }, 500)
        return () => clearTimeout(timer)
    }, [searchTerm])

    const fetchData = useCallback(async (isInitial = false) => {
        try {
            if (isInitial) setLoading(true)
            const { data: { user } } = await supabase.auth.getUser()
            if (!user) return

            const { data: profile } = await supabase
                .from('profiles')
                .select('org_id')
                .eq('id', user.id)
                .single()

            if (!profile?.org_id) return

            // Fetch Services and Blocks once (cached in ref or state)
            if (allServices.length === 0) {
                const { data: s } = await supabase
                    .from('services')
                    .select('id, name, duration_minutes, base_price, category_id, target_species, scheduling_rules, service_categories (id, name, color, icon)')
                    .eq('org_id', profile.org_id)
                    .order('name')
                if (s) setAllServices(s as any)

                const { data: blks } = await supabase
                    .from('schedule_blocks')
                    .select('*')
                    .eq('org_id', profile.org_id)
                if (blks) setScheduleBlocks(blks)
            }

            // 1. Fetch Counts para as abas (mantém os números sempre 100% exatos em tempo real, inclusive durante a busca)
            try {
                let activeQ = supabase
                    .from('pets')
                    .select('id, customers!inner(org_id)', { count: 'exact', head: true })
                    .eq('customers.org_id', profile.org_id)
                    .or('is_deceased.is.null,is_deceased.eq.false')
                    .or('is_active.is.null,is_active.eq.true')

                let inactiveQ = supabase
                    .from('pets')
                    .select('id, customers!inner(org_id)', { count: 'exact', head: true })
                    .eq('customers.org_id', profile.org_id)
                    .or('is_deceased.is.null,is_deceased.eq.false')
                    .eq('is_active', false)

                let deceasedQ = supabase
                    .from('pets')
                    .select('id, customers!inner(org_id)', { count: 'exact', head: true })
                    .eq('customers.org_id', profile.org_id)
                    .eq('is_deceased', true)

                if (speciesFilter !== 'all') {
                    activeQ = activeQ.eq('species', speciesFilter)
                    inactiveQ = inactiveQ.eq('species', speciesFilter)
                    deceasedQ = deceasedQ.eq('species', speciesFilter)
                }

                if (debouncedSearch) {
                    const searchFilter = `name.ilike.%${debouncedSearch}%,breed.ilike.%${debouncedSearch}%`
                    activeQ = activeQ.or(searchFilter)
                    inactiveQ = inactiveQ.or(searchFilter)
                    deceasedQ = deceasedQ.or(searchFilter)
                }

                const [activeCountRes, inactiveCountRes, deceasedCountRes] = await Promise.all([
                    activeQ,
                    inactiveQ,
                    deceasedQ
                ])

                setCounts({
                    active: activeCountRes.count || 0,
                    inactive: inactiveCountRes.count || 0,
                    deceased: deceasedCountRes.count || 0
                })
            } catch (countErr) {
                console.error('Erro ao buscar contagens de pets:', countErr)
            }

            // 2. Fetch Pets filtrando diretamente pela aba selecionada no banco
            let query = supabase
                .from('pets')
                .select(`
                    id, name, species, breed, gender, size, weight_kg, birth_date, is_neutered,
                    existing_conditions, perfume_allowed, accessories_allowed, allergies, special_care,
                    responsible2_name, responsible2_phone, vaccination_up_to_date, customer_id, photo_url, vaccine_card_urls, is_adapted,
                    color, characteristics, is_deceased, is_active,
                    customers!inner ( id, name, phone_1, org_id )
                `)
                .eq('customers.org_id', profile.org_id)
                .order('name')

            if (petTab === 'deceased') {
                query = query.eq('is_deceased', true)
            } else if (petTab === 'inactive') {
                query = query.or('is_deceased.is.null,is_deceased.eq.false').eq('is_active', false)
            } else {
                query = query.or('is_deceased.is.null,is_deceased.eq.false').or('is_active.is.null,is_active.eq.true')
            }

            if (speciesFilter !== 'all') {
                query = query.eq('species', speciesFilter)
            }

            if (debouncedSearch) {
                query = query.or(`name.ilike.%${debouncedSearch}%,breed.ilike.%${debouncedSearch}%`)
            } else {
                query = query.limit(displayLimit + 1)
            }

            const { data: petsData, error: petsError } = await query

            if (petsError) throw petsError

            let finalPets = petsData || []
            if (!debouncedSearch && finalPets.length > displayLimit) {
                setHasMore(true)
                finalPets = finalPets.slice(0, displayLimit)
            } else {
                setHasMore(false)
            }

            if (finalPets) setPets(finalPets as unknown as Pet[])

            // Fetch Customers for select
            const { data: customersData, error: customersError } = await supabase
                .from('customers')
                .select('id, name, phone_1')
                .eq('org_id', profile.org_id)
                .order('name')

            if (customersError) throw customersError

            // Fetch Available Service Packages
            const { data: packagesData } = await supabase
                .from('service_packages')
                .select(`
                    id, 
                    name, 
                    total_price, 
                    description,
                    package_items (
                        quantity,
                        services (
                            id,
                            name,
                            category,
                            service_categories (
                                id,
                                name
                            )
                        )
                    )
                `)
                .eq('org_id', profile.org_id)
                .eq('is_active', true)
                .order('name')

            if (customersData) setCustomers(customersData)
            if (packagesData) setAvailablePackages(packagesData)

        } catch (error) {
            console.error('Erro ao buscar dados:', error)
        } finally {
            setLoading(false)
        }
    }, [supabase, debouncedSearch, displayLimit, petTab, speciesFilter])

    // Buscar pacotes do pet quando o accordion muda ou o pet é selecionado
    const fetchPetPackageSummary = useCallback(async () => {
        if (!selectedPet || !accordions.packages) return

        try {
            const data = await getPetPackagesWithUsage(selectedPet.id)
            setPetPackages(data || [])
        } catch (error) {
            console.error('Erro:', error)
        }
    }, [selectedPet, accordions.packages])

    // Buscar vacinas
    useEffect(() => {
        if (!selectedPet || !accordions.vaccines) return
        setIsVaccineLoading(true)
        getPetVaccines(selectedPet.id)
            .then(setVaccines)
            .finally(() => setIsVaccineLoading(false))
    }, [selectedPet, accordions.vaccines])

    // Buscar histórico de agendamentos
    useEffect(() => {
        if (!selectedPet) return

        if (accordions.creche) {
            getPetAppointments(selectedPet.id, 'Creche').then(setCrecheHistory)
        }
        if (accordions.hotel) {
            getPetAppointments(selectedPet.id, 'Hospedagem').then(setHotelHistory)
        }
        if (accordions.bathGrooming) {
            getPetAppointments(selectedPet.id, 'Banho e Tosa').then(setBathHistory)
        }
        if (accordions.petshop) {
            getPetshopHistory(selectedPet.id).then(res => setPetshopHistory(res.data || []))
            supabase.auth.getUser().then(async ({ data: { user } }) => {
                if (!user) return
                const { data: profile } = await supabase.from('profiles').select('org_id').eq('id', user.id).single()
                if (!profile?.org_id) return
                const { data: prods } = await supabase
                    .from('products')
                    .select('id, name, category, price, stock_quantity')
                    .eq('org_id', profile.org_id)
                    .neq('is_active', false)
                    .order('name')
                if (prods) setPetshopProducts(prods)
            })
        }
    }, [selectedPet, accordions.creche, accordions.hotel, accordions.bathGrooming, accordions.petshop, supabase])

    const isFirstRender = useRef(true)

    useEffect(() => {
        fetchData(isFirstRender.current)
        if (isFirstRender.current) isFirstRender.current = false
    }, [fetchData])

    useEffect(() => {
        fetchPetPackageSummary()
    }, [fetchPetPackageSummary])


    // Feedback handling
    useEffect(() => {
        if (createState.success) {
            setShowModal(false)
            fetchData()
            alert(createState.message)
        } else if (createState.message) {
            alert(createState.message)
        }
    }, [createState]) // Removido fetchData das dependências para evitar múltiplos alertas ao buscar

    const handleRowClick = async (pet: Pet, initialAccordions?: Partial<{ details: boolean, bathGrooming: boolean, packages: boolean, creche: boolean, hotel: boolean, assessment: boolean, vaccines: boolean, petshop: boolean, generalStatement: boolean }>) => {
        setSelectedPet(pet)
        setIsViewingAssessment(false)
        setIsEditingAssessment(false)
        setShowPetshopSaleForm(false)
        setPetshopProductSearch('')
        setEditingHistoryAppointment(null)
        setAccordions({
            details: false,
            bathGrooming: false,
            packages: false,
            creche: false,
            hotel: false,
            assessment: false,
            vaccines: false,
            petshop: false,
            generalStatement: false,
            ...initialAccordions
        })

        // Eagerly fetch assessment BEFORE showing modal
        try {
            console.log('[DEBUG] Eagerly fetching assessment for pet:', pet.id)
            const assessmentData = await getPetAssessment(pet.id)
            console.log('[DEBUG] Assessment data received:', assessmentData)
            setPetAssessment(assessmentData)
        } catch (error) {
            console.error('Error fetching assessment:', error)
            setPetAssessment(null)
        }

        setSelectedCustomerId(pet.customer_id)
        setResponsible2Phone(pet.responsible2_phone || '')
        setShowModal(true)

        if (
            pet.id &&
            (pet.perfume_allowed === undefined ||
                pet.accessories_allowed === undefined ||
                pet.allergies === undefined ||
                pet.special_care === undefined)
        ) {
            try {
                const { data: prefData } = await supabase
                    .from('pets')
                    .select('perfume_allowed, accessories_allowed, allergies, special_care, existing_conditions')
                    .eq('id', pet.id)
                    .single()
                if (prefData) {
                    setSelectedPet(prev => (prev && prev.id === pet.id ? { ...prev, ...prefData } : prev))
                }
            } catch (prefErr) {
                console.warn('[handleRowClick] Erro ao complementar preferências do pet:', prefErr)
            }
        }
    }

    const handleCloseModal = () => {
        setShowModal(false)
        setSelectedPet(null)
        if (returnToUrl) {
            const dest = returnToUrl
            setReturnToUrl(null)
            router.push(dest)
        }
    }

    // Handle return from Agenda or Vacinas (Re-open modal directly)
    const searchParams = useSearchParams()
    useEffect(() => {
        const openPetId = searchParams.get('openPetId')
        const section = searchParams.get('section')
        const returnTo = searchParams.get('returnTo')

        if (returnTo) {
            setReturnToUrl(returnTo)
        }

        if (openPetId && !showModal) {
            const openPetModal = async () => {
                let pet = pets.find(p => p.id === openPetId)
                if (!pet) {
                    const { data, error } = await supabase
                        .from('pets')
                        .select(`
                            id, name, species, breed, gender, size, weight_kg, birth_date, is_neutered,
                            existing_conditions, perfume_allowed, accessories_allowed, allergies, special_care,
                            responsible2_name, responsible2_phone, vaccination_up_to_date, customer_id, photo_url, vaccine_card_urls, is_adapted,
                            color, characteristics,
                            customers ( id, name, phone_1 )
                        `)
                        .eq('id', openPetId)
                        .maybeSingle()

                    if (data && !error) {
                        pet = data as unknown as Pet
                    }
                }

                if (pet) {
                    const targetAccordions = section === 'vaccines'
                        ? { vaccines: true }
                        : section === 'packages'
                        ? { details: true, packages: true }
                        : { details: true }

                    await handleRowClick(pet, targetAccordions)

                    // Clean URL
                    const url = new URL(window.location.href)
                    url.searchParams.delete('openPetId')
                    url.searchParams.delete('section')
                    url.searchParams.delete('returnTo')
                    window.history.replaceState({}, '', url)
                }
            }
            openPetModal()
        }
    }, [searchParams, pets, showModal, supabase])

    useEffect(() => {
        if (updateState.success) {
            handleCloseModal()
            fetchData()
            alert(updateState.message)
        } else if (updateState.message) {
            alert(updateState.message)
        }
    }, [updateState]) // Removido fetchData das dependências para evitar múltiplos alertas ao buscar

    const handleOpenBooking = (category: string) => {
        if (selectedPet?.is_deceased) {
            if (!confirm(`Atenção: O pet "${selectedPet.name}" está no Memorial (falecido). Deseja realmente prosseguir com um novo agendamento?`)) {
                return
            }
        } else if (selectedPet?.is_active === false) {
            if (!confirm(`Atenção: O pet "${selectedPet.name}" está marcado como Inativo. Deseja realmente prosseguir com um novo agendamento?`)) {
                return
            }
        }
        setBookingCategory(category)
        setShowBookingModal(true)
    }

    const handleNewPet = () => {
        setSelectedPet(null)
        setPetAssessment(null)
        setIsViewingAssessment(false)
        setIsEditingAssessment(false)
        setAccordions({ details: true, bathGrooming: false, packages: false, creche: false, hotel: false, assessment: false, vaccines: false, petshop: false, generalStatement: false })
        setResponsible2Phone('')
        setSelectedCustomerId('')
        setShowModal(true)
    }

    const handleDelete = async () => {
        if (!selectedPet) return
        if (!confirm(`Tem certeza que deseja excluir o pet ${selectedPet.name}?`)) return

        const res = await deletePet(selectedPet.id)
        if (res.success) {
            alert(res.message)
            handleCloseModal()
            fetchData()
        } else {
            alert(res.message)
        }
    }

    const handleSellPackage = async () => {
        if (!selectedPet || !selectedPackageId) return

        if (selectedPet.is_deceased) {
            if (!confirm(`Atenção: O pet "${selectedPet.name}" está no Memorial (falecido). Deseja realmente contratar um pacote para ele?`)) {
                return
            }
        } else if (selectedPet.is_active === false) {
            if (!confirm(`Atenção: O pet "${selectedPet.name}" está marcado como Inativo. Deseja realmente contratar um pacote para ele?`)) {
                return
            }
        }

        const pkg = availablePackages.find(p => p.id === selectedPackageId)
        if (!pkg) return

        const weekdaysNames = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
        const selectedDaysNames = prefWeekdays.sort().map(d => weekdaysNames[d]).join(', ')
        const autoInfo = isAutoSchedule && prefWeekdays.length > 0
            ? ` | Dias: ${selectedDaysNames} às ${prefTime || '09:00'}`
            : ' | Agendamento manual'
        const taxiInfo = hasTaxiPackage ? ` | Taxi Dog: R$ ${taxiFeePackage.toFixed(2)}` : ''
        const renewInfo = isAutoRenew ? ' | Renovação automática: Sim' : ' | Renovação automática: Não'

        const baseSubtotal = pkg.total_price + (hasTaxiPackage ? taxiFeePackage : 0)
        let discountAmount = 0
        let calculatedDiscountPercent = 0
        if (packageDiscountValue > 0) {
            if (packageDiscountType === 'percent') {
                calculatedDiscountPercent = Math.min(100, Math.max(0, packageDiscountValue))
                discountAmount = (baseSubtotal * calculatedDiscountPercent) / 100
            } else {
                discountAmount = Math.min(baseSubtotal, Math.max(0, packageDiscountValue))
                calculatedDiscountPercent = baseSubtotal > 0 ? (discountAmount / baseSubtotal) * 100 : 0
            }
        }
        const finalTotal = Math.max(0, baseSubtotal - discountAmount)
        const discountInfo = discountAmount > 0 
            ? ` | Desconto: ${packageDiscountType === 'percent' ? `${packageDiscountValue}%` : `R$ ${packageDiscountValue.toFixed(2)}`} (-R$ ${discountAmount.toFixed(2)})`
            : ''
        
        if (!pkg.package_items || pkg.package_items.length === 0) {
            alert(`O pacote "${pkg.name}" não possui serviços cadastrados em sua composição. Configure os serviços na página de Pacotes antes de contratá-lo.`)
            return
        }

        if (isAutoSchedule && prefWeekdays.length === 0) {
            alert('Por favor, selecione pelo menos um dia da semana para o agendamento automático.')
            return
        }

        if (!confirm(`Confirmar contratação do pacote "${pkg.name}" para ${selectedPet.name} por R$ ${finalTotal.toFixed(2)}?${autoInfo}${taxiInfo}${discountInfo}${renewInfo}`)) return

        setIsSelling(true)
        try {
            const res = await sellPackageToPet(
                selectedPet.id,
                selectedPackageId,
                finalTotal,
                'other',
                isAutoSchedule && prefWeekdays.length > 0 ? prefWeekdays : undefined,
                isAutoSchedule && prefTime ? prefTime : undefined,
                isAutoSchedule && prefWeekdays.length > 0,
                hasTaxiPackage,
                taxiFeePackage,
                isAutoSchedule && scheduleStartDate ? scheduleStartDate : undefined,
                isAutoRenew,
                parseFloat(calculatedDiscountPercent.toFixed(2)),
                packagePaymentDueDate || (isAutoSchedule && scheduleStartDate ? scheduleStartDate : undefined)
            )

            if (res.success) {
                alert(res.message)
                await fetchPetPackageSummary()
                router.refresh()
                setSelectedPackageId('')
                setPrefWeekdays([])
                setPrefTime('')
                setPackageDiscountValue(0)
                
                // Redefine para a data de hoje após o sucesso
                const today = new Date(new Date().getTime() - new Date().getTimezoneOffset() * 60000).toISOString().split('T')[0]
                setScheduleStartDate(today)
                setPackagePaymentDueDate(today)
                
                setIsAutoSchedule(false)
                setHasTaxiPackage(false)
                setTaxiFeePackage(0)
                setIsAutoRenew(true)
            } else {
                alert(res.message)
            }
        } catch (error) {
            console.error(error)
            alert('Erro ao contratar pacote.')
        } finally {
            setIsSelling(false)
        }
    }

    const handleDeleteCustomerPackage = async (customerPackageId: string) => {
        if (!confirm('Deseja realmente EXCLUIR este pacote? Todos os créditos, sessões e agendamentos vinculados a este pacote poderão ser afetados ou cancelados. Esta ação não pode ser desfeita.')) return;

        // Remoção imediata da interface para feedback instantâneo
        setPetPackages(prev => prev.filter(p => p.customer_package_id !== customerPackageId && p.id !== customerPackageId))
        setPetSlots(prev => {
            const next = { ...prev }
            delete next[customerPackageId]
            return next
        })

        try {
            const res = await deleteCustomerPackage(customerPackageId)
            if (res.success) {
                alert(res.message)
            } else {
                alert('Erro ao excluir: ' + res.message)
            }
        } catch (error) {
            console.error(error)
            alert('Erro inesperado ao excluir o pacote. Tente novamente.')
        } finally {
            await fetchPetPackageSummary()
            router.refresh()
        }
    }

    const handleManualRenew = async (customerPackageId: string) => {
        if (!confirm('Deseja renovar este pacote agora? Os agendamentos seguirão o mesmo padrão de dia e horário.')) return
        const res = await renewCustomerPackage(customerPackageId)
        if (res.success) {
            alert('Pacote renovado com sucesso!')
            fetchPetPackageSummary()
        } else {
            alert(res.message)
        }
    }

    const handleUndoNoShow = async (appointmentId: string) => {
        if (!confirm('Deseja realmente desfazer a Falta? O agendamento voltará a ficar Pendente.')) return;
        const result = await updateAppointmentStatus(appointmentId, 'pending')
        if (result.success) {
            fetchPetPackageSummary()
        } else {
            alert(result.message)
        }
    }

    const fetchSlotsForPackage = async (customerPackageId: string) => {
        try {
            const { getPackageSlotsHistory } = await import('@/app/actions/package')
            const slots = await getPackageSlotsHistory(customerPackageId)
            setPetSlots(prev => ({ ...prev, [customerPackageId]: slots }))
        } catch (e) {
            console.error(e)
        }
    }

    const handleRescheduleSlot = async () => {
        if (!reschedulingSlot || !slotNewDate) return
        const { reschedulePackageSlot } = await import('@/app/actions/package')
        const res = await reschedulePackageSlot(reschedulingSlot.id, slotNewDate, slotNewTime || '09:00')
        if (res.success) {
            alert(res.message)
            fetchSlotsForPackage(reschedulingSlot.customer_package_id)
            setReschedulingSlot(null)
        } else {
            alert(res.message)
        }
    }

    const handleExportPackagePdf = async (pkgGroup: any) => {
        if (!selectedPet) return
        try {
            let slots = petSlots[pkgGroup.id]
            if (!slots) {
                const { getPackageSlotsHistory } = await import('@/app/actions/package')
                slots = await getPackageSlotsHistory(pkgGroup.id)
                setPetSlots(prev => ({ ...prev, [pkgGroup.id]: slots }))
            }

            let referenceMonth = pkgGroup.reference_month || null
            if (!referenceMonth) {
                const fallbackDate = pkgGroup.purchased_at || pkgGroup.expires_at || new Date().toISOString()
                referenceMonth = new Date(fallbackDate).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
                if (referenceMonth) {
                    referenceMonth = referenceMonth.charAt(0).toUpperCase() + referenceMonth.slice(1)
                }
            }

            // Buscar produtos avulsos em aberto (petshop) para este pet
            const { data: openProducts } = await supabase
                .from('petshop_sales')
                .select('id, product_name, quantity, total_price, payment_status, created_at')
                .eq('pet_id', selectedPet.id)
                .eq('payment_status', 'pending')
                .order('created_at', { ascending: false })

            const { exportPackageSessionsPDF } = await import('@/utils/packageReportPdf')
            exportPackageSessionsPDF({
                pet: selectedPet,
                packageData: {
                    name: pkgGroup.name,
                    referenceMonth,
                    purchased_at: pkgGroup.purchased_at,
                    expires_at: pkgGroup.expires_at,
                    payment_status: pkgGroup.payment_status,
                    payment_method: pkgGroup.payment_method,
                    paid_at: pkgGroup.paid_at,
                    calculated_price: pkgGroup.calculated_price,
                    total_paid: pkgGroup.total_paid,
                    discount_percent: pkgGroup.discount_percent,
                    has_taxi: pkgGroup.has_taxi,
                    taxi_fee: pkgGroup.taxi_fee,
                    services: pkgGroup.services,
                    package_extras: pkgGroup.package_extras,
                    total_extras_fee: pkgGroup.total_extras_fee,
                    has_pending_extras: pkgGroup.has_pending_extras
                },
                slots: slots || [],
                openProducts: openProducts || []
            })
        } catch (error) {
            console.error('Erro ao gerar PDF do pacote:', error)
            alert('Erro ao gerar relatório em PDF.')
        }
    }

    const handleEditReferenceMonth = async (cpId: string, currentMonth: string) => {
        const newMonth = prompt('Informe o mês de referência para este pacote (ex: Outubro de 2026):', currentMonth || '')
        if (!newMonth || !newMonth.trim()) return

        try {
            const { updatePackageReferenceMonth } = await import('@/app/actions/package')
            const res = await updatePackageReferenceMonth(cpId, newMonth.trim())
            if (res.success) {
                alert(res.message)
                await fetchPetPackageSummary()
            } else {
                alert('Erro: ' + res.message)
            }
        } catch (err) {
            console.error('Erro ao atualizar mês:', err)
            alert('Erro ao atualizar mês de referência.')
        }
    }

    if (loading && pets.length === 0) {
        return (
            <div className={styles.container} style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
                <div style={{ fontSize: '1.2rem', color: '#666' }}>Carregando pets...</div>
            </div>
        )
    }

    return (
        <div className={styles.container}>
            <div className={styles.header}>
                <div>
                    <Link href="/owner" className={styles.backLink}>← Voltar</Link>
                    <h1 className={styles.title}>🐾 Gestão de Pets</h1>
                    <p className={styles.subtitle}>Gerencie os animais cadastrados no sistema</p>
                </div>
                <button className={styles.addButton} onClick={handleNewPet}>
                    + Novo Pet
                </button>
            </div>

            {/* Abas: Pets Ativos vs Inativos vs Memorial */}
            <div style={{ display: 'flex', gap: '0.75rem', borderBottom: '1px solid rgba(255,255,255,0.1)', marginBottom: '1.25rem', flexWrap: 'wrap' }}>
                <button
                    type="button"
                    onClick={() => { setPetTab('active'); setDisplayLimit(50); }}
                    style={{
                        background: 'transparent',
                        border: 'none',
                        borderBottom: petTab === 'active' ? '2px solid var(--primary)' : '2px solid transparent',
                        color: petTab === 'active' ? 'white' : 'var(--text-secondary)',
                        padding: '0.6rem 1rem',
                        fontSize: '1rem',
                        fontWeight: petTab === 'active' ? '600' : 'normal',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem',
                        transition: 'all 0.2s'
                    }}
                >
                    <span>🐾 Pets Ativos</span>
                    <span style={{ fontSize: '0.75rem', background: petTab === 'active' ? 'var(--primary)' : 'rgba(255,255,255,0.08)', color: 'white', padding: '2px 8px', borderRadius: '10px' }}>
                        {counts.active}
                    </span>
                </button>
                <button
                    type="button"
                    onClick={() => { setPetTab('inactive'); setDisplayLimit(50); }}
                    style={{
                        background: 'transparent',
                        border: 'none',
                        borderBottom: petTab === 'inactive' ? '2px solid #eab308' : '2px solid transparent',
                        color: petTab === 'inactive' ? 'white' : 'var(--text-secondary)',
                        padding: '0.6rem 1rem',
                        fontSize: '1rem',
                        fontWeight: petTab === 'inactive' ? '600' : 'normal',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem',
                        transition: 'all 0.2s'
                    }}
                >
                    <span>⏸️ Inativos</span>
                    <span style={{ fontSize: '0.75rem', background: petTab === 'inactive' ? 'rgba(234, 179, 8, 0.3)' : 'rgba(255,255,255,0.08)', color: 'white', padding: '2px 8px', borderRadius: '10px' }}>
                        {counts.inactive}
                    </span>
                </button>
                <button
                    type="button"
                    onClick={() => { setPetTab('deceased'); setDisplayLimit(50); }}
                    style={{
                        background: 'transparent',
                        border: 'none',
                        borderBottom: petTab === 'deceased' ? '2px solid #94a3b8' : '2px solid transparent',
                        color: petTab === 'deceased' ? 'white' : 'var(--text-secondary)',
                        padding: '0.6rem 1rem',
                        fontSize: '1rem',
                        fontWeight: petTab === 'deceased' ? '600' : 'normal',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.5rem',
                        transition: 'all 0.2s'
                    }}
                >
                    <span>🖤 Memorial (Falecidos)</span>
                    <span style={{ fontSize: '0.75rem', background: petTab === 'deceased' ? 'rgba(148, 163, 184, 0.3)' : 'rgba(255,255,255,0.08)', color: 'white', padding: '2px 8px', borderRadius: '10px' }}>
                        {counts.deceased}
                    </span>
                </button>
            </div>

            <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', width: '100%' }}>
                <div style={{ flex: '1 1 280px' }}>
                    <input
                        type="text"
                        placeholder={
                            petTab === 'active' 
                                ? "🔍 Buscar pet ativo por nome ou raça..." 
                                : petTab === 'inactive'
                                ? "🔍 Buscar pet inativo por nome ou raça..."
                                : "🔍 Buscar no Memorial por nome ou raça..."
                        }
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className={styles.input}
                        style={{ width: '100%' }}
                    />
                </div>

                <div style={{ display: 'flex', gap: '0.35rem', background: 'var(--bg-secondary)', padding: '4px', borderRadius: '8px', border: '1px solid var(--border)', flexShrink: 0 }}>
                    <button
                        type="button"
                        onClick={() => { setSpeciesFilter('all'); setDisplayLimit(50); }}
                        style={{
                            background: speciesFilter === 'all' ? 'var(--primary)' : 'transparent',
                            color: speciesFilter === 'all' ? '#fff' : 'var(--text-secondary)',
                            border: 'none',
                            padding: '6px 14px',
                            borderRadius: '6px',
                            fontSize: '0.85rem',
                            fontWeight: speciesFilter === 'all' ? 600 : 500,
                            cursor: 'pointer',
                            transition: 'all 0.2s',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.35rem'
                        }}
                    >
                        <span>🐾 Todos</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => { setSpeciesFilter('dog'); setDisplayLimit(50); }}
                        style={{
                            background: speciesFilter === 'dog' ? '#3b82f6' : 'transparent',
                            color: speciesFilter === 'dog' ? '#fff' : 'var(--text-secondary)',
                            border: 'none',
                            padding: '6px 14px',
                            borderRadius: '6px',
                            fontSize: '0.85rem',
                            fontWeight: speciesFilter === 'dog' ? 600 : 500,
                            cursor: 'pointer',
                            transition: 'all 0.2s',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.35rem'
                        }}
                    >
                        <span>🐶 Cães</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => { setSpeciesFilter('cat'); setDisplayLimit(50); }}
                        style={{
                            background: speciesFilter === 'cat' ? '#ec4899' : 'transparent',
                            color: speciesFilter === 'cat' ? '#fff' : 'var(--text-secondary)',
                            border: 'none',
                            padding: '6px 14px',
                            borderRadius: '6px',
                            fontSize: '0.85rem',
                            fontWeight: speciesFilter === 'cat' ? 600 : 500,
                            cursor: 'pointer',
                            transition: 'all 0.2s',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.35rem'
                        }}
                    >
                        <span>🐱 Gatos</span>
                    </button>
                </div>
            </div>

            <div className={styles.tableContainer}>
                <table className={styles.table}>
                    <thead>
                        <tr>
                            <th>Pet</th>
                            <th>Responsável 1</th>
                            <th>Características</th>
                            <th>Idade</th>
                        </tr>
                    </thead>
                    <tbody>
                        {displayedPets.map(pet => (
                            <tr key={pet.id} onClick={() => handleRowClick(pet)} style={{ cursor: 'pointer' }}>
                                <td>
                                    <div className={styles.itemInfo}>
                                        <div 
                                            className={styles.avatar} 
                                            style={
                                                pet.is_deceased 
                                                    ? { filter: 'grayscale(70%)', opacity: 0.85 } 
                                                    : pet.is_active === false 
                                                    ? { opacity: 0.75, filter: 'grayscale(30%)' } 
                                                    : undefined
                                            }
                                        >
                                            {pet.photo_url ? (
                                                <img
                                                    src={pet.photo_url}
                                                    alt={pet.name}
                                                    style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '50%' }}
                                                />
                                            ) : (
                                                pet.species === 'cat' ? '🐱' : '🐶'
                                            )}
                                        </div>
                                        <div>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                                                <span className={styles.itemName}>{pet.name}</span>
                                                {pet.is_deceased ? (
                                                    <span style={{ fontSize: '0.7rem', padding: '1px 6px', borderRadius: '4px', background: 'rgba(100, 116, 139, 0.25)', color: '#cbd5e1', border: '1px solid rgba(100, 116, 139, 0.4)', fontWeight: 600 }}>
                                                        🖤 Memorial
                                                    </span>
                                                ) : pet.is_active === false ? (
                                                    <span style={{ fontSize: '0.7rem', padding: '1px 6px', borderRadius: '4px', background: 'rgba(234, 179, 8, 0.15)', color: '#fde047', border: '1px solid rgba(234, 179, 8, 0.3)', fontWeight: 600 }}>
                                                        ⏸️ Inativo
                                                    </span>
                                                ) : null}
                                            </div>
                                            <span className={styles.itemSub}>{pet.breed || 'Sem raça definida'}</span>
                                        </div>
                                    </div>
                                </td>
                                <td>
                                    <div className={styles.itemName} style={{ fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                        {pet.customers?.name || 'Responsável não encontrado'}
                                        {pet.customers?.phone_1 && (
                                            <a 
                                                href={getWhatsAppLink(pet.customers.phone_1) || '#'} 
                                                target="_blank" 
                                                rel="noopener noreferrer"
                                                onClick={(e) => e.stopPropagation()}
                                                title="Abrir WhatsApp"
                                                style={{ color: '#25D366', display: 'flex', alignItems: 'center' }}
                                            >
                                                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                                                    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51a12.8 12.8 0 0 0-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413z"/>
                                                </svg>
                                            </a>
                                        )}
                                    </div>
                                </td>
                                <td>
                                    <div className={styles.itemSub}>
                                        {pet.gender === 'male' ? 'Macho' : 'Fêmea'} • {
                                            pet.size === 'small' ? 'Pequeno' :
                                                pet.size === 'medium' ? 'Médio' :
                                                    pet.size === 'large' ? 'Grande' : 'Gigante'
                                        }
                                        {pet.is_neutered && ' • Castrado'}
                                        {pet.color && ` • ${pet.color}`}
                                        {pet.characteristics && (
                                            <div style={{ fontSize: '0.75rem', marginTop: '4px', fontStyle: 'italic', opacity: 0.8 }}>
                                                "{pet.characteristics}"
                                            </div>
                                        )}
                                    </div>
                                </td>
                                <td>
                                    <div className={styles.itemSub}>
                                        {calculateAge(pet.birth_date)}
                                    </div>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
                {displayedPets.length === 0 && (
                    <p style={{ textAlign: 'center', padding: '3rem', color: '#666' }}>
                        {petTab === 'active' 
                            ? 'Nenhum pet ativo cadastrado.' 
                            : petTab === 'inactive' 
                            ? 'Nenhum pet inativo.' 
                            : 'Nenhum pet no Memorial.'}
                    </p>
                )}
                {hasMore && !debouncedSearch && (
                    <div style={{ textAlign: 'center', padding: '1.5rem', borderTop: '1px solid var(--border)' }}>
                        <button 
                            onClick={() => setDisplayLimit(prev => prev + 50)}
                            className={styles.backLink}
                            style={{ background: 'var(--bg-tertiary)', padding: '0.6rem 2rem', borderRadius: '8px', cursor: 'pointer', border: '1px solid var(--border)' }}
                        >
                            ⬇️ Carregar mais pets...
                        </button>
                    </div>
                )}
            </div>

            {showModal && (
                <div className={styles.modalOverlay} onClick={handleCloseModal}>
                    <div className={styles.modal} onClick={e => e.stopPropagation()}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.5rem' }}>
                            <div style={{ display: 'flex', flexDirection: 'column' }}>
                                <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                                    {selectedPet ? `Ficha Pet: ${selectedPet.name}` : 'Novo Pet'}
                                    {selectedPet && (
                                        <span style={{ fontSize: '0.8rem', padding: '2px 8px', borderRadius: '6px', background: selectedPet.species === 'cat' ? 'rgba(236, 72, 153, 0.2)' : 'rgba(59, 130, 246, 0.2)', color: selectedPet.species === 'cat' ? '#f472b6' : '#60a5fa', fontWeight: 600 }}>
                                            {selectedPet.species === 'cat' ? '🐱 Gato' : '🐶 Cão'} • {selectedPet.breed || 'SRD'}
                                        </span>
                                    )}
                                </h2>
                                {selectedPet?.customers?.name && (
                                    <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                                        Tutor(a): <strong style={{ color: 'var(--text-primary)' }}>{selectedPet.customers.name}</strong>
                                    </span>
                                )}
                            </div>
                            <button onClick={handleCloseModal} style={{ background: 'none', border: 'none', fontSize: '2rem', lineHeight: '1rem', cursor: 'pointer', color: 'var(--text-secondary)' }}>
                                &times;
                            </button>
                        </div>

                        <div style={{ overflowY: 'auto', maxHeight: 'calc(90vh - 100px)', paddingRight: '0.5rem' }}>

                            {selectedPet?.is_deceased ? (
                                <div style={{
                                    background: 'rgba(100, 116, 139, 0.15)',
                                    border: '1px solid rgba(100, 116, 139, 0.3)',
                                    borderRadius: '10px',
                                    padding: '0.85rem 1.2rem',
                                    marginBottom: '1rem',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '0.85rem',
                                    color: '#cbd5e1'
                                }}>
                                    <span style={{ fontSize: '1.5rem' }}>🖤</span>
                                    <div>
                                        <strong style={{ fontSize: '0.95rem' }}>Em Memória — Este pet está no Memorial</strong>
                                        <p style={{ margin: '0.15rem 0 0 0', fontSize: '0.8rem', color: '#94a3b8' }}>
                                            Todo o histórico de banhos, tosas, creche, hospedagens, vacinas e saúde deste pet está preservado com carinho.
                                        </p>
                                    </div>
                                </div>
                            ) : selectedPet?.is_active === false ? (
                                <div style={{
                                    background: 'rgba(234, 179, 8, 0.12)',
                                    border: '1px solid rgba(234, 179, 8, 0.3)',
                                    borderRadius: '10px',
                                    padding: '0.85rem 1.2rem',
                                    marginBottom: '1rem',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '0.85rem',
                                    color: '#fde047'
                                }}>
                                    <span style={{ fontSize: '1.5rem' }}>⏸️</span>
                                    <div>
                                        <strong style={{ fontSize: '0.95rem' }}>Pet Inativo</strong>
                                        <p style={{ margin: '0.15rem 0 0 0', fontSize: '0.8rem', color: '#fef08a' }}>
                                            Este pet está marcado como inativo (ex: parou de frequentar ou mudou de cidade). Todo o seu histórico continua preservado no sistema.
                                        </p>
                                    </div>
                                </div>
                            ) : null}

                            {/* 1. DADOS CADASTRAIS */}
                            <div className={styles.accordionItem}>
                                <button type="button" onClick={() => toggleAccordion('details')} className={styles.accordionHeader}>
                                    <span style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>👤 Dados Cadastrais</span>
                                    <span>{accordions.details ? '−' : '+'}</span>
                                </button>
                                {accordions.details && (
                                    <div className={styles.accordionContent}>
                                        <form action={selectedPet ? updateAction : createAction}>
                                            {selectedPet && <input type="hidden" name="id" value={selectedPet.id} />}
                                            <div className={styles.formGrid}>
                                                <div className={styles.formGroup} style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'center', marginBottom: '1rem' }}>
                                                    <ImageUpload
                                                        bucket="pets"
                                                        url={selectedPet?.photo_url || null}
                                                        onUpload={(url) => {
                                                            const input = document.getElementById('photo_url_input') as HTMLInputElement;
                                                            if (input) input.value = url;
                                                        }}
                                                        onRemove={() => {
                                                            const input = document.getElementById('photo_url_input') as HTMLInputElement;
                                                            if (input) input.value = '';
                                                        }}
                                                        label="Foto do Pet"
                                                        circle={true}
                                                        aspect={1}
                                                    />
                                                    <input type="hidden" id="photo_url_input" name="photo_url" defaultValue={selectedPet?.photo_url || ''} />
                                                    <input type="hidden" id="vaccine_card_urls_input" name="vaccine_card_urls" defaultValue={JSON.stringify(selectedPet?.vaccine_card_urls || [])} />
                                                </div>

                                                <div className={`${styles.formGroup} ${styles.fullWidth}`}>
                                                    <label htmlFor="customerId" className={styles.label}>Responsável 1 (puxa do cadastro) *</label>
                                                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                                                        <select
                                                            id="customerId"
                                                            name="customerId"
                                                            className={styles.select}
                                                            required
                                                            value={selectedCustomerId}
                                                            onChange={(e) => setSelectedCustomerId(e.target.value)}
                                                        >
                                                            <option value="">Selecione um responsável...</option>
                                                            {customers.map(c => (<option key={c.id} value={c.id}>{c.name}</option>))}
                                                        </select>
                                                        <div className={styles.input} style={{ backgroundColor: 'var(--bg-tertiary)', display: 'flex', alignItems: 'center', opacity: 0.8 }}>
                                                            📞 {customers.find(c => c.id === selectedCustomerId)?.phone_1 || 'Sem telefone'}
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className={styles.formGroup}>
                                                    <label htmlFor="responsible2_name" className={styles.label}>Responsável 2 (Nome)</label>
                                                    <input id="responsible2_name" name="responsible2_name" type="text" className={styles.input} defaultValue={selectedPet?.responsible2_name || ''} placeholder="Ex: Maria" />
                                                </div>

                                                <div className={styles.formGroup}>
                                                    <label htmlFor="responsible2_phone" className={styles.label}>Responsável 2 (Celular)</label>
                                                    <input
                                                        id="responsible2_phone"
                                                        name="responsible2_phone"
                                                        type="text"
                                                        className={styles.input}
                                                        value={responsible2Phone}
                                                        onChange={(e) => setResponsible2Phone(maskPhone(e.target.value))}
                                                        placeholder="Ex: (11) 99999-9999"
                                                    />
                                                </div>
                                                <div className={`${styles.formGroup} ${styles.fullWidth}`}>
                                                    <label htmlFor="name" className={styles.label}>Nome do Pet *</label>
                                                    <input id="name" name="name" type="text" className={styles.input} required placeholder="Ex: Rex" defaultValue={selectedPet?.name || ''} />
                                                </div>

                                                <div className={styles.formGroup}>
                                                    <label htmlFor="species" className={styles.label}>Espécie *</label>
                                                    <select id="species" name="species" className={styles.select} required defaultValue={selectedPet?.species || 'dog'}>
                                                        <option value="dog">Cão</option>
                                                        <option value="cat">Gato</option>
                                                        <option value="other">Outro</option>
                                                    </select>
                                                </div>
                                                <div className={styles.formGroup}>
                                                    <label htmlFor="breed" className={styles.label}>Raça</label>
                                                    <input id="breed" name="breed" type="text" className={styles.input} defaultValue={selectedPet?.breed || ''} placeholder="Ex: Labrador" />
                                                </div>
                                                <div className={styles.formGroup}>
                                                    <label htmlFor="gender" className={styles.label}>Sexo *</label>
                                                    <select id="gender" name="gender" className={styles.select} required defaultValue={selectedPet?.gender || 'male'}>
                                                        <option value="male">Macho</option>
                                                        <option value="female">Fêmea</option>
                                                    </select>
                                                </div>
                                                <div className={styles.formGroup}>
                                                    <label htmlFor="size" className={styles.label}>Porte *</label>
                                                    <select id="size" name="size" className={styles.select} required defaultValue={selectedPet?.size || 'medium'}>
                                                        <option value="small">Pequeno</option>
                                                        <option value="medium">Médio</option>
                                                        <option value="large">Grande</option>
                                                        <option value="giant">Gigante</option>
                                                    </select>
                                                </div>
                                                <div className={styles.formGroup}>
                                                    <label htmlFor="birthDate" className={styles.label}>Data de Nascimento (Opcional)</label>
                                                    <input id="birthDate" name="birthDate" type="date" className={styles.input} defaultValue={selectedPet?.birth_date || ''} />
                                                </div>
                                                <div className={styles.formGroup}>
                                                    <label htmlFor="weight" className={styles.label}>Peso (kg)</label>
                                                    <input id="weight" name="weight" type="number" min="0" max="300" step="0.01" className={styles.input} defaultValue={selectedPet?.weight_kg?.toString() || ''} placeholder="Ex: 4.5" title="Informe o peso em quilogramas (ex: 4,5 para 4kg e 500g)" />
                                                </div>
                                                <div className={styles.formGroup}>
                                                    <label htmlFor="color" className={styles.label}>Cor</label>
                                                    <input id="color" name="color" type="text" className={styles.input} defaultValue={selectedPet?.color || ''} placeholder="Ex: Caramelo, Preto..." />
                                                </div>
                                                <div className={`${styles.formGroup} ${styles.fullWidth}`}>
                                                    <label htmlFor="characteristics" className={styles.label}>Características</label>
                                                    <textarea id="characteristics" name="characteristics" className={styles.input} defaultValue={selectedPet?.characteristics || ''} placeholder="Ex: Dócil, agitado, gosta de outros cães..." rows={2} style={{ resize: 'none' }} />
                                                </div>
                                                <div className={styles.formGroup}>
                                                    <label className={styles.label} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
                                                        <input type="checkbox" name="isNeutered" defaultChecked={selectedPet?.is_neutered || false} /> É castrado?
                                                    </label>
                                                </div>
                                                <div className={`${styles.formGroup} ${styles.fullWidth}`}>
                                                    <label className={styles.label} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', color: 'var(--accent)' }}>
                                                        <input type="checkbox" name="is_adapted" defaultChecked={selectedPet?.is_adapted || false} />
                                                        Adaptação Realizada (Necessário para Creche/Hotel)
                                                    </label>
                                                </div>
                                                <div
                                                    key={`prefs-${selectedPet?.id || 'new'}-${selectedPet?.perfume_allowed ?? 'u'}-${selectedPet?.accessories_allowed ?? 'u'}-${selectedPet?.allergies ?? ''}-${selectedPet?.special_care ?? ''}`}
                                                    style={{
                                                        gridColumn: '1 / -1',
                                                        background: 'rgba(232, 130, 106, 0.06)',
                                                        border: '1px solid rgba(232, 130, 106, 0.25)',
                                                        borderRadius: '12px',
                                                        padding: '1rem',
                                                        marginTop: '0.25rem',
                                                        display: 'grid',
                                                        gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                                                        gap: '0.85rem'
                                                    }}
                                                >
                                                    <div style={{ gridColumn: '1 / -1', fontSize: '0.9rem', fontWeight: 700, color: '#F0A090', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                                        ✨ Preferências & Saúde do Pet (Comanda e Atendimentos)
                                                    </div>

                                                    <div className={styles.formGroup} style={{ marginBottom: 0 }}>
                                                        <label htmlFor="perfume_allowed" className={styles.label}>Perfume</label>
                                                        <select
                                                            id="perfume_allowed"
                                                            name="perfume_allowed"
                                                            className={styles.input}
                                                            defaultValue={selectedPet?.perfume_allowed === false ? 'false' : 'true'}
                                                        >
                                                            <option value="true">Sim (Permitido)</option>
                                                            <option value="false">Não (Não usar)</option>
                                                        </select>
                                                    </div>

                                                    <div className={styles.formGroup} style={{ marginBottom: 0 }}>
                                                        <label htmlFor="accessories_allowed" className={styles.label}>Acessórios / Laços</label>
                                                        <select
                                                            id="accessories_allowed"
                                                            name="accessories_allowed"
                                                            className={styles.input}
                                                            defaultValue={selectedPet?.accessories_allowed === false ? 'false' : 'true'}
                                                        >
                                                            <option value="true">Sim (Permitido)</option>
                                                            <option value="false">Não (Não colocar)</option>
                                                        </select>
                                                    </div>

                                                    <div className={styles.formGroup} style={{ gridColumn: '1 / -1', marginBottom: 0 }}>
                                                        <label htmlFor="allergies" className={styles.label}>Alergias</label>
                                                        <input
                                                            id="allergies"
                                                            name="allergies"
                                                            className={styles.input}
                                                            defaultValue={selectedPet?.allergies || ''}
                                                            placeholder="Ex: Shampoo comum, frango, picada de pulga..."
                                                        />
                                                    </div>

                                                    <div className={styles.formGroup} style={{ gridColumn: '1 / -1', marginBottom: 0 }}>
                                                        <label htmlFor="existing_conditions" className={styles.label}>Doença Pré-existente</label>
                                                        <input
                                                            id="existing_conditions"
                                                            name="existing_conditions"
                                                            className={styles.input}
                                                            defaultValue={selectedPet?.existing_conditions || ''}
                                                            placeholder="Ex: Diabetes, cardiopatia, dermatite..."
                                                        />
                                                    </div>

                                                    <div className={styles.formGroup} style={{ gridColumn: '1 / -1', marginBottom: 0 }}>
                                                        <label htmlFor="special_care" className={styles.label}>Outros / Cuidados Especiais</label>
                                                        <textarea
                                                            id="special_care"
                                                            name="special_care"
                                                            className={styles.input}
                                                            rows={2}
                                                            style={{ resize: 'vertical' }}
                                                            defaultValue={selectedPet?.special_care || ''}
                                                            placeholder="Ex: Sensível nas patas, não usar soprador forte..."
                                                        />
                                                    </div>
                                                </div>
                                                <div className={`${styles.formGroup} ${styles.fullWidth}`} style={{ marginTop: '0.5rem', paddingTop: '0.75rem', borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                                                    <label className={styles.label} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', cursor: 'pointer', color: '#cbd5e1' }}>
                                                        <input
                                                            type="checkbox"
                                                            name="is_inactive"
                                                            defaultChecked={selectedPet ? selectedPet.is_active === false : false}
                                                            style={{ width: '18px', height: '18px', cursor: 'pointer' }}
                                                        />
                                                        <span style={{ fontWeight: 600 }}>⏸️ Pet inativo (Mover para Inativos)</span>
                                                    </label>
                                                    <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginLeft: '1.75rem', marginTop: '0.2rem' }}>
                                                        Marque caso o pet tenha parado de frequentar ou a família tenha se mudado. O pet sai da lista ativa do dia a dia e todo o histórico continua preservado.
                                                    </span>
                                                </div>
                                                <div className={`${styles.formGroup} ${styles.fullWidth}`} style={{ marginTop: '0.5rem' }}>
                                                    <label className={styles.label} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', cursor: 'pointer', color: '#cbd5e1' }}>
                                                        <input
                                                            type="checkbox"
                                                            name="is_deceased"
                                                            defaultChecked={selectedPet?.is_deceased || false}
                                                            style={{ width: '18px', height: '18px', cursor: 'pointer' }}
                                                        />
                                                        <span style={{ fontWeight: 600 }}>🖤 Pet falecido (Mover para o Memorial)</span>
                                                    </label>
                                                    <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'block', marginLeft: '1.75rem', marginTop: '0.2rem' }}>
                                                        Ao marcar esta opção, o pet é transferido para a aba "Memorial (Falecidos)" e sai da listagem comum, mantendo todo o seu histórico no sistema.
                                                    </span>
                                                </div>
                                            </div>
                                            <div className={styles.modalActions} style={{ justifyContent: 'space-between', marginTop: '1rem' }}>
                                                <div>
                                                    {selectedPet && (
                                                        <button type="button" className={styles.cancelBtn} style={{ color: 'red', borderColor: 'red', background: 'rgba(255,0,0,0.05)' }} onClick={handleDelete}>Excluir</button>
                                                    )}
                                                </div>
                                                <div style={{ display: 'flex', gap: '1rem' }}>
                                                    <button type="submit" className={styles.submitButton} disabled={isPending}>
                                                        {isPending ? 'Salvando...' : (selectedPet ? 'Salvar Alterações' : 'Cadastrar Pet')}
                                                    </button>
                                                </div>
                                            </div>
                                        </form>
                                    </div>
                                )}
                            </div>

                            {/* 1.1 VACINAS */}
                            <div className={styles.accordionItem}>
                                <button type="button" onClick={() => toggleAccordion('vaccines')} className={styles.accordionHeader}>
                                    <span style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>💉 Carteira de Vacinação</span>
                                    <span>{accordions.vaccines ? '−' : '+'}</span>
                                </button>
                                {accordions.vaccines && (
                                    <div className={styles.accordionContent}>
                                        {selectedPet ? (
                                            <>
                                                {/* Upload da Carteira (Foto) */}
                                                <div style={{ marginBottom: '1.5rem', padding: '1.5rem', background: 'var(--bg-tertiary)', borderRadius: '12px', border: '1px dashed var(--border)' }}>
                                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                                                        <h4 style={{ margin: 0, fontSize: '1.1rem', fontWeight: '700' }}>📄 Carteira de Vacinação (Galeria)</h4>
                                                        <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', background: 'var(--bg-secondary)', padding: '4px 10px', borderRadius: '12px' }}>
                                                            {selectedPet.vaccine_card_urls?.length || 0} fotos salvas
                                                        </span>
                                                    </div>

                                                    <p style={{ margin: '0 0 1.5rem 0', fontSize: '0.85rem', color: 'var(--text-secondary)', lineHeight: '1.4' }}>
                                                        Adicione fotos de todas as páginas da carteira de vacinação do pet para backup e consulta rápida.
                                                    </p>

                                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
                                                        {selectedPet.vaccine_card_urls?.map((url, index) => (
                                                            <div key={index} style={{ position: 'relative', aspectRatio: '3/4', borderRadius: '8px', overflow: 'hidden', border: '2px solid var(--border)', boxShadow: '0 4px 6px rgba(0,0,0,0.05)' }}>
                                                                <img
                                                                    src={url}
                                                                    alt={`Página ${index + 1}`}
                                                                    style={{ width: '100%', height: '100%', objectFit: 'cover', cursor: 'zoom-in' }}
                                                                    onClick={() => setExpandedVaccineCard(url)}
                                                                />
                                                                <button
                                                                    type="button"
                                                                    onClick={async () => {
                                                                        if (confirm('Deseja remover esta página da carteira?')) {
                                                                            const newUrls = selectedPet.vaccine_card_urls!.filter((_, i) => i !== index);
                                                                            const res = await updatePetVaccineCard(selectedPet.id, newUrls);
                                                                            if (res.success) {
                                                                                setSelectedPet({ ...selectedPet, vaccine_card_urls: newUrls });
                                                                                const input = document.getElementById('vaccine_card_urls_input') as HTMLInputElement;
                                                                                if (input) input.value = JSON.stringify(newUrls);
                                                                                fetchData();
                                                                            }
                                                                        }
                                                                    }}
                                                                    style={{ position: 'absolute', top: '4px', right: '4px', padding: '4px', background: 'rgba(239, 68, 68, 0.9)', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', display: 'flex' }}
                                                                >
                                                                    <span style={{ fontSize: '14px', lineHeight: '1' }}>&times;</span>
                                                                </button>
                                                                <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, background: 'rgba(0,0,0,0.5)', color: 'white', fontSize: '10px', textAlign: 'center', padding: '2px' }}>
                                                                    Pág {index + 1}
                                                                </div>
                                                            </div>
                                                        ))}

                                                        {/* Botão de Adicionar Mais */}
                                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                                                            <ImageUpload
                                                                bucket="pets"
                                                                onUpload={async (url) => {
                                                                    const currentUrls = selectedPet.vaccine_card_urls || [];
                                                                    const newUrls = [...currentUrls, url];
                                                                    const res = await updatePetVaccineCard(selectedPet.id, newUrls);
                                                                    if (res.success) {
                                                                        setSelectedPet({ ...selectedPet, vaccine_card_urls: newUrls });
                                                                        const input = document.getElementById('vaccine_card_urls_input') as HTMLInputElement;
                                                                        if (input) input.value = JSON.stringify(newUrls);
                                                                        fetchData();
                                                                    } else {
                                                                        alert(res.message);
                                                                    }
                                                                }}
                                                                onRemove={() => { }}
                                                                label=""
                                                                resetAfterUpload={true}
                                                                aspect={3/4}
                                                            />
                                                            <p style={{ textAlign: 'center', fontSize: '0.75rem', color: 'var(--accent)', fontWeight: '600' }}>Adicionar Página</p>
                                                        </div>
                                                    </div>

                                                    {selectedPet.vaccine_card_urls && selectedPet.vaccine_card_urls.length > 0 && (
                                                        <div style={{ textAlign: 'center', borderTop: '1px solid var(--border)', paddingTop: '1rem' }}>
                                                            <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                                                                💡 Clique em uma imagem para ver detalhes ampliado.
                                                            </span>
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Form to add new vaccine */}
                                                <div style={{ marginBottom: '1.5rem', padding: '1rem', background: 'var(--bg-tertiary)', borderRadius: '8px' }}>
                                                    <h4 style={{ margin: '0 0 1rem 0', fontSize: '0.9rem' }}>Adicionar Nova Vacina</h4>
                                                    <form action={async (formData) => {
                                                        const res = await createVaccine(formData)
                                                        if (res.success) {
                                                            alert(res.message)
                                                            getPetVaccines(selectedPet.id).then(setVaccines)
                                                            const form = document.querySelector('#vaccineForm') as HTMLFormElement
                                                            if (form) form.reset()
                                                        } else {
                                                            alert(res.message)
                                                        }
                                                    }} id="vaccineForm" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                                                        <input type="hidden" name="pet_id" value={selectedPet.id} />

                                                        <div style={{ gridColumn: '1 / -1' }}>
                                                            <label style={{ display: 'block', fontSize: '0.8rem', marginBottom: '0.25rem', color: 'var(--text-secondary)' }}>Nome da Vacina</label>
                                                            <input name="name" required className={styles.input} placeholder="Ex: V10, Antirrábica..." />
                                                        </div>
                                                        <div>
                                                            <label style={{ display: 'block', fontSize: '0.8rem', marginBottom: '0.25rem', color: 'var(--text-secondary)' }}>Data Aplicação</label>
                                                            <input name="application_date" type="date" className={styles.input} />
                                                        </div>
                                                        <div>
                                                            <label style={{ display: 'block', fontSize: '0.8rem', marginBottom: '0.25rem', color: 'var(--text-secondary)' }}>Validade *</label>
                                                            <input name="expiry_date" type="date" required className={styles.input} />
                                                        </div>
                                                        <div style={{ gridColumn: '1 / -1' }}>
                                                            <button type="submit" className={styles.submitButton} style={{ width: '100%' }}>Adicionar Vacina</button>
                                                        </div>
                                                    </form>
                                                </div>

                                                {/* List of registered vaccines */}
                                                <h4 style={{ margin: '0 0 0.5rem 0', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>Vacinas Cadastradas</h4>
                                                {isVaccineLoading ? (
                                                    <div>Carregando...</div>
                                                ) : vaccines.length === 0 ? (
                                                    <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>Nenhuma vacina registrada.</p>
                                                ) : (() => {
                                                    // Agrupar doses por nome de vacina (normalizado)
                                                    const groupedByName: { [key: string]: any[] } = {}
                                                    vaccines.forEach(vac => {
                                                        const key = (vac.name || '').trim().toLowerCase()
                                                        if (!groupedByName[key]) groupedByName[key] = []
                                                        groupedByName[key].push(vac)
                                                    })

                                                    const activeVaccines: any[] = []
                                                    const historicalVaccines: any[] = []

                                                    Object.values(groupedByName).forEach(group => {
                                                        // Ordenar da data de validade mais recente para a mais antiga
                                                        group.sort((a, b) => {
                                                            const expA = a.expiry_date ? new Date(a.expiry_date).getTime() : 0
                                                            const expB = b.expiry_date ? new Date(b.expiry_date).getTime() : 0
                                                            if (expB !== expA) return expB - expA
                                                            const appA = a.application_date ? new Date(a.application_date).getTime() : 0
                                                            const appB = b.application_date ? new Date(b.application_date).getTime() : 0
                                                            return appB - appA
                                                        })

                                                        // A primeira é a dose vigente atual
                                                        activeVaccines.push(group[0])
                                                        // As demais são doses anteriores já renovadas
                                                        for (let i = 1; i < group.length; i++) {
                                                            historicalVaccines.push(group[i])
                                                        }
                                                    })

                                                    // Ordenar ativas alfabeticamente
                                                    activeVaccines.sort((a, b) => (a.name || '').localeCompare(b.name || ''))
                                                    // Ordenar historico pelas mais recentes
                                                    historicalVaccines.sort((a, b) => {
                                                        const expA = a.expiry_date ? new Date(a.expiry_date).getTime() : 0
                                                        const expB = b.expiry_date ? new Date(b.expiry_date).getTime() : 0
                                                        return expB - expA
                                                    })

                                                    return (
                                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                                                            {/* Vacinas Vigentes */}
                                                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                                                                {activeVaccines.map(vac => {
                                                                    const expiry = new Date(vac.expiry_date + 'T12:00:00')
                                                                    const isExpired = expiry < new Date()
                                                                    return (
                                                                        <div key={vac.id} style={{ padding: '0.75rem', background: 'var(--bg-secondary)', borderRadius: '6px', borderLeft: `4px solid ${isExpired ? '#EF4444' : '#10B981'}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                                            <div>
                                                                                <div style={{ fontWeight: '600' }}>{vac.name}</div>
                                                                                <div style={{ fontSize: '0.8rem', color: isExpired ? '#EF4444' : 'var(--text-secondary)' }}>
                                                                                    {vac.application_date && <span style={{ color: 'var(--text-secondary)' }}>Aplicado: {new Date(vac.application_date + 'T12:00:00').toLocaleDateString('pt-BR')} • </span>}
                                                                                    Vence: {expiry.toLocaleDateString('pt-BR')} {isExpired && '(VENCIDA)'}
                                                                                    {vac.batch_number && <span style={{ color: 'var(--text-secondary)' }}> • Lote: {vac.batch_number}</span>}
                                                                                </div>
                                                                            </div>
                                                                            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => handleOpenVacUpdateModal(vac)}
                                                                                    style={{ padding: '4px 8px', fontSize: '0.75rem', background: 'var(--primary)', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
                                                                                >
                                                                                    Atualizar
                                                                                </button>
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={async () => {
                                                                                        if (confirm('Excluir esta vacina?')) {
                                                                                            await deleteVaccine(vac.id)
                                                                                            getPetVaccines(selectedPet.id).then(setVaccines)
                                                                                        }
                                                                                    }}
                                                                                    style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '1.2rem', color: '#EF4444', opacity: 0.7 }}
                                                                                >
                                                                                    &times;
                                                                                </button>
                                                                            </div>
                                                                        </div>
                                                                    )
                                                                })}
                                                            </div>

                                                            {/* Historico de Doses Anteriores (Renovadas) */}
                                                            {historicalVaccines.length > 0 && (
                                                                <div style={{ marginTop: '0.5rem', borderTop: '1px dashed var(--border-color, #E2E8F0)', paddingTop: '0.75rem' }}>
                                                                    <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                                                        <span>📜 Histórico de Doses Anteriores (Renovadas)</span>
                                                                    </div>
                                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                                                                        {historicalVaccines.map(vac => (
                                                                            <div key={vac.id} style={{ padding: '0.6rem 0.75rem', background: 'var(--bg-secondary)', borderRadius: '6px', borderLeft: '4px solid #94A3B8', display: 'flex', justifyContent: 'space-between', alignItems: 'center', opacity: 0.9 }}>
                                                                                <div>
                                                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                                                                        <span style={{ fontWeight: '500', fontSize: '0.9rem' }}>{vac.name}</span>
                                                                                        <span style={{ fontSize: '0.7rem', background: '#ECFDF5', color: '#047857', padding: '1px 6px', borderRadius: '4px', border: '1px solid #A7F3D0', fontWeight: 600 }}>
                                                                                            ✓ Renovada
                                                                                        </span>
                                                                                    </div>
                                                                                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                                                                                        {vac.application_date ? (
                                                                                            <span>Aplicada em: {new Date(vac.application_date + 'T12:00:00').toLocaleDateString('pt-BR')}</span>
                                                                                        ) : (
                                                                                            <span>Dose anterior registrada</span>
                                                                                        )}
                                                                                        {vac.batch_number && <span> • Lote: {vac.batch_number}</span>}
                                                                                    </div>
                                                                                </div>
                                                                                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                                                                                    <button
                                                                                        type="button"
                                                                                        title="Remover do histórico"
                                                                                        onClick={async () => {
                                                                                            if (confirm('Excluir este registro histórico de vacina?')) {
                                                                                                await deleteVaccine(vac.id)
                                                                                                getPetVaccines(selectedPet.id).then(setVaccines)
                                                                                            }
                                                                                        }}
                                                                                        style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '1.2rem', color: '#94A3B8' }}
                                                                                    >
                                                                                        &times;
                                                                                    </button>
                                                                                </div>
                                                                            </div>
                                                                        ))}
                                                                    </div>
                                                                </div>
                                                            )}
                                                        </div>
                                                    )
                                                })()}
                                            </>
                                        ) : (
                                            <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>Salve o pet primeiro.</div>
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* 2. Banho e Tosa */}
                            <div className={styles.accordionItem}>
                                <button type="button" onClick={() => toggleAccordion('bathGrooming')} className={styles.accordionHeader}>
                                    <span style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>🚿 Banho e Tosa</span>
                                    <span>{accordions.bathGrooming ? '−' : '+'}</span>
                                </button>
                                {accordions.bathGrooming && (
                                    <div className={styles.accordionContent}>
                                        {selectedPet ? (
                                            <>
                                                <div style={{ display: 'flex', gap: '0.75rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
                                                    <button
                                                        onClick={() => handleOpenBooking('Banho e Tosa')}
                                                        className={styles.submitButton}
                                                        style={{ flex: '1 1 200px' }}>
                                                        + Novo Agendamento de Banho e Tosa
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleOpenServiceReportModal('Banho e Tosa')}
                                                        style={{
                                                            padding: '0.65rem 1.1rem',
                                                            background: 'rgba(43, 75, 111, 0.15)',
                                                            border: '1px solid rgba(43, 75, 111, 0.35)',
                                                            borderRadius: '8px',
                                                            color: 'var(--primary)',
                                                            cursor: 'pointer',
                                                            fontSize: '0.85rem',
                                                            fontWeight: 600,
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            justifyContent: 'center',
                                                            gap: '0.4rem',
                                                            transition: 'all 0.2s'
                                                        }}
                                                    >
                                                        📄 Relatório em PDF
                                                    </button>
                                                </div>

                                                <h4 style={{ marginTop: '1rem', marginBottom: '0.5rem', fontSize: '0.95rem', color: 'var(--text-secondary)' }}>Histórico Recente</h4>
                                                {bathHistory.length === 0 ? (
                                                    <p style={{ fontSize: '0.9rem', color: '#94a3b8' }}>Nenhum agendamento recente.</p>
                                                ) : (
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                                                        {bathHistory.map((appt: any) => (
                                                            <div key={appt.id} style={{ padding: '0.75rem', borderRadius: '6px', background: 'var(--bg-secondary)', borderLeft: `4px solid #3B82F6` }}>
                                                                {appt.package_credit_id && appt.package_usage_index && (() => {
                                                                    const pg = appt.package_credits;
                                                                    const cpData = Array.isArray(pg?.customer_packages) ? pg.customer_packages[0] : pg?.customer_packages;
                                                                    const allCredits = cpData?.package_credits || [];
                                                                    const total = Array.isArray(allCredits) 
                                                                        ? allCredits.reduce((sum: number, c: any) => sum + (c.total_quantity || 0), 0)
                                                                        : (pg?.total_quantity || 0);
                                                                    const idx = total ? Math.min(appt.package_usage_index, total) : appt.package_usage_index;
                                                                    return (
                                                                        <div style={{ fontSize: '0.7rem', color: '#8b5cf6', fontWeight: 600, marginBottom: '2px' }}>
                                                                            Sessão {idx} {total ? ` de ${total}` : ''}
                                                                        </div>
                                                                    );
                                                                })()}
                                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                                                                    <span style={{ fontWeight: 600 }}>{new Date(appt.scheduled_at).toLocaleDateString('pt-BR')}</span>
                                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                                                        <span style={{ fontSize: '0.85rem' }}>
                                                                            {appt.status === 'done' || appt.status === 'completed' ? '✅ Realizado' : appt.status === 'in_progress' ? '🟢 Em Atendimento' : appt.status === 'no_show' ? '❌ Falta' : '📅 Pendente'}
                                                                        </span>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => setEditingHistoryAppointment({ appt, category: 'Banho e Tosa' })}
                                                                            style={{
                                                                                padding: '2px 8px',
                                                                                borderRadius: '4px',
                                                                                border: '1px solid rgba(148, 163, 184, 0.35)',
                                                                                background: 'rgba(255, 255, 255, 0.06)',
                                                                                color: '#e2e8f0',
                                                                                fontSize: '0.75rem',
                                                                                cursor: 'pointer'
                                                                            }}
                                                                        >
                                                                            ✏️ Editar
                                                                        </button>
                                                                    </div>
                                                                </div>
                                                                <div style={{ fontSize: '0.85rem', color: '#64748b' }}>{new Date(appt.scheduled_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} • {appt.services?.name}</div>
                                                                {(appt.actual_check_in || appt.actual_check_out) && (
                                                                    <div style={{ fontSize: '0.78rem', color: '#94a3b8', marginTop: '0.25rem' }}>
                                                                        {appt.actual_check_in && <span>Check-in: {formatDateTimeBR(appt.actual_check_in)}</span>}
                                                                        {appt.actual_check_in && appt.actual_check_out && <span> • </span>}
                                                                        {appt.actual_check_out && <span>Check-out: {formatDateTimeBR(appt.actual_check_out)}</span>}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </>
                                        ) : (
                                            <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>Salve o pet primeiro.</div>
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* 2.1 Pacotes */}
                            <div className={styles.accordionItem}>
                                <button type="button" onClick={() => toggleAccordion('packages')} className={styles.accordionHeader}>
                                    <span style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>🎁 Pacotes de Serviços</span>
                                    <span>{accordions.packages ? '−' : '+'}</span>
                                </button>
                                {accordions.packages && (
                                    <div className={styles.accordionContent}>
                                        {selectedPet ? (
                                            <>
                                                <div className={styles.addPackageSection}>
                                                    <h3 className={styles.sectionTitle}>Contratar Novo Pacote</h3>
                                                    <div className={styles.packageSelection}>
                                                        <select
                                                            className={styles.select}
                                                            value={selectedPackageId}
                                                            onChange={e => {
                                                                const id = e.target.value
                                                                setSelectedPackageId(id)
                                                                if (id) {
                                                                    const pkg = availablePackages.find(p => p.id === id)
                                                                    const isWeeklyOrCreche = pkg?.name?.toLowerCase().includes('semana') || pkg?.name?.toLowerCase().includes('creche')
                                                                    if (isWeeklyOrCreche) {
                                                                        setIsAutoSchedule(true)
                                                                    }
                                                                }
                                                            }}
                                                        >
                                                            <option value="">Selecione um pacote...</option>
                                                            {sortedPackageCategories.map(category => (
                                                                <optgroup key={category} label={`📁 ${category}`}>
                                                                    {groupedPackages[category]?.map((pkg: any) => {
                                                                        const hasNoItems = !pkg.package_items || pkg.package_items.length === 0
                                                                        return (
                                                                            <option key={pkg.id} value={pkg.id} disabled={hasNoItems} style={{ color: hasNoItems ? '#94a3b8' : 'inherit' }}>
                                                                                {pkg.name} - R$ {pkg.total_price.toFixed(2)} {hasNoItems ? '(⚠️ Sem serviços cadastrados)' : ''}
                                                                            </option>
                                                                        )
                                                                    })}
                                                                </optgroup>
                                                            ))}
                                                        </select>
                                                    </div>

                                                    {/* Alerta de pacote sem serviços configurados */}
                                                    {selectedPackageId && (() => {
                                                        const selectedPkg = availablePackages.find(p => p.id === selectedPackageId)
                                                        const hasNoItems = !selectedPkg?.package_items || selectedPkg.package_items.length === 0
                                                        if (hasNoItems) {
                                                            return (
                                                                <div style={{ marginTop: '0.75rem', padding: '0.75rem 1rem', background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.3)', borderRadius: '8px', color: '#f87171', fontSize: '0.85rem' }}>
                                                                    ⚠️ <strong>Atenção:</strong> Este pacote ainda não possui serviços cadastrados em sua composição. Configure os serviços na página <strong>Pacotes</strong> antes de contratá-lo.
                                                                </div>
                                                            )
                                                        }
                                                        return null
                                                    })()}

                                                    {/* Configuração de agendamento automático */}
                                                    {selectedPackageId && (
                                                        <div style={{ marginTop: '1rem', padding: '1.25rem', background: 'rgba(var(--primary-rgb), 0.1)', borderRadius: '12px', border: '1px solid rgba(var(--primary-rgb), 0.2)' }}>
                                                            <label style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', cursor: 'pointer', marginBottom: '1rem', color: 'var(--text-primary)' }}>
                                                                <input
                                                                    type="checkbox"
                                                                    checked={isAutoSchedule}
                                                                    onChange={e => setIsAutoSchedule(e.target.checked)}
                                                                />
                                                                <span style={{ fontWeight: 600, fontSize: '0.95rem' }}>📅 Agendar automaticamente</span>
                                                            </label>
                                                            {isAutoSchedule && (
                                                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                                                                    <div style={{ gridColumn: 'span 2' }}>
                                                                        <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.75rem' }}>Dias da semana</label>
                                                                        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                                                                            {[
                                                                                { label: 'S', value: 1, name: 'Segunda' },
                                                                                { label: 'T', value: 2, name: 'Terça' },
                                                                                { label: 'Q', value: 3, name: 'Quarta' },
                                                                                { label: 'Q', value: 4, name: 'Quinta' },
                                                                                { label: 'S', value: 5, name: 'Sexta' },
                                                                                { label: 'S', value: 6, name: 'Sábado' },
                                                                                { label: 'D', value: 0, name: 'Domingo' }
                                                                            ].map(day => {
                                                                                const isSelected = prefWeekdays.includes(day.value)
                                                                                return (
                                                                                    <button
                                                                                        key={day.value}
                                                                                        type="button"
                                                                                        title={day.name}
                                                                                        onClick={() => {
                                                                                            if (isSelected) {
                                                                                                setPrefWeekdays(prefWeekdays.filter(d => d !== day.value))
                                                                                            } else {
                                                                                                setPrefWeekdays([...prefWeekdays, day.value])
                                                                                            }
                                                                                        }}
                                                                                        style={{
                                                                                            width: '36px',
                                                                                            height: '36px',
                                                                                            borderRadius: '50%',
                                                                                            border: isSelected ? '2px solid var(--primary-color)' : '1px solid var(--border)',
                                                                                            background: isSelected ? 'rgba(var(--primary-rgb), 0.15)' : 'transparent',
                                                                                            color: isSelected ? 'var(--primary-color)' : 'var(--text-secondary)',
                                                                                            fontWeight: isSelected ? '700' : '400',
                                                                                            cursor: 'pointer',
                                                                                            transition: 'all 0.2s ease',
                                                                                            display: 'flex',
                                                                                            alignItems: 'center',
                                                                                            justifyContent: 'center',
                                                                                            fontSize: '0.85rem'
                                                                                        }}
                                                                                    >
                                                                                        {day.label}
                                                                                    </button>
                                                                                )
                                                                            })}
                                                                        </div>
                                                                        {isAutoSchedule && prefWeekdays.length === 0 && (
                                                                            <p style={{ fontSize: '0.75rem', color: '#f87171', marginTop: '0.4rem', fontWeight: 500 }}>
                                                                                ⚠️ Selecione pelo menos 1 dia da semana acima para o agendamento automático.
                                                                            </p>
                                                                        )}
                                                                    </div>
                                                                    <div style={{ gridColumn: 'span 2' }}>
                                                                        <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>Horário padrão</label>
                                                                        <input
                                                                            type="time"
                                                                            value={prefTime}
                                                                            onChange={e => setPrefTime(e.target.value)}
                                                                            className={styles.input}
                                                                            style={{ width: '100%', maxWidth: '150px' }}
                                                                        />
                                                                    </div>
                                                                    <div style={{ gridColumn: 'span 2' }}>
                                                                        <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>Data de início das sessões (opcional)</label>
                                                                        <input
                                                                            type="date"
                                                                            value={scheduleStartDate}
                                                                            onChange={e => {
                                                                                const val = e.target.value
                                                                                setScheduleStartDate(val)
                                                                                setPackagePaymentDueDate(val)
                                                                            }}
                                                                            className={styles.input}
                                                                            style={{ width: '100%', maxWidth: '180px' }}
                                                                        />
                                                                        <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.3rem' }}>
                                                                            Se vazio, começa a partir de hoje. Use para corrigir pacotes contratados com atraso.
                                                                        </p>
                                                                    </div>
                                                                </div>
                                                            )}
                                                             {!isAutoSchedule && (
                                                                <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '0.5rem 0 0 0' }}>
                                                                    As sessões serão criadas como disponíveis para agendamento manual.
                                                                </p>
                                                            )}

                                                            {/* Previsão de Pagamento / Vencimento */}
                                                            <div style={{ marginTop: '0.85rem', paddingTop: '0.85rem', borderTop: '1px solid rgba(var(--primary-rgb), 0.15)' }}>
                                                                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.4rem' }}>
                                                                    📅 Previsão de Pagamento / Vencimento
                                                                </label>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                                                                    <input
                                                                        type="date"
                                                                        value={packagePaymentDueDate}
                                                                        onChange={e => setPackagePaymentDueDate(e.target.value)}
                                                                        className={styles.input}
                                                                        style={{ width: '100%', maxWidth: '180px' }}
                                                                    />
                                                                    <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                                                                        Data considerada no Contas a Receber (previsão futura vs pendência vencida).
                                                                    </span>
                                                                </div>
                                                            </div>

                                                            <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid rgba(var(--primary-rgb), 0.2)' }}>
                                                                <label style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', cursor: 'pointer', marginBottom: hasTaxiPackage ? '0.75rem' : '0', color: 'var(--text-primary)' }}>
                                                                    <input
                                                                        type="checkbox"
                                                                        checked={hasTaxiPackage}
                                                                        onChange={e => setHasTaxiPackage(e.target.checked)}
                                                                    />
                                                                    <span style={{ fontWeight: 600, fontSize: '0.95rem' }}>🚗 Incluir Taxi Dog no Pacote?</span>
                                                                </label>
                                                                
                                                                {hasTaxiPackage && (
                                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', background: 'rgba(255,255,255,0.05)', padding: '0.75rem', borderRadius: '8px' }}>
                                                                        <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Taxa Total de Transporte (R$):</label>
                                                                        <input
                                                                            type="number"
                                                                            step="0.01"
                                                                            value={taxiFeePackage}
                                                                            onChange={e => setTaxiFeePackage(parseFloat(e.target.value) || 0)}
                                                                            className={styles.input}
                                                                            style={{ width: '100px', padding: '0.4rem' }}
                                                                        />
                                                                    </div>
                                                                )}
                                                            </div>

                                                            {/* Desconto no Pacote */}
                                                            <div style={{ marginTop: '1rem', paddingTop: '1rem', borderTop: '1px solid rgba(var(--primary-rgb), 0.2)' }}>
                                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                                                                    <span style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-primary)' }}>🏷️ Desconto no Pacote (opcional)</span>
                                                                    <div style={{ display: 'flex', background: 'var(--bg-tertiary)', borderRadius: '6px', padding: '2px', border: '1px solid var(--border)' }}>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => setPackageDiscountType('percent')}
                                                                            style={{
                                                                                padding: '3px 8px', fontSize: '0.75rem', borderRadius: '4px', border: 'none', cursor: 'pointer',
                                                                                background: packageDiscountType === 'percent' ? 'var(--primary)' : 'transparent',
                                                                                color: 'white', fontWeight: packageDiscountType === 'percent' ? 600 : 400
                                                                            }}
                                                                        >%</button>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => setPackageDiscountType('fixed')}
                                                                            style={{
                                                                                padding: '3px 8px', fontSize: '0.75rem', borderRadius: '4px', border: 'none', cursor: 'pointer',
                                                                                background: packageDiscountType === 'fixed' ? 'var(--primary)' : 'transparent',
                                                                                color: 'white', fontWeight: packageDiscountType === 'fixed' ? 600 : 400
                                                                            }}
                                                                        >R$</button>
                                                                    </div>
                                                                </div>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                                                                    <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                                                                        {packageDiscountType === 'fixed' && <span style={{ position: 'absolute', left: '8px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>R$</span>}
                                                                        <input
                                                                            type="number"
                                                                            min="0"
                                                                            step={packageDiscountType === 'percent' ? '1' : '0.01'}
                                                                            value={packageDiscountValue || ''}
                                                                            placeholder="0"
                                                                            onChange={e => setPackageDiscountValue(parseFloat(e.target.value) || 0)}
                                                                            className={styles.input}
                                                                            style={{ width: '110px', padding: `6px 8px 6px ${packageDiscountType === 'fixed' ? '26px' : '8px'}` }}
                                                                        />
                                                                        {packageDiscountType === 'percent' && <span style={{ marginLeft: '4px', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>%</span>}
                                                                    </div>
                                                                    {packageDiscountValue > 0 && (() => {
                                                                        const pkg = availablePackages.find(p => p.id === selectedPackageId)
                                                                        if (!pkg) return null
                                                                        const base = pkg.total_price + (hasTaxiPackage ? taxiFeePackage : 0)
                                                                        const disc = packageDiscountType === 'percent' 
                                                                            ? (base * Math.min(100, packageDiscountValue)) / 100 
                                                                            : Math.min(base, packageDiscountValue)
                                                                        const discountedTotal = Math.max(0, base - disc)
                                                                        return (
                                                                            <span style={{ fontSize: '0.85rem', color: '#10b981', fontWeight: 600 }}>
                                                                                ✓ Total com desconto: R$ {discountedTotal.toFixed(2)}
                                                                            </span>
                                                                        )
                                                                    })()}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    )}

                                                    {(() => {
                                                        const selPkg = availablePackages.find(p => p.id === selectedPackageId)
                                                        const hasNoItems = selectedPackageId && (!selPkg?.package_items || selPkg.package_items.length === 0)
                                                        return (
                                                            <button
                                                                type="button"
                                                                className={styles.submitButton}
                                                                style={{ marginTop: '0.75rem', width: '100%', opacity: hasNoItems ? 0.6 : 1 }}
                                                                disabled={!selectedPackageId || isSelling || Boolean(hasNoItems)}
                                                                onClick={handleSellPackage}
                                                            >
                                                                {isSelling ? 'Processando...' : hasNoItems ? '⚠️ Pacote sem serviços cadastrados' : '🎁 Contratar Pacote'}
                                                            </button>
                                                        )
                                                    })()}
                                                </div>

                                                <h3 className={styles.sectionTitle} style={{ borderBottom: '1px solid var(--border)', paddingBottom: '0.5rem', marginTop: '1rem' }}>Pacotes Ativos & Sessões</h3>

                                                {petPackages.length === 0 ? (
                                                    <div className={styles.emptyState}>Nenhum pacote ativo para este pet.</div>
                                                ) : (
                                                    <div className={styles.packagesContainer} style={{ marginTop: '0' }}>
                                                        {Object.values(petPackages.reduce((acc: any, curr: any) => {
                                                            if (!acc[curr.customer_package_id]) {
                                                                acc[curr.customer_package_id] = {
                                                                    id: curr.customer_package_id,
                                                                    name: curr.package_name,
                                                                    expires_at: curr.expires_at,
                                                                    is_expired: curr.is_expired,
                                                                    calculated_price: curr.calculated_price ?? 0,
                                                                    total_paid: curr.total_paid ?? 0,
                                                                    original_price: curr.original_price ?? null,
                                                                    discount_percent: curr.discount_percent ?? 0,
                                                                    payment_status: curr.payment_status,
                                                                    payment_method: curr.payment_method,
                                                                    has_taxi: curr.has_taxi,
                                                                    taxi_fee: curr.taxi_fee,
                                                                    auto_renew: curr.auto_renew,
                                                                    purchased_at: curr.purchased_at,
                                                                    paid_at: curr.paid_at,
                                                                    reference_month: curr.reference_month || null,
                                                                    period_label: curr.period_label || null,
                                                                    services: [],
                                                                    package_extras: [],
                                                                    total_extras_fee: 0,
                                                                    has_pending_extras: false
                                                                };
                                                            }
                                                            acc[curr.customer_package_id].services.push(curr);

                                                            // Agregar extras do pacote
                                                            if (curr.package_extras && Array.isArray(curr.package_extras)) {
                                                                curr.package_extras.forEach((ext: any) => {
                                                                    const alreadyExists = acc[curr.customer_package_id].package_extras.some(
                                                                        (e: any) => e.appointmentId === ext.appointmentId && e.name === ext.name
                                                                    );
                                                                    if (!alreadyExists) {
                                                                        acc[curr.customer_package_id].package_extras.push(ext);
                                                                    }
                                                                });
                                                            }
                                                            if (curr.total_extras_fee) {
                                                                acc[curr.customer_package_id].total_extras_fee = Math.max(
                                                                    acc[curr.customer_package_id].total_extras_fee,
                                                                    Number(curr.total_extras_fee || 0)
                                                                );
                                                            }
                                                            if (curr.has_pending_extras) {
                                                                acc[curr.customer_package_id].has_pending_extras = true;
                                                            }
                                                            return acc;
                                                        }, {})).map((pkgGroup: any, index: number) => {
                                                            const cpId = pkgGroup.id
                                                            const slots = [...(petSlots[cpId] || [])].sort((a, b) => {
                                                                const dateA = new Date(a.slot_date + 'T12:00:00').getTime();
                                                                const dateB = new Date(b.slot_date + 'T12:00:00').getTime();
                                                                return dateB - dateA; // Descendente por padrão no histórico
                                                            })
                                                            const isExpanded = expandedSlotPackage === cpId

                                                            // Priorizar o mês de referência computado (a partir de period_label ou da 1ª aula/sessão)
                                                            let referenceMonth = pkgGroup.reference_month;
                                                            if (!referenceMonth) {
                                                                const fallbackDate = pkgGroup.purchased_at || pkgGroup.expires_at || new Date().toISOString();
                                                                referenceMonth = new Date(fallbackDate).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
                                                                if (referenceMonth) {
                                                                    referenceMonth = referenceMonth.charAt(0).toUpperCase() + referenceMonth.slice(1);
                                                                }
                                                            }

                                                            return (
                                                                <div key={`${cpId}-${index}`} className={styles.packageCard} style={{ flexDirection: 'column', alignItems: 'stretch', backgroundColor: pkgGroup.is_expired ? 'rgba(255,0,0,0.05)' : 'var(--bg-secondary)', opacity: pkgGroup.is_expired ? 0.7 : 1 }}>
                                                                    <div className={styles.packageHeader} style={{ flexWrap: 'nowrap' }}>
                                                                        <div className={styles.packageInfo} style={{ flex: 1 }}>
                                                                            <h4 style={{ fontSize: '1.05rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                                                                                <span>📦 {pkgGroup.name}</span>
                                                                                {referenceMonth && (
                                                                                    <span style={{ fontSize: '0.85rem', color: 'var(--primary)', fontWeight: 'normal' }}>
                                                                                        ({referenceMonth})
                                                                                    </span>
                                                                                )}
                                                                                <button
                                                                                    type="button"
                                                                                    onClick={() => handleEditReferenceMonth(cpId, referenceMonth)}
                                                                                    style={{
                                                                                        background: 'none',
                                                                                        border: 'none',
                                                                                        cursor: 'pointer',
                                                                                        padding: '2px 4px',
                                                                                        fontSize: '0.8rem',
                                                                                        opacity: 0.65,
                                                                                        display: 'inline-flex',
                                                                                        alignItems: 'center'
                                                                                    }}
                                                                                    title="Editar mês de referência do pacote"
                                                                                    onMouseOver={(e) => (e.currentTarget.style.opacity = '1')}
                                                                                    onMouseOut={(e) => (e.currentTarget.style.opacity = '0.65')}
                                                                                >
                                                                                    ✏️
                                                                                </button>
                                                                            </h4>
                                                                            <div className={styles.packageDate} style={{ marginTop: '0.35rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                                                                                <span>Contratado: {pkgGroup.purchased_at ? new Date(pkgGroup.purchased_at).toLocaleDateString('pt-BR') : '-'}</span>
                                                                                <span>•</span>
                                                                                <span>Validade: {pkgGroup.expires_at ? new Date(pkgGroup.expires_at).toLocaleDateString('pt-BR') : 'Indeterminada'}</span>
                                                                                {pkgGroup.payment_status === 'paid' && pkgGroup.paid_at && (
                                                                                    <>
                                                                                        <span>•</span>
                                                                                        <span style={{ color: '#10b981', fontWeight: 600 }}>Pago em: {new Date(pkgGroup.paid_at).toLocaleDateString('pt-BR')}</span>
                                                                                    </>
                                                                                )}
                                                                            </div>
                                                                            <div style={{ marginTop: '0.75rem' }}>
                                                                                <button 
                                                                                    type="button"
                                                                                    onClick={() => handleManualRenew(cpId)}
                                                                                    style={{ 
                                                                                        display: 'flex', 
                                                                                        alignItems: 'center', 
                                                                                        justifyContent: 'center', 
                                                                                        gap: '0.5rem', 
                                                                                        fontSize: '0.9rem', 
                                                                                        fontWeight: 700, 
                                                                                        padding: '0.75rem 1.25rem', 
                                                                                        borderRadius: '8px', 
                                                                                        border: 'none', 
                                                                                        background: 'linear-gradient(135deg, var(--primary) 0%, #E8826A 100%)', 
                                                                                        boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.2), 0 2px 4px -1px rgba(0, 0, 0, 0.1)', 
                                                                                        cursor: 'pointer', 
                                                                                        color: 'white',
                                                                                        width: '100%',
                                                                                        textTransform: 'uppercase',
                                                                                        letterSpacing: '0.5px'
                                                                                    }}
                                                                                >
                                                                                    🔄 Renovar Pacote
                                                                                </button>
                                                                            </div>
                                                                        </div>
                                                                        <PackagePaymentControls
                                                                            customerPackageId={cpId}
                                                                            calculatedPrice={pkgGroup.calculated_price}
                                                                            totalPaid={pkgGroup.total_paid}
                                                                            originalPrice={pkgGroup.original_price}
                                                                            discountPercent={pkgGroup.discount_percent}
                                                                            paymentStatus={pkgGroup.payment_status || 'pending'}
                                                                            paymentMethod={pkgGroup.payment_method || 'other'}
                                                                            hasTaxi={pkgGroup.has_taxi}
                                                                            taxiFee={pkgGroup.taxi_fee}
                                                                            onUpdate={fetchPetPackageSummary}
                                                                            compact={true}
                                                                            paidAt={pkgGroup.paid_at}
                                                                            purchasedAt={pkgGroup.purchased_at}
                                                                        />
                                                                    </div>

                                                                    <div style={{ padding: '0.75rem', background: 'var(--bg-primary)', borderRadius: '6px', marginTop: '0.75rem', border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                                                                        {pkgGroup.services.map((srv: any, sIdx: number) => {
                                                                            const realRemaining = (srv.total_qty || 0) - (srv.used_qty || 0);
                                                                            return (
                                                                                <div key={sIdx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: sIdx < pkgGroup.services.length - 1 ? '0.5rem' : '0', borderBottom: sIdx < pkgGroup.services.length - 1 ? '1px solid var(--border)' : 'none' }}>
                                                                                    <span style={{ fontWeight: 600, fontSize: '0.85rem' }}>{srv.service_name}</span>
                                                                                    <div style={{ textAlign: 'right', fontSize: '0.8rem' }}>
                                                                                        <span style={{ color: realRemaining > 0 ? 'var(--primary)' : 'var(--text-secondary)', fontWeight: 'bold' }}>{realRemaining}</span> restantes de {(srv.total_qty || 0)}
                                                                                    </div>
                                                                                </div>
                                                                            );
                                                                        })}
                                                                    </div>

                                                                    {/* Bloco de Extras Adicionados nas Sessões deste Pacote */}
                                                                    {pkgGroup.package_extras && pkgGroup.package_extras.length > 0 && (
                                                                        <div style={{
                                                                            padding: '0.75rem',
                                                                            background: 'rgba(232, 130, 106, 0.08)',
                                                                            borderRadius: '8px',
                                                                            marginTop: '0.75rem',
                                                                            border: '1px solid rgba(232, 130, 106, 0.3)'
                                                                        }}>
                                                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                                                                                <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#E8826A', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                                                                                    ✨ Extras Adicionados nas Sessões (Total: R$ {pkgGroup.total_extras_fee.toFixed(2)})
                                                                                </span>
                                                                                {pkgGroup.has_pending_extras ? (
                                                                                    <span style={{ fontSize: '0.7rem', padding: '2px 8px', borderRadius: '4px', background: 'rgba(239, 68, 68, 0.15)', color: '#EF4444', fontWeight: 600 }}>
                                                                                        ⏳ Extras Pendentes
                                                                                    </span>
                                                                                ) : (
                                                                                    <span style={{ fontSize: '0.7rem', padding: '2px 8px', borderRadius: '4px', background: 'rgba(16, 185, 129, 0.15)', color: '#10B981', fontWeight: 600 }}>
                                                                                        ✅ Extras Pagos
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                                                                                {pkgGroup.package_extras.map((ext: any, extIdx: number) => (
                                                                                    <span
                                                                                        key={extIdx}
                                                                                        style={{
                                                                                            fontSize: '0.75rem',
                                                                                            padding: '3px 8px',
                                                                                            borderRadius: '6px',
                                                                                            background: 'var(--bg-primary)',
                                                                                            border: '1px solid var(--border)',
                                                                                            color: 'var(--text-primary)',
                                                                                            display: 'inline-flex',
                                                                                            alignItems: 'center',
                                                                                            gap: '0.35rem'
                                                                                        }}
                                                                                    >
                                                                                        <span style={{ color: '#E8826A' }}>➕</span>
                                                                                        <strong>{ext.name}</strong>: R$ {ext.price.toFixed(2)}
                                                                                        {ext.sessionDate && (
                                                                                            <span style={{ color: 'var(--text-secondary)', fontSize: '0.7rem' }}>
                                                                                                ({new Date(ext.sessionDate + 'T12:00:00').toLocaleDateString('pt-BR')})
                                                                                            </span>
                                                                                        )}
                                                                                        <span style={{
                                                                                            fontSize: '0.65rem',
                                                                                            fontWeight: 600,
                                                                                            color: ext.paymentStatus === 'paid' ? '#10B981' : '#EF4444',
                                                                                            marginLeft: '2px'
                                                                                        }}>
                                                                                            {ext.paymentStatus === 'paid' ? '• Pago' : '• Pendente'}
                                                                                        </span>
                                                                                    </span>
                                                                                ))}
                                                                            </div>
                                                                        </div>
                                                                    )}

                                                                    {/* Resumo Financeiro Consolidado (Pacote + Táxi + Extras) */}
                                                                    {(() => {
                                                                        const hasTaxi = !!pkgGroup.has_taxi;
                                                                        const taxiFee = Number(pkgGroup.taxi_fee || 0);
                                                                        const rawPrice = Number(pkgGroup.total_paid ?? pkgGroup.calculated_price ?? 0);
                                                                        let basePrice = rawPrice;
                                                                        if (hasTaxi && taxiFee > 0 && rawPrice >= taxiFee) {
                                                                            basePrice = rawPrice - taxiFee;
                                                                        }
                                                                        const pkgSubtotal = basePrice + (hasTaxi ? taxiFee : 0);
                                                                        const extrasTotal = Number(pkgGroup.total_extras_fee || 0);
                                                                        const grandTotal = pkgSubtotal + extrasTotal;

                                                                        return (
                                                                            <div style={{
                                                                                display: 'flex',
                                                                                alignItems: 'center',
                                                                                justifyContent: 'space-between',
                                                                                padding: '0.65rem 0.85rem',
                                                                                background: 'rgba(43, 75, 111, 0.05)',
                                                                                borderRadius: '8px',
                                                                                marginTop: '0.75rem',
                                                                                border: '1px solid rgba(43, 75, 111, 0.15)',
                                                                                flexWrap: 'wrap',
                                                                                gap: '0.5rem',
                                                                                fontSize: '0.82rem'
                                                                            }}>
                                                                                <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
                                                                                    <span><strong>Pacote:</strong> R$ {basePrice.toFixed(2)}</span>
                                                                                    {hasTaxi && taxiFee > 0 && (
                                                                                        <span style={{ color: 'var(--primary)', fontWeight: 600 }}>• 🚕 Táxi Dog: R$ {taxiFee.toFixed(2)}</span>
                                                                                    )}
                                                                                    {extrasTotal > 0 && (
                                                                                        <span style={{ color: '#E8826A', fontWeight: 600 }}>• ✨ Extras: R$ {extrasTotal.toFixed(2)}</span>
                                                                                    )}
                                                                                </div>
                                                                                <div>
                                                                                    <span style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: '0.9rem' }}>
                                                                                        Total Geral: <span style={{ color: 'var(--primary)' }}>R$ {grandTotal.toFixed(2)}</span>
                                                                                    </span>
                                                                                </div>
                                                                            </div>
                                                                        );
                                                                    })()}

                                                                    {/* Botões de Ação do Pacote */}
                                                                    <div style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem', borderTop: '1px solid var(--border)', paddingTop: '0.75rem', flexWrap: 'wrap' }}>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => handleDeleteCustomerPackage(cpId)}
                                                                            style={{ 
                                                                                flex: '1 1 110px', 
                                                                                padding: '0.5rem 0.75rem', 
                                                                                background: 'rgba(239,68,68,0.08)', 
                                                                                border: '1px solid rgba(239,68,68,0.2)', 
                                                                                borderRadius: '8px', 
                                                                                color: '#EF4444', 
                                                                                cursor: 'pointer', 
                                                                                fontSize: '0.85rem', 
                                                                                fontWeight: 600,
                                                                                display: 'flex', 
                                                                                alignItems: 'center', 
                                                                                justifyContent: 'center',
                                                                                gap: '0.4rem',
                                                                                transition: 'all 0.2s ease'
                                                                            }}
                                                                            onMouseOver={(e) => e.currentTarget.style.background = 'rgba(239,68,68,0.15)'}
                                                                            onMouseOut={(e) => e.currentTarget.style.background = 'rgba(239,68,68,0.08)'}
                                                                        >
                                                                            🗑️ Excluir
                                                                        </button>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => handleExportPackagePdf(pkgGroup)}
                                                                            style={{
                                                                                flex: '1 1 130px',
                                                                                padding: '0.5rem 0.75rem',
                                                                                background: 'rgba(43, 75, 111, 0.12)',
                                                                                border: '1px solid rgba(43, 75, 111, 0.3)',
                                                                                borderRadius: '8px',
                                                                                color: 'var(--primary)',
                                                                                cursor: 'pointer',
                                                                                fontSize: '0.85rem',
                                                                                fontWeight: 600,
                                                                                display: 'flex',
                                                                                alignItems: 'center',
                                                                                justifyContent: 'center',
                                                                                gap: '0.4rem',
                                                                                transition: 'all 0.2s ease'
                                                                            }}
                                                                            onMouseOver={(e) => e.currentTarget.style.background = 'rgba(43, 75, 111, 0.25)'}
                                                                            onMouseOut={(e) => e.currentTarget.style.background = 'rgba(43, 75, 111, 0.12)'}
                                                                            title="Exportar relatório e extrato de sessões em PDF"
                                                                        >
                                                                            📄 Relatório PDF
                                                                        </button>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => {
                                                                                if (!isExpanded) {
                                                                                    setExpandedSlotPackage(cpId)
                                                                                    fetchSlotsForPackage(cpId)
                                                                                } else {
                                                                                    setExpandedSlotPackage(null)
                                                                                }
                                                                            }}
                                                                            style={{ flex: '2 1 170px', padding: '0.5rem 0.75rem', background: 'rgba(255,255,255,0.05)', border: '1px solid var(--border)', borderRadius: '8px', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '0.85rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                                                                        >
                                                                            <span>📋 Ver sessões / histórico</span>
                                                                            <span>{isExpanded ? '−' : '+'}</span>
                                                                        </button>
                                                                    </div>


                                                                    {isExpanded && (
                                                                        <div style={{ marginTop: '0.75rem' }}>
                                                                            {slots.length === 0 ? (
                                                                                <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', textAlign: 'center', padding: '1rem' }}>
                                                                                    Nenhuma sessão encontrada. Se o pacote tem agendamento automático, as sessões devem aparecer aqui.
                                                                                </p>
                                                                            ) : (
                                                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                                                                                    {(() => {
                                                                                        // Calcular os índices cronológicos reais antes de renderizar
                                                                                        // Ordenamos por data ASC para descobrir o índice 1, 2, 3...
                                                                                        const chronologicalSlots = [...slots].sort((a, b) => 
                                                                                            new Date(a.slot_date + 'T12:00:00').getTime() - new Date(b.slot_date + 'T12:00:00').getTime()
                                                                                        );
                                                                                        const indexMap = new Map();
                                                                                        chronologicalSlots.forEach((s, i) => indexMap.set(s.id, i + 1));
                                                                                        
                                                                                        return slots.map((slot: any) => {
                                                                                            const sessionIdx = indexMap.get(slot.id);
                                                                                            // Soma todos os créditos do pacote para obter o total real
                                                                                            const totalInPkg = pkgGroup.services.reduce((sum: number, srv: any) => sum + (srv.total_qty || 0), 0) || pkgGroup.services[0]?.total_qty || 0;
                                                                                            const isUnbooked = !slot.appointment_id && slot.status === 'pending';
                                                                                            const statusMap: Record<string, { icon: string, label: string, color: string }> = {
                                                                                                done: { icon: '✅', label: 'Realizado', color: '#10B981' },
                                                                                                scheduled: { icon: '🕐', label: 'Agendado', color: '#3B82F6' },
                                                                                                pending: isUnbooked
                                                                                                    ? { icon: '⏳', label: 'Não agendado (avulso)', color: '#F59E0B' }
                                                                                                    : { icon: '📅', label: 'Pendente', color: '#F59E0B' },
                                                                                                skipped: { icon: '⏭️', label: 'Pulado', color: '#6B7280' },
                                                                                                rescheduled: { icon: '🔄', label: 'Reagendado', color: '#8B5CF6' },
                                                                                                no_show: { icon: '❌', label: 'Falta', color: '#EF4444' },
                                                                                            }
                                                                                            const s = statusMap[slot.status] || statusMap.pending
                                                                                            return (
                                                                                                <div key={slot.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.6rem 0.75rem', background: slot.status === 'no_show' ? 'rgba(239, 68, 68, 0.05)' : 'var(--bg-primary)', borderRadius: '6px', borderLeft: `3px solid ${s.color}` }}>
                                                                                                    <div style={{ flex: 1, marginRight: '0.5rem' }}>
                                                                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                                                                                            <span>{s.icon}</span>
                                                                                                            <span style={{ fontWeight: 600, fontSize: '0.85rem' }}>{slot.services?.name} <span style={{ fontWeight: 'normal', color: 'var(--text-tertiary)', fontSize: '0.75rem' }}>({sessionIdx} de {totalInPkg})</span></span>
                                                                                                            <span style={{ fontSize: '0.75rem', color: s.color }}>{s.label}</span>
                                                                                                        </div>
                                                                                                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                                                                                                            {isUnbooked ? (
                                                                                                                <span style={{ color: '#F59E0B', fontStyle: 'italic' }}>Aguardando agendamento na agenda</span>
                                                                                                            ) : (
                                                                                                                <>
                                                                                                                    {slot.slot_date ? new Date(slot.slot_date + 'T12:00:00').toLocaleDateString('pt-BR') : '—'}
                                                                                                                    {slot.slot_time ? ` às ${slot.slot_time}` : ''}
                                                                                                                    {slot.period_label ? ` · ${slot.period_label}` : ''}
                                                                                                                </>
                                                                                                            )}
                                                                                                        </div>

                                                                                                        {/* Exibição dos Extras da Sessão (se houver) */}
                                                                                                        {(slot.has_extras || (slot.extras && slot.extras.length > 0) || (slot.extras_fee && slot.extras_fee > 0)) && (
                                                                                                            <div style={{ marginTop: '0.4rem', padding: '0.35rem 0.6rem', background: 'rgba(232, 130, 106, 0.08)', borderRadius: '6px', border: '1px dashed rgba(232, 130, 106, 0.3)' }}>
                                                                                                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', marginBottom: '0.2rem' }}>
                                                                                                                    <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#E8826A' }}>
                                                                                                                        ✨ Extras da Sessão:
                                                                                                                    </span>
                                                                                                                    {slot.appt_payment_status === 'paid' ? (
                                                                                                                        <span style={{ fontSize: '0.65rem', padding: '1px 6px', borderRadius: '4px', background: 'rgba(16, 185, 129, 0.15)', color: '#10B981', fontWeight: 600 }}>
                                                                                                                            ✅ Pago {slot.appt_payment_method ? `via ${slot.appt_payment_method}` : ''}
                                                                                                                        </span>
                                                                                                                    ) : (
                                                                                                                        <span style={{ fontSize: '0.65rem', padding: '1px 6px', borderRadius: '4px', background: 'rgba(239, 68, 68, 0.15)', color: '#EF4444', fontWeight: 600 }}>
                                                                                                                            ⏳ Pendente
                                                                                                                        </span>
                                                                                                                    )}
                                                                                                                </div>
                                                                                                                <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                                                                                                                    {slot.extras && slot.extras.length > 0 ? (
                                                                                                                        slot.extras.map((ext: any, eIdx: number) => (
                                                                                                                            <span key={eIdx} style={{ fontSize: '0.75rem', color: 'var(--text-primary)' }}>
                                                                                                                                ➕ <strong>{ext.name}</strong> (R$ {Number(ext.price || 0).toFixed(2)})
                                                                                                                            </span>
                                                                                                                        ))
                                                                                                                    ) : (
                                                                                                                        <span style={{ fontSize: '0.75rem', color: 'var(--text-primary)' }}>
                                                                                                                            ➕ Total: R$ {Number(slot.extras_fee || 0).toFixed(2)}
                                                                                                                        </span>
                                                                                                                    )}
                                                                                                                </div>
                                                                                                            </div>
                                                                                                        )}
                                                                                                    </div>

                                                                                                    <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                                                                                                        {/* Botão para pagar ou desfazer pagamento de extras */}
                                                                                                        {slot.appointment_id && (slot.has_extras || slot.extras_fee > 0) && (
                                                                                                            slot.appt_payment_status !== 'paid' ? (
                                                                                                                <button
                                                                                                                    type="button"
                                                                                                                    onClick={async () => {
                                                                                                                        const method = prompt('Informe a forma de pagamento dos extras (pix, credit, debit, cash):', 'pix')
                                                                                                                        if (!method) return
                                                                                                                        const { updatePaymentStatus } = await import('@/app/actions/appointment')
                                                                                                                        const res = await updatePaymentStatus(slot.appointment_id, 'paid', method)
                                                                                                                        if (res.success) {
                                                                                                                            alert('Extras marcados como pagos!')
                                                                                                                            fetchSlotsForPackage(cpId)
                                                                                                                            fetchPetPackageSummary()
                                                                                                                        } else {
                                                                                                                            alert(res.message)
                                                                                                                        }
                                                                                                                    }}
                                                                                                                    style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem', borderRadius: '4px', border: 'none', background: 'rgba(16, 185, 129, 0.15)', color: '#10B981', cursor: 'pointer', fontWeight: 600 }}
                                                                                                                    title="Registrar pagamento dos extras"
                                                                                                                >
                                                                                                                    💰 Pagar Extra
                                                                                                                </button>
                                                                                                            ) : (
                                                                                                                <button
                                                                                                                    type="button"
                                                                                                                    onClick={async () => {
                                                                                                                        if (!confirm('Deseja desfazer o pagamento dos extras desta sessão?')) return
                                                                                                                        const { updatePaymentStatus } = await import('@/app/actions/appointment')
                                                                                                                        const res = await updatePaymentStatus(slot.appointment_id, 'pending')
                                                                                                                        if (res.success) {
                                                                                                                            fetchSlotsForPackage(cpId)
                                                                                                                            fetchPetPackageSummary()
                                                                                                                        } else {
                                                                                                                            alert(res.message)
                                                                                                                        }
                                                                                                                    }}
                                                                                                                    style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem', borderRadius: '4px', border: 'none', background: 'rgba(255, 255, 255, 0.05)', color: 'var(--text-secondary)', cursor: 'pointer' }}
                                                                                                                    title="Desfazer pagamento dos extras"
                                                                                                                >
                                                                                                                    ↺ Desfazer Extra
                                                                                                                </button>
                                                                                                            )
                                                                                                        )}

                                                                                                        {(slot.status === 'pending' || slot.status === 'skipped' || slot.status === 'scheduled') && (
                                                                                                            <button
                                                                                                                type="button"
                                                                                                                onClick={() => {
                                                                                                                    setReschedulingSlot({ ...slot, customer_package_id: cpId })
                                                                                                                    setSlotNewDate(slot.slot_date || '')
                                                                                                                    setSlotNewTime(slot.slot_time || '09:00')
                                                                                                                }}
                                                                                                                style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem', borderRadius: '4px', border: 'none', background: 'rgba(139,92,246,0.2)', color: '#8B5CF6', cursor: 'pointer' }}
                                                                                                            >
                                                                                                                Reagendar
                                                                                                            </button>
                                                                                                        )}
                                                                                                        {slot.status === 'no_show' && slot.appointment_id && (
                                                                                                            <button
                                                                                                                type="button"
                                                                                                                onClick={() => handleUndoNoShow(slot.appointment_id)}
                                                                                                                style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem', borderRadius: '4px', border: '1px solid #8B5CF6', background: 'transparent', color: '#8B5CF6', cursor: 'pointer' }}
                                                                                                            >
                                                                                                                Desfazer Falta
                                                                                                            </button>
                                                                                                        )}
                                                                                                    </div>
                                                                                                </div>
                                                                                            )
                                                                                        })
                                                                                    })()}
                                                                                </div>
                                                                            )}
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            )
                                                        })}
                                                    </div>
                                                )}

                                                {/* Modal de reagendamento */}
                                                {reschedulingSlot && (
                                                    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(8px)' }} onClick={() => setReschedulingSlot(null)}>
                                                        <div style={{ background: 'var(--bg-tertiary)', borderRadius: '16px', padding: '1.5rem', width: '90%', maxWidth: '380px', border: '1px solid var(--border)', boxShadow: 'var(--shadow-xl)' }} onClick={e => e.stopPropagation()}>
                                                            <h3 style={{ margin: '0 0 1rem', color: 'var(--text-primary)', fontSize: '1.25rem' }}>🔄 Reagendar Sessão</h3>
                                                            <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem', marginBottom: '1rem' }}>{reschedulingSlot.services?.name}</p>
                                                            <label style={{ display: 'block', color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '0.25rem' }}>Nova data</label>
                                                            <input type="date" value={slotNewDate} onChange={e => setSlotNewDate(e.target.value)} className={styles.input} style={{ marginBottom: '0.75rem' }} />
                                                            <label style={{ display: 'block', color: 'var(--text-secondary)', fontSize: '0.85rem', marginBottom: '0.25rem' }}>Horário</label>
                                                            <input type="time" value={slotNewTime} onChange={e => setSlotNewTime(e.target.value)} className={styles.input} style={{ marginBottom: '1.25rem' }} />
                                                            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
                                                                <button type="button" onClick={() => setReschedulingSlot(null)} className={styles.cancelBtn}>Cancelar</button>
                                                                <button type="button" onClick={handleRescheduleSlot} className={styles.submitButton}>Confirmar</button>
                                                            </div>
                                                        </div>
                                                    </div>
                                                )}
                                            </>
                                        ) : (
                                            <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>Salve o pet primeiro para gerenciar pacotes.</div>
                                        )}
                                    </div>
                                )}
                            </div>
                            {/* 3. Creche */}
                            <div className={styles.accordionItem}>
                                <button type="button" onClick={() => toggleAccordion('creche')} className={styles.accordionHeader}>
                                    <span style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>🎾 Agendar Creche</span>
                                    <span>{accordions.creche ? '−' : '+'}</span>
                                </button>
                                {accordions.creche && (
                                    <div className={styles.accordionContent}>
                                        {selectedPet ? (
                                            <>
                                                <div style={{ marginBottom: '1rem' }}>
                                                    {!petAssessment && (
                                                        <div style={{ padding: '0.75rem', background: '#FEF3C7', border: '1px solid #F59E0B', borderRadius: '8px', marginBottom: '1rem', color: '#92400E', fontSize: '0.85rem' }}>
                                                            <strong>💡 Avaliação Pendente:</strong> Este pet ainda não possui avaliação, mas você pode agendar assim mesmo.
                                                        </div>
                                                    )}
                                                    <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                                                        <button
                                                            onClick={() => handleOpenBooking('Creche')}
                                                            className={styles.submitButton}
                                                            style={{ flex: '1 1 200px' }}>
                                                            + Novo Agendamento de Creche
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleOpenServiceReportModal('Creche')}
                                                            style={{
                                                                padding: '0.65rem 1.1rem',
                                                                background: 'rgba(43, 75, 111, 0.15)',
                                                                border: '1px solid rgba(43, 75, 111, 0.35)',
                                                                borderRadius: '8px',
                                                                color: 'var(--primary)',
                                                                cursor: 'pointer',
                                                                fontSize: '0.85rem',
                                                                fontWeight: 600,
                                                                display: 'flex',
                                                                alignItems: 'center',
                                                                justifyContent: 'center',
                                                                gap: '0.4rem',
                                                                transition: 'all 0.2s'
                                                            }}
                                                        >
                                                            📄 Relatório em PDF
                                                        </button>
                                                    </div>
                                                </div>

                                                <h4 style={{ marginTop: '1rem', marginBottom: '0.5rem', fontSize: '0.95rem', color: 'var(--text-secondary)' }}>Histórico Recente</h4>
                                                {crecheHistory.length === 0 ? (
                                                    <p style={{ fontSize: '0.9rem', color: '#94a3b8' }}>Nenhum agendamento recente.</p>
                                                ) : (
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                                                        {crecheHistory.map((appt: any) => (
                                                            <div key={appt.id} style={{ padding: '0.75rem', borderRadius: '6px', background: appt.status === 'no_show' ? 'rgba(239, 68, 68, 0.05)' : 'var(--bg-secondary)', borderLeft: `4px solid ${appt.status === 'no_show' ? '#EF4444' : '#10B981'}` }}>
                                                                {appt.package_credit_id && appt.package_usage_index && (() => {
                                                                    const pg = appt.package_credits;
                                                                    const cpData = Array.isArray(pg?.customer_packages) ? pg.customer_packages[0] : pg?.customer_packages;
                                                                    const allCredits = cpData?.package_credits || [];
                                                                    const total = Array.isArray(allCredits) 
                                                                        ? allCredits.reduce((sum: number, c: any) => sum + (c.total_quantity || 0), 0)
                                                                        : (pg?.total_quantity || 0);
                                                                    const idx = total ? Math.min(appt.package_usage_index, total) : appt.package_usage_index;
                                                                    return (
                                                                        <div style={{ fontSize: '0.7rem', color: appt.status === 'no_show' ? '#EF4444' : '#8b5cf6', fontWeight: 600, marginBottom: '2px' }}>
                                                                            Sessão {idx} {total ? ` de ${total}` : ''}
                                                                        </div>
                                                                    );
                                                                })()}
                                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                                                                    <span style={{ fontWeight: 600 }}>{new Date(appt.scheduled_at).toLocaleDateString('pt-BR')}</span>
                                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                                                        <span style={{ fontSize: '0.85rem', color: appt.status === 'no_show' ? '#EF4444' : 'inherit' }}>{appt.status === 'no_show' ? '❌ Falta' : (appt.status === 'done' || appt.status === 'completed' ? '✅ Realizado' : (appt.status === 'in_progress' ? '🟢 Na Creche' : (appt.status === 'pending' ? '📅 Pendente' : appt.status)))}</span>
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => setEditingHistoryAppointment({ appt, category: 'Creche' })}
                                                                            style={{
                                                                                padding: '2px 8px',
                                                                                borderRadius: '4px',
                                                                                border: '1px solid rgba(148, 163, 184, 0.35)',
                                                                                background: 'rgba(255, 255, 255, 0.06)',
                                                                                color: '#e2e8f0',
                                                                                fontSize: '0.75rem',
                                                                                cursor: 'pointer'
                                                                            }}
                                                                        >
                                                                            ✏️ Editar
                                                                        </button>
                                                                    </div>
                                                                </div>
                                                                <div style={{ fontSize: '0.85rem', color: '#64748b' }}>{new Date(appt.scheduled_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} • {appt.services?.name}</div>
                                                                {(appt.actual_check_in || appt.actual_check_out) && (
                                                                    <div style={{ fontSize: '0.78rem', color: '#94a3b8', marginTop: '0.25rem' }}>
                                                                        {appt.actual_check_in && <span>Check-in: {formatDateTimeBR(appt.actual_check_in)}</span>}
                                                                        {appt.actual_check_in && appt.actual_check_out && <span> • </span>}
                                                                        {appt.actual_check_out && <span>Check-out: {formatDateTimeBR(appt.actual_check_out)}</span>}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </>
                                        ) : (
                                            <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>Salve o pet primeiro.</div>
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* 4. Hospedagem */}
                            <div className={styles.accordionItem}>
                                <button type="button" onClick={() => toggleAccordion('hotel')} className={styles.accordionHeader}>
                                    <span style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>🏨 Agendar Hospedagem</span>
                                    <span>{accordions.hotel ? '−' : '+'}</span>
                                </button>
                                {accordions.hotel && (
                                    <div className={styles.accordionContent}>
                                        {selectedPet ? (
                                            <>
                                                <div style={{ marginBottom: '1rem' }}>
                                                    {!petAssessment && (
                                                        <div style={{ padding: '0.75rem', background: '#FEF3C7', border: '1px solid #F59E0B', borderRadius: '8px', marginBottom: '1rem', color: '#92400E', fontSize: '0.85rem' }}>
                                                            <strong>💡 Avaliação Pendente:</strong> Este pet ainda não possui avaliação, mas você pode agendar assim mesmo.
                                                        </div>
                                                    )}
                                                    <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                                                        <button
                                                            onClick={() => handleOpenBooking('Hospedagem')}
                                                            className={styles.submitButton}
                                                            style={{ flex: '1 1 200px' }}>
                                                            + Novo Agendamento de Hospedagem
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleOpenServiceReportModal('Hospedagem')}
                                                            style={{
                                                                padding: '0.65rem 1.1rem',
                                                                background: 'rgba(43, 75, 111, 0.15)',
                                                                border: '1px solid rgba(43, 75, 111, 0.35)',
                                                                borderRadius: '8px',
                                                                color: 'var(--primary)',
                                                                cursor: 'pointer',
                                                                fontSize: '0.85rem',
                                                                fontWeight: 600,
                                                                display: 'flex',
                                                                alignItems: 'center',
                                                                justifyContent: 'center',
                                                                gap: '0.4rem',
                                                                transition: 'all 0.2s'
                                                            }}
                                                        >
                                                            📄 Relatório em PDF
                                                        </button>
                                                    </div>
                                                </div>

                                                <h4 style={{ marginTop: '1rem', marginBottom: '0.5rem', fontSize: '0.95rem', color: 'var(--text-secondary)' }}>Histórico Recente</h4>
                                                {hotelHistory.length === 0 ? (
                                                    <p style={{ fontSize: '0.9rem', color: '#94a3b8' }}>Nenhum agendamento recente.</p>
                                                ) : (
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                                                        {hotelHistory.map((appt: any) => {
                                                            const isMultiDay = appt.check_out_date && appt.check_in_date && appt.check_out_date !== appt.check_in_date;
                                                            return (
                                                                <div key={appt.id} style={{ padding: '0.75rem', borderRadius: '6px', background: 'var(--bg-secondary)', borderLeft: `4px solid #F59E0B` }}>
                                                                    {appt.package_credit_id && appt.package_usage_index && (() => {
                                                                        const pg = appt.package_credits;
                                                                        const cpData = Array.isArray(pg?.customer_packages) ? pg.customer_packages[0] : pg?.customer_packages;
                                                                        const allCredits = cpData?.package_credits || [];
                                                                        const total = Array.isArray(allCredits) 
                                                                            ? allCredits.reduce((sum: number, c: any) => sum + (c.total_quantity || 0), 0)
                                                                            : (pg?.total_quantity || 0);
                                                                        const idx = total ? Math.min(appt.package_usage_index, total) : appt.package_usage_index;
                                                                        return (
                                                                            <div style={{ fontSize: '0.7rem', color: '#8b5cf6', fontWeight: 600, marginBottom: '2px' }}>
                                                                                Sessão {idx} {total ? ` de ${total}` : ''}
                                                                            </div>
                                                                        );
                                                                    })()}
                                                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                                                                        <span style={{ fontWeight: 600 }}>
                                                                            {isMultiDay 
                                                                                ? `${formatDateOnlyBR(appt.check_in_date)} até ${formatDateOnlyBR(appt.check_out_date)}`
                                                                                : (appt.check_in_date ? formatDateOnlyBR(appt.check_in_date) : new Date(appt.scheduled_at).toLocaleDateString('pt-BR'))
                                                                            }
                                                                        </span>
                                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                                                            <span style={{ fontSize: '0.85rem' }}>
                                                                                {appt.status === 'done' || appt.status === 'completed' ? '✅ Realizado' : appt.status === 'in_progress' ? '🏠 Hospedado' : appt.status === 'no_show' ? '❌ Falta' : '📅 Pendente'}
                                                                            </span>
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => setEditingHistoryAppointment({ appt, category: 'Hospedagem' })}
                                                                                style={{
                                                                                    padding: '2px 8px',
                                                                                    borderRadius: '4px',
                                                                                    border: '1px solid rgba(148, 163, 184, 0.35)',
                                                                                    background: 'rgba(255, 255, 255, 0.06)',
                                                                                    color: '#e2e8f0',
                                                                                    fontSize: '0.75rem',
                                                                                    cursor: 'pointer'
                                                                                }}
                                                                            >
                                                                                ✏️ Editar
                                                                            </button>
                                                                        </div>
                                                                    </div>
                                                                    <div style={{ fontSize: '0.85rem', color: '#64748b' }}>{appt.services?.name}</div>
                                                                    {(appt.actual_check_in || appt.actual_check_out) && (
                                                                        <div style={{ fontSize: '0.78rem', color: '#94a3b8', marginTop: '0.25rem' }}>
                                                                            {appt.actual_check_in && <span>Check-in Real: {formatDateTimeBR(appt.actual_check_in)}</span>}
                                                                            {appt.actual_check_in && appt.actual_check_out && <span> • </span>}
                                                                            {appt.actual_check_out && <span>Check-out Real: {formatDateTimeBR(appt.actual_check_out)}</span>}
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                )}
                                            </>
                                        ) : (
                                            <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>Salve o pet primeiro.</div>
                                        )}
                                    </div>
                                )}
                            </div>
                             <div className={styles.accordionItem}>
                                <button type="button" onClick={() => toggleAccordion('assessment')} className={styles.accordionHeader}>
                                    <span style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>📋 Avaliação Comportamental / Saúde</span>
                                    <span>{accordions.assessment ? '−' : '+'}</span>
                                </button>
                                {accordions.assessment && (
                                    <div className={styles.accordionContent}>
                                        {selectedPet ? (
                                            <>
                                                {petAssessment && !isViewingAssessment && !isEditingAssessment ? (
                                                    <div style={{ padding: '1rem', background: 'rgba(16, 185, 129, 0.1)', borderRadius: '8px', marginBottom: '1rem' }}>
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#10B981', fontWeight: '600', marginBottom: '0.5rem' }}>
                                                            ✓ Avaliação preenchida
                                                        </div>
                                                        <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', margin: 0 }}>
                                                            Pet avaliado em {new Date(petAssessment.created_at || petAssessment.declaration_accepted_at || Date.now()).toLocaleDateString('pt-BR')}
                                                        </p>
                                                        <div style={{ display: 'flex', gap: '1rem', marginTop: '1rem' }}>
                                                            <button
                                                                type="button"
                                                                onClick={() => setIsViewingAssessment(true)}
                                                                style={{ padding: '0.5rem 1rem', background: 'transparent', color: 'var(--primary)', border: '1px solid var(--primary)', borderRadius: '6px', cursor: 'pointer' }}
                                                            >
                                                                Visualizar Respostas
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => setIsEditingAssessment(true)}
                                                                style={{ padding: '0.5rem 1rem', background: 'var(--primary)', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer' }}
                                                            >
                                                                Editar Avaliação
                                                            </button>
                                                        </div>
                                                    </div>
                                                ) : null}

                                                {isViewingAssessment && petAssessment && (
                                                    <div style={{ marginBottom: '1rem' }}>
                                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                                                            <h3 style={{ margin: 0, fontSize: '1.1rem' }}>Respostas da Avaliação</h3>
                                                            <button type="button" onClick={() => setIsViewingAssessment(false)} style={{ background: 'none', border: 'none', color: 'var(--primary)', cursor: 'pointer' }}>Voltar</button>
                                                        </div>
                                                        <PetAssessmentForm
                                                            petId={selectedPet.id}
                                                            existingData={petAssessment}
                                                            readOnly={true}
                                                        />
                                                    </div>
                                                )}

                                                {(!petAssessment || isEditingAssessment) && !isViewingAssessment && (
                                                    <>
                                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                                                            <div style={{ padding: '1rem', background: 'rgba(59, 130, 246, 0.05)', border: '1px solid rgba(59, 130, 246, 0.2)', borderRadius: '8px', flex: 1 }}>
                                                                <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', margin: 0 }}>
                                                                    ℹ️ Para poder agendar serviços de <strong>Creche</strong> ou <strong>Hospedagem</strong>, é necessário preencher a avaliação comportamental e de saúde do pet.
                                                                </p>
                                                            </div>
                                                            {isEditingAssessment && (
                                                                <button type="button" onClick={() => setIsEditingAssessment(false)} style={{ marginLeft: '1rem', background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}>Cancelar Edição</button>
                                                            )}
                                                        </div>
                                                        <PetAssessmentForm
                                                            petId={selectedPet.id}
                                                            existingData={petAssessment}
                                                            onSuccess={async () => {
                                                                // Force update parent state immediately
                                                                const data = await getPetAssessment(selectedPet.id)
                                                                setPetAssessment(data)
                                                                setIsEditingAssessment(false)
                                                            }}
                                                        />
                                                    </>
                                                )}
                                            </>
                                        ) : (
                                            <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>
                                                Salve o pet primeiro para preencher a avaliação.
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* 6. Produtos Pet Shop */}
                            <div className={styles.accordionItem}>
                                <button type="button" onClick={() => toggleAccordion('petshop')} className={styles.accordionHeader}>
                                    <span style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>🛒 Produtos Pet Shop</span>
                                    <span>{accordions.petshop ? '−' : '+'}</span>
                                </button>
                                {accordions.petshop && (
                                    <div className={styles.accordionContent}>
                                        {selectedPet ? (
                                            <>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
                                                    <h4 style={{ margin: 0, fontSize: '0.95rem', color: 'var(--text-secondary)' }}>Histórico de Compras</h4>
                                                    <button
                                                        type="button"
                                                        onClick={() => setShowPetshopSaleForm(prev => !prev)}
                                                        style={{
                                                            padding: '0.45rem 0.85rem',
                                                            borderRadius: '8px',
                                                            border: showPetshopSaleForm ? '1px solid #475569' : 'none',
                                                            background: showPetshopSaleForm ? 'transparent' : '#10B981',
                                                            color: showPetshopSaleForm ? '#cbd5e1' : 'white',
                                                            fontSize: '0.82rem',
                                                            fontWeight: 700,
                                                            cursor: 'pointer'
                                                        }}
                                                    >
                                                        {showPetshopSaleForm ? '✕ Fechar Venda' : '➕ Lançar Venda de Produto'}
                                                    </button>
                                                </div>

                                                {showPetshopSaleForm && (
                                                    <div style={{
                                                        background: 'rgba(15, 23, 42, 0.75)',
                                                        border: '1px solid rgba(16, 185, 129, 0.35)',
                                                        borderRadius: '10px',
                                                        padding: '1rem',
                                                        marginBottom: '1rem',
                                                        display: 'flex',
                                                        flexDirection: 'column',
                                                        gap: '0.75rem'
                                                    }}>
                                                        <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#34D399' }}>
                                                            🛒 Lançar Produto para {selectedPet.name}
                                                        </div>

                                                        <div>
                                                            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#cbd5e1', marginBottom: '0.25rem' }}>
                                                                Produto *
                                                            </label>
                                                            <input
                                                                type="text"
                                                                placeholder="Filtrar produto pelo nome..."
                                                                value={petshopProductSearch}
                                                                onChange={e => setPetshopProductSearch(e.target.value)}
                                                                style={{
                                                                    width: '100%',
                                                                    padding: '0.45rem 0.65rem',
                                                                    borderRadius: '6px',
                                                                    background: '#0f172a',
                                                                    border: '1px solid #334155',
                                                                    color: 'white',
                                                                    fontSize: '0.82rem',
                                                                    marginBottom: '0.4rem'
                                                                }}
                                                            />
                                                            <select
                                                                value={petshopSaleForm.productId}
                                                                onChange={e => setPetshopSaleForm(prev => ({ ...prev, productId: e.target.value }))}
                                                                style={{
                                                                    width: '100%',
                                                                    padding: '0.5rem 0.65rem',
                                                                    borderRadius: '6px',
                                                                    background: '#0f172a',
                                                                    border: '1px solid #334155',
                                                                    color: 'white',
                                                                    fontSize: '0.85rem'
                                                                }}
                                                            >
                                                                <option value="">Selecione um produto...</option>
                                                                {petshopProducts
                                                                    .filter(p => !petshopProductSearch.trim() || p.name.toLowerCase().includes(petshopProductSearch.toLowerCase()))
                                                                    .map(p => (
                                                                        <option key={p.id} value={p.id}>
                                                                            {p.name} — R$ {Number(p.price || 0).toFixed(2)} (Estoque: {p.stock_quantity} un)
                                                                        </option>
                                                                    ))}
                                                            </select>
                                                        </div>

                                                        {(() => {
                                                            const selectedProd = petshopProducts.find(p => p.id === petshopSaleForm.productId)
                                                            if (!selectedProd) return null
                                                            const { safeQty, subtotal, discountAmount, effectiveDiscountPercent, finalTotal } = computePetshopSalePricing(
                                                                selectedProd.price,
                                                                petshopSaleForm.quantity,
                                                                petshopSaleForm.discountType,
                                                                petshopSaleForm.discountValue
                                                            )

                                                            return (
                                                                <>
                                                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.75rem' }}>
                                                                        <div>
                                                                            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#cbd5e1', marginBottom: '0.25rem' }}>
                                                                                Quantidade
                                                                            </label>
                                                                            <input
                                                                                type="number"
                                                                                min="1"
                                                                                value={petshopSaleForm.quantity}
                                                                                onChange={e => setPetshopSaleForm(prev => ({ ...prev, quantity: Math.max(1, parseInt(e.target.value, 10) || 1) }))}
                                                                                style={{
                                                                                    width: '100%',
                                                                                    padding: '0.5rem 0.65rem',
                                                                                    borderRadius: '6px',
                                                                                    background: '#0f172a',
                                                                                    border: '1px solid #334155',
                                                                                    color: 'white',
                                                                                    fontSize: '0.85rem'
                                                                                }}
                                                                            />
                                                                            {safeQty > selectedProd.stock_quantity && (
                                                                                <span style={{ display: 'block', marginTop: '0.25rem', fontSize: '0.74rem', color: '#fbbf24', fontWeight: 600 }}>
                                                                                    ⚠️ Estoque: {selectedProd.stock_quantity} un
                                                                                </span>
                                                                            )}
                                                                        </div>

                                                                        <div>
                                                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.25rem' }}>
                                                                                <label style={{ fontSize: '0.78rem', fontWeight: 600, color: '#cbd5e1' }}>
                                                                                    Desconto ({petshopSaleForm.discountType === 'percent' ? '%' : 'R$'})
                                                                                </label>
                                                                                <div style={{ display: 'inline-flex', background: '#0f172a', border: '1px solid #334155', borderRadius: '6px', padding: '1px', gap: '2px' }}>
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={() => setPetshopSaleForm(prev => ({ ...prev, discountType: 'percent', discountValue: '0' }))}
                                                                                        style={{
                                                                                            border: 'none',
                                                                                            borderRadius: '4px',
                                                                                            padding: '1px 7px',
                                                                                            fontSize: '0.72rem',
                                                                                            fontWeight: 700,
                                                                                            cursor: 'pointer',
                                                                                            background: petshopSaleForm.discountType === 'percent' ? '#E8826A' : 'transparent',
                                                                                            color: petshopSaleForm.discountType === 'percent' ? 'white' : '#94a3b8'
                                                                                        }}
                                                                                    >
                                                                                        %
                                                                                    </button>
                                                                                    <button
                                                                                        type="button"
                                                                                        onClick={() => setPetshopSaleForm(prev => ({ ...prev, discountType: 'fixed', discountValue: '0' }))}
                                                                                        style={{
                                                                                            border: 'none',
                                                                                            borderRadius: '4px',
                                                                                            padding: '1px 7px',
                                                                                            fontSize: '0.72rem',
                                                                                            fontWeight: 700,
                                                                                            cursor: 'pointer',
                                                                                            background: petshopSaleForm.discountType === 'fixed' ? '#E8826A' : 'transparent',
                                                                                            color: petshopSaleForm.discountType === 'fixed' ? 'white' : '#94a3b8'
                                                                                        }}
                                                                                    >
                                                                                        R$
                                                                                    </button>
                                                                                </div>
                                                                            </div>
                                                                            <input
                                                                                type="number"
                                                                                step="0.01"
                                                                                min="0"
                                                                                max={petshopSaleForm.discountType === 'percent' ? 100 : subtotal}
                                                                                value={petshopSaleForm.discountValue}
                                                                                onChange={e => setPetshopSaleForm(prev => ({ ...prev, discountValue: e.target.value }))}
                                                                                style={{
                                                                                    width: '100%',
                                                                                    padding: '0.5rem 0.65rem',
                                                                                    borderRadius: '6px',
                                                                                    background: '#0f172a',
                                                                                    border: '1px solid #334155',
                                                                                    color: 'white',
                                                                                    fontSize: '0.85rem'
                                                                                }}
                                                                            />
                                                                        </div>
                                                                    </div>

                                                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.75rem' }}>
                                                                        <div>
                                                                            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#cbd5e1', marginBottom: '0.25rem' }}>
                                                                                Status do Pagamento
                                                                            </label>
                                                                            <select
                                                                                value={petshopSaleForm.paymentStatus}
                                                                                onChange={e => setPetshopSaleForm(prev => ({ ...prev, paymentStatus: e.target.value as 'paid' | 'pending' }))}
                                                                                style={{
                                                                                    width: '100%',
                                                                                    padding: '0.5rem 0.65rem',
                                                                                    borderRadius: '6px',
                                                                                    background: '#0f172a',
                                                                                    border: `1px solid ${petshopSaleForm.paymentStatus === 'pending' ? '#ef4444' : '#10b981'}`,
                                                                                    color: 'white',
                                                                                    fontSize: '0.85rem'
                                                                                }}
                                                                            >
                                                                                <option value="paid">✅ Pago (Gera Caixa)</option>
                                                                                <option value="pending">⏳ Pendente (Aguardando)</option>
                                                                            </select>
                                                                        </div>

                                                                        <div>
                                                                            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, color: '#cbd5e1', marginBottom: '0.25rem' }}>
                                                                                Forma de Pagamento
                                                                            </label>
                                                                            <select
                                                                                value={petshopSaleForm.paymentMethod}
                                                                                onChange={e => setPetshopSaleForm(prev => ({ ...prev, paymentMethod: e.target.value }))}
                                                                                disabled={petshopSaleForm.paymentStatus === 'pending'}
                                                                                style={{
                                                                                    width: '100%',
                                                                                    padding: '0.5rem 0.65rem',
                                                                                    borderRadius: '6px',
                                                                                    background: '#0f172a',
                                                                                    border: '1px solid #334155',
                                                                                    color: 'white',
                                                                                    fontSize: '0.85rem',
                                                                                    opacity: petshopSaleForm.paymentStatus === 'pending' ? 0.5 : 1
                                                                                }}
                                                                            >
                                                                                <option value="cash">Dinheiro</option>
                                                                                <option value="pix">PIX</option>
                                                                                <option value="credit">Cartão de Crédito</option>
                                                                                <option value="debit">Cartão de Débito</option>
                                                                            </select>
                                                                        </div>
                                                                    </div>

                                                                    <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid #334155', borderRadius: '8px', padding: '0.65rem 0.85rem', fontSize: '0.84rem' }}>
                                                                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#94a3b8' }}>
                                                                            <span>Subtotal:</span>
                                                                            <span>R$ {subtotal.toFixed(2)}</span>
                                                                        </div>
                                                                        {discountAmount > 0 && (
                                                                            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#f0a090', marginTop: '0.2rem' }}>
                                                                                <span>Desconto ({effectiveDiscountPercent}%):</span>
                                                                                <span>- R$ {discountAmount.toFixed(2)}</span>
                                                                            </div>
                                                                        )}
                                                                        <div style={{ display: 'flex', justifyContent: 'space-between', color: '#34D399', fontWeight: 700, fontSize: '0.95rem', marginTop: '0.35rem', paddingTop: '0.35rem', borderTop: '1px dashed #334155' }}>
                                                                            <span>Total Final:</span>
                                                                            <span>R$ {finalTotal.toFixed(2)}</span>
                                                                        </div>
                                                                    </div>
                                                                </>
                                                            )
                                                        })()}

                                                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.25rem' }}>
                                                            <button
                                                                type="button"
                                                                onClick={() => setShowPetshopSaleForm(false)}
                                                                style={{ padding: '0.5rem 0.9rem', borderRadius: '6px', border: '1px solid #475569', background: 'transparent', color: '#cbd5e1', fontSize: '0.82rem', fontWeight: 600, cursor: 'pointer' }}
                                                            >
                                                                Cancelar
                                                            </button>
                                                            <button
                                                                type="button"
                                                                disabled={isSavingPetshopSale || !petshopSaleForm.productId}
                                                                onClick={handleCreatePetPetshopSale}
                                                                style={{
                                                                    padding: '0.5rem 1rem',
                                                                    borderRadius: '6px',
                                                                    border: 'none',
                                                                    background: '#10B981',
                                                                    color: 'white',
                                                                    fontSize: '0.82rem',
                                                                    fontWeight: 700,
                                                                    cursor: isSavingPetshopSale || !petshopSaleForm.productId ? 'not-allowed' : 'pointer',
                                                                    opacity: isSavingPetshopSale || !petshopSaleForm.productId ? 0.6 : 1
                                                                }}
                                                            >
                                                                {isSavingPetshopSale ? 'Salvando...' : 'Confirmar Venda'}
                                                            </button>
                                                        </div>
                                                    </div>
                                                )}

                                                {petshopHistory.length === 0 ? (
                                                    <p style={{ fontSize: '0.9rem', color: '#94a3b8' }}>Nenhum produto comprado.</p>
                                                ) : (
                                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                                                        {petshopHistory.map((sale: any) => (
                                                            <div key={sale.id} style={{ padding: '0.75rem', borderRadius: '6px', background: 'var(--bg-secondary)', borderLeft: `4px solid ${sale.payment_status === 'paid' ? '#10B981' : '#EF4444'}` }}>
                                                                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem', gap: '0.5rem', flexWrap: 'wrap' }}>
                                                                    <div style={{ fontWeight: 600 }}>{sale.quantity}x {sale.product_name}</div>
                                                                    <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                                                        {Number(sale.discount_percent || 0) > 0 && (
                                                                            <span style={{ fontSize: '0.72rem', background: 'rgba(232, 130, 106, 0.16)', color: '#f0a090', padding: '1px 6px', borderRadius: '4px' }}>
                                                                                -{Number(sale.discount_percent).toFixed(2).replace(/\.00$/, '')}%
                                                                            </span>
                                                                        )}
                                                                        <span>R$ {sale.total_price.toFixed(2)}</span>
                                                                    </div>
                                                                </div>
                                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                                    {(() => {
                                                                        const createdDateStr = new Date(sale.created_at).toLocaleDateString('pt-BR')
                                                                        const paidDateRaw = sale.financial_transactions?.date || (sale.payment_status === 'paid' ? sale.updated_at : null)
                                                                        const paidDateStr = paidDateRaw
                                                                            ? new Date(paidDateRaw.includes('T') ? paidDateRaw : paidDateRaw + 'T12:00:00').toLocaleDateString('pt-BR')
                                                                            : null
                                                                        const methodStr = (sale.payment_method || sale.financial_transactions?.payment_method || '').toUpperCase()

                                                                        return (
                                                                            <div style={{ fontSize: '0.85rem', color: '#64748b' }}>
                                                                                <span>📅 Compra: {createdDateStr}</span>
                                                                                {sale.payment_status === 'paid' ? (
                                                                                    <span style={{ color: '#10B981', marginLeft: '0.5rem', fontWeight: 600 }}>
                                                                                        • Pago em: {paidDateStr || createdDateStr} {methodStr ? `(${methodStr})` : ''}
                                                                                    </span>
                                                                                ) : (
                                                                                    <span style={{ color: '#EF4444', marginLeft: '0.5rem', fontWeight: 600 }}>
                                                                                        • Pagamento Pendente
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                        )
                                                                    })()}
                                                                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                                                                        {sale.payment_status === 'pending' && (
                                                                            <button
                                                                                type="button"
                                                                                style={{ padding: '0.25rem 0.5rem', background: '#10B981', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '0.8rem' }}
                                                                                onClick={async () => {
                                                                                    if (confirm(`Confirmar pagamento de R$ ${sale.total_price.toFixed(2)} para ${sale.product_name}?`)) {
                                                                                        const paymentMethod = prompt('Qual a forma de pagamento? (pix, cash, credit, debit)', 'pix')
                                                                                        if (paymentMethod) {
                                                                                            const res = await payPetshopSale(sale.id, paymentMethod)
                                                                                            if (res.success) {
                                                                                                alert(res.message)
                                                                                                getPetshopHistory(selectedPet.id).then(r => setPetshopHistory(r.data || []))
                                                                                            } else {
                                                                                                alert(res.message)
                                                                                            }
                                                                                        }
                                                                                    }
                                                                                }}
                                                                            >
                                                                                💵 Marcar como Pago
                                                                            </button>
                                                                        )}
                                                                        <button
                                                                            type="button"
                                                                            style={{ padding: '0.25rem 0.5rem', background: '#EF4444', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '0.8rem' }}
                                                                            onClick={async () => {
                                                                                if (confirm(`Tem certeza que deseja excluir esta venda de ${sale.product_name}? O estoque será devolvido e o financeiro (se pago) removido.`)) {
                                                                                    const res = await deletePetshopSale(sale.id)
                                                                                    if (res.success) {
                                                                                        alert(res.message)
                                                                                        getPetshopHistory(selectedPet.id).then(r => setPetshopHistory(r.data || []))
                                                                                    } else {
                                                                                        alert(res.message)
                                                                                    }
                                                                                }
                                                                            }}
                                                                        >
                                                                            🗑️ Excluir
                                                                        </button>
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </>
                                        ) : (
                                            <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>Salve o pet primeiro.</div>
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* 7. Extrato Geral (PDF) */}
                            <div className={styles.accordionItem}>
                                <button type="button" onClick={() => toggleAccordion('generalStatement')} className={styles.accordionHeader}>
                                    <span style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>📑 Extrato Geral do Pet (PDF)</span>
                                    <span>{accordions.generalStatement ? '−' : '+'}</span>
                                </button>
                                {accordions.generalStatement && (
                                    <div className={styles.accordionContent}>
                                        {selectedPet ? (
                                            <div>
                                                <div style={{ marginBottom: '1.25rem' }}>
                                                    <h4 style={{ margin: '0 0 0.35rem 0', fontSize: '1rem', color: 'var(--text-primary)' }}>
                                                        📄 Emissão de Extrato Completo
                                                    </h4>
                                                    <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                                                        Gere um extrato em PDF contendo o histórico consolidado de atendimentos, compras e pacotes com seus respectivos valores.
                                                    </p>
                                                </div>

                                                {/* Filtro de Período */}
                                                <div style={{ background: 'var(--bg-secondary)', padding: '1rem', borderRadius: '8px', border: '1px solid var(--border)', marginBottom: '1.25rem' }}>
                                                    <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
                                                        📅 Período do Extrato
                                                    </label>
                                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem', marginBottom: '0.75rem' }}>
                                                        <div>
                                                            <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>Data Inicial</span>
                                                            <input
                                                                type="date"
                                                                value={statementStartDate}
                                                                onChange={e => setStatementStartDate(e.target.value)}
                                                                className={styles.input}
                                                                style={{ width: '100%' }}
                                                            />
                                                        </div>
                                                        <div>
                                                            <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>Data Final</span>
                                                            <input
                                                                type="date"
                                                                value={statementEndDate}
                                                                onChange={e => setStatementEndDate(e.target.value)}
                                                                className={styles.input}
                                                                style={{ width: '100%' }}
                                                            />
                                                        </div>
                                                    </div>

                                                    {/* Atalhos de Período */}
                                                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                const d = new Date()
                                                                setStatementStartDate(new Date(d.getFullYear(), d.getMonth(), 1).toISOString().split('T')[0])
                                                                setStatementEndDate(new Date().toISOString().split('T')[0])
                                                            }}
                                                            style={{ padding: '0.3rem 0.6rem', fontSize: '0.75rem', background: 'rgba(255,255,255,0.08)', border: '1px solid var(--border)', borderRadius: '4px', color: 'var(--text-primary)', cursor: 'pointer' }}
                                                        >
                                                            Mês Atual
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                const d = new Date()
                                                                const past30 = new Date(d.getTime() - 30 * 24 * 60 * 60 * 1000)
                                                                setStatementStartDate(past30.toISOString().split('T')[0])
                                                                setStatementEndDate(d.toISOString().split('T')[0])
                                                            }}
                                                            style={{ padding: '0.3rem 0.6rem', fontSize: '0.75rem', background: 'rgba(255,255,255,0.08)', border: '1px solid var(--border)', borderRadius: '4px', color: 'var(--text-primary)', cursor: 'pointer' }}
                                                        >
                                                            Últimos 30 Dias
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                const d = new Date()
                                                                const past90 = new Date(d.getTime() - 90 * 24 * 60 * 60 * 1000)
                                                                setStatementStartDate(past90.toISOString().split('T')[0])
                                                                setStatementEndDate(d.toISOString().split('T')[0])
                                                            }}
                                                            style={{ padding: '0.3rem 0.6rem', fontSize: '0.75rem', background: 'rgba(255,255,255,0.08)', border: '1px solid var(--border)', borderRadius: '4px', color: 'var(--text-primary)', cursor: 'pointer' }}
                                                        >
                                                            Últimos 90 Dias
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                const d = new Date()
                                                                setStatementStartDate(new Date(d.getFullYear(), 0, 1).toISOString().split('T')[0])
                                                                setStatementEndDate(new Date().toISOString().split('T')[0])
                                                            }}
                                                            style={{ padding: '0.3rem 0.6rem', fontSize: '0.75rem', background: 'rgba(255,255,255,0.08)', border: '1px solid var(--border)', borderRadius: '4px', color: 'var(--text-primary)', cursor: 'pointer' }}
                                                        >
                                                            Ano Atual
                                                        </button>
                                                    </div>
                                                </div>

                                                {/* Escolher o que vai aparecer no extrato */}
                                                <div style={{ background: 'var(--bg-secondary)', padding: '1rem', borderRadius: '8px', border: '1px solid var(--border)', marginBottom: '1.5rem' }}>
                                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                                                        <label style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                                                            ☑️ O que incluir no Extrato Geral:
                                                        </label>
                                                        <div style={{ display: 'flex', gap: '0.5rem' }}>
                                                            <button
                                                                type="button"
                                                                onClick={() => setStatementModules({ banho: true, creche: true, hotel: true, petshop: true, packages: true })}
                                                                style={{ padding: '0.2rem 0.5rem', fontSize: '0.7rem', background: 'transparent', border: 'none', color: 'var(--primary)', cursor: 'pointer', textDecoration: 'underline' }}
                                                            >
                                                                Selecionar Todos
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => setStatementModules({ banho: false, creche: false, hotel: false, petshop: false, packages: false })}
                                                                style={{ padding: '0.2rem 0.5rem', fontSize: '0.7rem', background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', textDecoration: 'underline' }}
                                                            >
                                                                Limpar
                                                            </button>
                                                        </div>
                                                    </div>

                                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.6rem' }}>
                                                        <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', cursor: 'pointer', color: 'var(--text-primary)', padding: '0.4rem 0.6rem', background: 'var(--bg-tertiary)', borderRadius: '6px' }}>
                                                            <input
                                                                type="checkbox"
                                                                checked={statementModules.banho}
                                                                onChange={e => setStatementModules(prev => ({ ...prev, banho: e.target.checked }))}
                                                            />
                                                            🛁 Banho e Tosa
                                                        </label>
                                                        <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', cursor: 'pointer', color: 'var(--text-primary)', padding: '0.4rem 0.6rem', background: 'var(--bg-tertiary)', borderRadius: '6px' }}>
                                                            <input
                                                                type="checkbox"
                                                                checked={statementModules.creche}
                                                                onChange={e => setStatementModules(prev => ({ ...prev, creche: e.target.checked }))}
                                                            />
                                                            🐕 Creche
                                                        </label>
                                                        <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', cursor: 'pointer', color: 'var(--text-primary)', padding: '0.4rem 0.6rem', background: 'var(--bg-tertiary)', borderRadius: '6px' }}>
                                                            <input
                                                                type="checkbox"
                                                                checked={statementModules.hotel}
                                                                onChange={e => setStatementModules(prev => ({ ...prev, hotel: e.target.checked }))}
                                                            />
                                                            🏨 Hospedagem
                                                        </label>
                                                        <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', cursor: 'pointer', color: 'var(--text-primary)', padding: '0.4rem 0.6rem', background: 'var(--bg-tertiary)', borderRadius: '6px' }}>
                                                            <input
                                                                type="checkbox"
                                                                checked={statementModules.petshop}
                                                                onChange={e => setStatementModules(prev => ({ ...prev, petshop: e.target.checked }))}
                                                            />
                                                            🛍️ Produtos / Pet Shop (Tapetes, etc.)
                                                        </label>
                                                        <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', cursor: 'pointer', color: 'var(--text-primary)', padding: '0.4rem 0.6rem', background: 'var(--bg-tertiary)', borderRadius: '6px' }}>
                                                            <input
                                                                type="checkbox"
                                                                checked={statementModules.packages}
                                                                onChange={e => setStatementModules(prev => ({ ...prev, packages: e.target.checked }))}
                                                            />
                                                            🎁 Pacotes de Serviços
                                                        </label>
                                                    </div>
                                                </div>

                                                {/* Botão de Ação */}
                                                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
                                                    <button
                                                        type="button"
                                                        onClick={handleGenerateGeneralStatement}
                                                        disabled={isGeneratingGeneralStatement}
                                                        style={{
                                                            padding: '0.75rem 1.5rem',
                                                            background: 'linear-gradient(135deg, var(--primary) 0%, #1e3a8a 100%)',
                                                            color: 'white',
                                                            border: 'none',
                                                            borderRadius: '8px',
                                                            fontWeight: 700,
                                                            fontSize: '0.95rem',
                                                            cursor: isGeneratingGeneralStatement ? 'not-allowed' : 'pointer',
                                                            display: 'flex',
                                                            alignItems: 'center',
                                                            gap: '0.5rem',
                                                            boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.2)'
                                                        }}
                                                    >
                                                        {isGeneratingGeneralStatement ? '⏳ Gerando Extrato em PDF...' : '📄 Baixar Extrato Geral em PDF'}
                                                    </button>
                                                </div>
                                            </div>
                                        ) : (
                                            <div style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>Salve o pet primeiro.</div>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>

                    </div>

                    <div className={styles.modalActions} style={{ marginTop: 'auto', borderTop: '1px solid var(--border)', paddingTop: '1rem' }}>
                        <button type="button" className={styles.cancelBtn} onClick={handleCloseModal}>
                            Fechar
                        </button>
                    </div>
                </div>
            )}

            {/* Lighbox para Foto da Carteira (Galeria Navegável) */}
            {expandedVaccineCard && (
                <div
                    className={styles.modalOverlay}
                    style={{ zIndex: 9999, backgroundColor: 'rgba(0,0,0,0.92)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                    onClick={() => setExpandedVaccineCard(null)}
                >
                    <div
                        style={{ position: 'relative', width: '95vw', height: '95vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}
                        onClick={e => e.stopPropagation()}
                    >
                        <button
                            onClick={() => setExpandedVaccineCard(null)}
                            style={{ position: 'absolute', top: '20px', right: '20px', background: 'rgba(0,0,0,0.5)', border: 'none', color: 'white', fontSize: '2.5rem', cursor: 'pointer', lineHeight: '1', width: '50px', height: '50px', borderRadius: '50%', zIndex: 10 }}
                        >
                            &times;
                        </button>

                        {selectedPet?.vaccine_card_urls && selectedPet.vaccine_card_urls.length > 1 && (
                            <>
                                <button
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        const currentIndex = selectedPet.vaccine_card_urls!.indexOf(expandedVaccineCard);
                                        const prevIndex = (currentIndex - 1 + selectedPet.vaccine_card_urls!.length) % selectedPet.vaccine_card_urls!.length;
                                        setExpandedVaccineCard(selectedPet.vaccine_card_urls![prevIndex]);
                                    }}
                                    style={{ position: 'absolute', left: '20px', top: '50%', transform: 'translateY(-50%)', background: 'rgba(255,255,255,0.1)', border: 'none', color: 'white', fontSize: '3rem', cursor: 'pointer', width: '60px', height: '60px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'background 0.3s' }}
                                    onMouseOver={(e) => (e.currentTarget.style.background = 'rgba(255,255,255,0.2)')}
                                    onMouseOut={(e) => (e.currentTarget.style.background = 'rgba(255,255,255,0.1)')}
                                >
                                    ‹
                                </button>
                                <button
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        const currentIndex = selectedPet.vaccine_card_urls!.indexOf(expandedVaccineCard);
                                        const nextIndex = (currentIndex + 1) % selectedPet.vaccine_card_urls!.length;
                                        setExpandedVaccineCard(selectedPet.vaccine_card_urls![nextIndex]);
                                    }}
                                    style={{ position: 'absolute', right: '20px', top: '50%', transform: 'translateY(-50%)', background: 'rgba(255,255,255,0.1)', border: 'none', color: 'white', fontSize: '3rem', cursor: 'pointer', width: '60px', height: '60px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'background 0.3s' }}
                                    onMouseOver={(e) => (e.currentTarget.style.background = 'rgba(255,255,255,0.2)')}
                                    onMouseOut={(e) => (e.currentTarget.style.background = 'rgba(255,255,255,0.1)')}
                                >
                                    ›
                                </button>
                            </>
                        )}

                        <img
                            src={expandedVaccineCard}
                            alt="Carteira de Vacinação Ampliada"
                            style={{ maxWidth: '100%', maxHeight: '80vh', objectFit: 'contain', borderRadius: '8px', boxShadow: '0 10px 40px rgba(0,0,0,0.8)' }}
                        />

                        <div style={{ color: 'white', marginTop: '1.5rem', textAlign: 'center' }}>
                            <div style={{ fontSize: '1.2rem', fontWeight: '600' }}>{selectedPet?.name}</div>
                            <div style={{ fontSize: '0.9rem', opacity: 0.8, marginTop: '4px' }}>
                                Página {selectedPet?.vaccine_card_urls ? selectedPet.vaccine_card_urls.indexOf(expandedVaccineCard) + 1 : 0} de {selectedPet?.vaccine_card_urls?.length || 0}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {selectedPet && (
                <BookingModal
                    isOpen={showBookingModal}
                    onClose={() => setShowBookingModal(false)}
                    onSuccess={() => {
                        setShowBookingModal(false);
                        fetchData(); // Refresh history
                        // Optionally refresh specific history sections if needed
                    }}
                    services={allServices}
                    blocks={scheduleBlocks}
                    initialPetId={selectedPet.id}
                    initialCategory={bookingCategory}
                    initialDate={new Date().toISOString().split('T')[0]}
                />
            )}
            {updateVaccineModalOpen && selectedUpdateVaccine && (
                <div className={styles.modalOverlay} onClick={() => setUpdateVaccineModalOpen(false)} style={{ zIndex: 10000 }}>
                    <div className={styles.modal} onClick={e => e.stopPropagation()} style={{ maxWidth: '400px' }}>
                        <h2 className={styles.title}>Atualizar Vacina</h2>
                        <p style={{ margin: '0 0 1.5rem 0', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
                            Nova aplicação de <strong>{selectedUpdateVaccine.name}</strong>. O registro anterior será mantido no histórico.
                        </p>
                        
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                            <div>
                                <label style={{ display: 'block', marginBottom: '0.25rem', fontSize: '0.85rem' }}>Data da Aplicação *</label>
                                <input type="date" value={vacNewAppDate} onChange={e => setVacNewAppDate(e.target.value)} style={{ width: '100%', padding: '0.5rem', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)', color: 'white' }} />
                            </div>
                            <div>
                                <label style={{ display: 'block', marginBottom: '0.25rem', fontSize: '0.85rem' }}>Data de Vencimento *</label>
                                <input type="date" value={vacNewExpDate} onChange={e => setVacNewExpDate(e.target.value)} style={{ width: '100%', padding: '0.5rem', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)', color: 'white' }} />
                            </div>
                            <div>
                                <label style={{ display: 'block', marginBottom: '0.25rem', fontSize: '0.85rem' }}>Lote (Opcional)</label>
                                <input type="text" value={vacNewBatch} onChange={e => setVacNewBatch(e.target.value)} placeholder="Ex: L12345" style={{ width: '100%', padding: '0.5rem', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)', color: 'white' }} />
                            </div>
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '1rem', marginTop: '2rem' }}>
                            <button onClick={() => setUpdateVaccineModalOpen(false)} style={{ padding: '0.5rem 1rem', background: 'transparent', color: 'var(--text-primary)', border: '1px solid var(--border-color)', borderRadius: '6px', cursor: 'pointer' }}>
                                Cancelar
                            </button>
                            <button onClick={handleSaveVacUpdate} disabled={isSavingVacUpdate} style={{ padding: '0.5rem 1rem', background: 'var(--primary)', color: 'white', border: 'none', borderRadius: '6px', cursor: isSavingVacUpdate ? 'not-allowed' : 'pointer', fontWeight: 'bold' }}>
                                {isSavingVacUpdate ? 'Salvando...' : 'Salvar Nova Aplicação'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Modal de Seleção de Período para Relatório de Serviço (Banho e Tosa, Creche, Hospedagem) */}
            {serviceReportModalOpen && selectedPet && (
                <div className={styles.modalOverlay} onClick={() => setServiceReportModalOpen(false)} style={{ zIndex: 10000 }}>
                    <div className={styles.modal} onClick={e => e.stopPropagation()} style={{ maxWidth: '480px', width: '90%' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                <span style={{ fontSize: '1.5rem' }}>
                                    {serviceReportCategory === 'Banho e Tosa' ? '🚿' : serviceReportCategory === 'Creche' ? '🎾' : '🏨'}
                                </span>
                                <div>
                                    <h2 className={styles.title} style={{ margin: 0, fontSize: '1.2rem' }}>
                                        Relatório em PDF
                                    </h2>
                                    <span style={{ fontSize: '0.85rem', color: 'var(--primary)', fontWeight: 600 }}>
                                        {serviceReportCategory} • {selectedPet.name}
                                    </span>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setServiceReportModalOpen(false)}
                                style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', fontSize: '1.5rem', cursor: 'pointer', lineHeight: 1 }}
                            >
                                ×
                            </button>
                        </div>

                        <p style={{ margin: '0 0 1rem 0', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                            Selecione o período dos atendimentos que deseja incluir no relatório em PDF:
                        </p>

                        {/* Atalhos rápidos de período */}
                        <div style={{ marginBottom: '1.25rem' }}>
                            <label style={{ display: 'block', marginBottom: '0.4rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                                Atalhos de Período
                            </label>
                            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                                <button
                                    type="button"
                                    onClick={() => handleQuickDateRange('current_month')}
                                    style={{ padding: '0.35rem 0.65rem', borderRadius: '6px', fontSize: '0.75rem', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', cursor: 'pointer' }}
                                >
                                    Mês Atual
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleQuickDateRange('last_month')}
                                    style={{ padding: '0.35rem 0.65rem', borderRadius: '6px', fontSize: '0.75rem', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', cursor: 'pointer' }}
                                >
                                    Mês Anterior
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleQuickDateRange('last_30_days')}
                                    style={{ padding: '0.35rem 0.65rem', borderRadius: '6px', fontSize: '0.75rem', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', cursor: 'pointer' }}
                                >
                                    Últimos 30 Dias
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleQuickDateRange('current_year')}
                                    style={{ padding: '0.35rem 0.65rem', borderRadius: '6px', fontSize: '0.75rem', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', cursor: 'pointer' }}
                                >
                                    Ano Atual
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleQuickDateRange('all')}
                                    style={{ padding: '0.35rem 0.65rem', borderRadius: '6px', fontSize: '0.75rem', background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', cursor: 'pointer' }}
                                >
                                    Todo o Histórico
                                </button>
                            </div>
                        </div>

                        {/* Campos de Data Inicial e Final */}
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', marginBottom: '1.5rem' }}>
                            <div>
                                <label style={{ display: 'block', marginBottom: '0.3rem', fontSize: '0.85rem', fontWeight: 600 }}>
                                    Data Inicial *
                                </label>
                                <input
                                    type="date"
                                    value={serviceReportStartDate}
                                    onChange={e => setServiceReportStartDate(e.target.value)}
                                    style={{ width: '100%', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)', color: 'white' }}
                                />
                            </div>
                            <div>
                                <label style={{ display: 'block', marginBottom: '0.3rem', fontSize: '0.85rem', fontWeight: 600 }}>
                                    Data Final *
                                </label>
                                <input
                                    type="date"
                                    value={serviceReportEndDate}
                                    onChange={e => setServiceReportEndDate(e.target.value)}
                                    style={{ width: '100%', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-color)', background: 'var(--bg-primary)', color: 'white' }}
                                />
                            </div>
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
                            <button
                                type="button"
                                onClick={() => setServiceReportModalOpen(false)}
                                style={{ padding: '0.55rem 1.1rem', background: 'transparent', color: 'var(--text-primary)', border: '1px solid var(--border-color)', borderRadius: '6px', cursor: 'pointer' }}
                            >
                                Cancelar
                            </button>
                            <button
                                type="button"
                                onClick={handleGenerateServiceReport}
                                disabled={isGeneratingServiceReport}
                                style={{
                                    padding: '0.55rem 1.25rem',
                                    background: 'var(--primary)',
                                    color: 'white',
                                    border: 'none',
                                    borderRadius: '6px',
                                    cursor: isGeneratingServiceReport ? 'not-allowed' : 'pointer',
                                    fontWeight: 'bold',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '0.5rem'
                                }}
                            >
                                {isGeneratingServiceReport ? 'Gerando PDF...' : '📥 Gerar Relatório PDF'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
            {editingHistoryAppointment && selectedPet && (
                <EditAppointmentModal
                    appointment={{
                        ...editingHistoryAppointment.appt,
                        pet_id: editingHistoryAppointment.appt.pet_id || selectedPet.id,
                        pets: { name: selectedPet.name }
                    }}
                    onClose={() => setEditingHistoryAppointment(null)}
                    onSave={async () => {
                        const cat = editingHistoryAppointment.category
                        const updated = await getPetAppointments(selectedPet.id, cat)
                        if (cat === 'Banho e Tosa') setBathHistory(updated)
                        else if (cat === 'Creche') setCrecheHistory(updated)
                        else if (cat === 'Hospedagem') setHotelHistory(updated)
                        setEditingHistoryAppointment(null)
                    }}
                />
            )}
        </div>
    )
}

export default function PetsPage() {
    return (
        <Suspense fallback={<div>Carregando...</div>}>
            <PetsContent />
        </Suspense>
    )
}
