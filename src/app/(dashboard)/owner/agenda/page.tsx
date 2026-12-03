'use client'
/* eslint-disable react-hooks/exhaustive-deps */

import { useState, useEffect, useCallback, useActionState } from 'react'
import { useRouter } from 'next/navigation'
import styles from './page.module.css'
import { createClient } from '@/lib/supabase/client'
import {
    createAppointment,
    updateAppointment,
    deleteAppointment,
    updateChecklist,
    updateAppointmentStatus,
    updatePetPreferences
} from '@/app/actions/appointment'
import { searchPets } from '@/app/actions/pet'
import { checkInAppointment, checkOutAppointment } from '@/app/actions/checkInOut'
import {
    createScheduleBlock,
    deleteScheduleBlock
} from '@/app/actions/schedule'
import DateRangeFilter, { DateRange, getDateRange } from '@/components/DateRangeFilter'
import PaymentControls from '@/components/PaymentControls'
import EditAppointmentModal from '@/components/EditAppointmentModal'
import BookingModal from '@/components/BookingModal'
import { Package, Printer } from 'lucide-react'
import { printThermalTicket } from '@/utils/printThermalTicket'
import PetPreferencesBadges from '@/components/PetPreferencesBadges'

interface Customer {
    id?: string
    name: string
    phone_1?: string | null
    phone_2?: string | null
    address?: string | null
    neighborhood?: string | null
    city?: string | null
}

interface Pet {
    id: string
    name: string
    species: string
    breed: string | null
    color?: string | null
    size?: string | null
    weight_kg?: number | null
    birth_date?: string | null
    customers: Customer | null
    perfume_allowed: boolean
    accessories_allowed: boolean
    special_care: string | null
    medical_notes?: string | null
    allergies?: string | null
    existing_conditions?: string | null
    temperament?: string | null
    is_adapted?: boolean
}

interface ServiceCategory {
    id: string
    name: string
    color: string
    icon: string
}

interface Service {
    id: string
    name: string
    duration_minutes?: number
    base_price: number
    category_id: string
    category?: string
    target_species?: string
    service_categories?: ServiceCategory
    scheduling_rules?: { day: number, species: string[] }[]
}

interface Appointment {
    id: string
    pet_id: string
    service_id: string
    scheduled_at: string
    status: 'pending' | 'confirmed' | 'in_progress' | 'done' | 'cancelled'
    checklist: any
    notes: string | null
    actual_check_in: string | null
    actual_check_out: string | null
    check_in_date?: string | null
    check_out_date?: string | null
    check_out_time?: string | null
    pets: Pet | null
    services: Service | null
    calculated_price?: number | null
    final_price?: number | null
    discount_percent?: number | null
    payment_status?: string | null
    payment_method?: string | null
    paid_at?: string | null
    package_credit_id?: string | null
    package_slot_id?: string | null
    package_usage_index?: number | null
    has_taxi?: boolean
    taxi_fee?: number
    has_extras?: boolean
    extras_fee?: number | null
    extras?: any
    package_credits?: {
        total_quantity: number
        used_quantity: number
        customer_packages?: {
            id?: string,
            payment_status: string,
            payment_method: string,
            calculated_price: number,
            total_paid: number,
            discount_percent?: number | null,
            purchased_at: string,
            paid_at?: string | null,
            has_taxi: boolean,
            taxi_fee: number
        }
    } | null
    package_schedule_slots?: {
        customer_packages?: {
            id?: string,
            payment_status: string,
            payment_method: string,
            calculated_price: number,
            total_paid: number,
            discount_percent?: number | null,
            purchased_at: string,
            paid_at?: string | null,
            has_taxi: boolean,
            taxi_fee: number
        }
    } | null
}

interface ScheduleBlock {
    id: string
    start_at: string
    end_at: string
    reason: string
    allowed_species?: string[] | null
}

function normalizeChecklist(raw: any[] | undefined): { text: string, completed: boolean, completed_at: string | null }[] {
    if (!raw || raw.length === 0) return []
    return raw.map((item: any) => ({
        text: item.text || item.label || item.item || 'Item',
        completed: item.completed ?? item.checked ?? item.done ?? false,
        completed_at: item.completed_at || null
    }))
}

const initialState = { message: '', success: false }

export default function AgendaPage() {
    const supabase = createClient()
    const router = useRouter()

    // Data State
    const [appointments, setAppointments] = useState<Appointment[]>([])
    const [blocks, setBlocks] = useState<ScheduleBlock[]>([])
    const [pets, setPets] = useState<Pet[]>([])
    const [services, setServices] = useState<Service[]>([])

    // UI State
    const [todayStr] = useState(() => {
        const d = new Date()
        const y = d.getFullYear()
        const m = (d.getMonth() + 1).toString().padStart(2, '0')
        const day = d.getDate().toString().padStart(2, '0')
        return `${y}-${m}-${day}`
    })

    const [selectedDate, setSelectedDate] = useState<string>(todayStr)
    const [viewMode, setViewMode] = useState<'day' | 'week' | 'month'>('month')
    const [loading, setLoading] = useState(true)
    const [searchTerm, setSearchTerm] = useState('')

    const [categoryFilter, setCategoryFilter] = useState<string>('')

    // Modal State
    const [showNewModal, setShowNewModal] = useState(false)
    const [showDetailModal, setShowDetailModal] = useState(false)
    const [showBlockModal, setShowBlockModal] = useState(false)

    // Selection State
    const [selectedHourSlot, setSelectedHourSlot] = useState<string | null>(null)
    const [preSelectedPetId, setPreSelectedPetId] = useState<string | null>(null)
    const [preSelectedServiceId, setPreSelectedServiceId] = useState<string | null>(null)
    const [selectedServiceId, setSelectedServiceId] = useState<string>('')
    const [selectedAppointment, setSelectedAppointment] = useState<Appointment | null>(null)
    const [editingAppointment, setEditingAppointment] = useState<Appointment | null>(null)
    const [isEditing, setIsEditing] = useState(false)

    const [blockState, blockAction, isBlockPending] = useActionState(createScheduleBlock, initialState)

    // Checklist State (Still needed for detail modal)
    const [currentChecklist, setCurrentChecklist] = useState<any[]>([])
    const [petAllergies, setPetAllergies] = useState<string>('')
    const [petSpecialCare, setPetSpecialCare] = useState<string>('')

    // Debug state change
    useEffect(() => {
        if (blockState.message) {
            console.log('[Agenda] blockState updated:', blockState)
        }
    }, [blockState])

    const fetchData = useCallback(async () => {
        try {
            const { data: { user } } = await supabase.auth.getUser()
            if (!user) return

            const { data: profile } = await supabase.from('profiles').select('org_id').eq('id', user.id).single()
            if (!profile?.org_id) return

            // Load Metadata (Limited to 30 most recent initially)
            if (pets.length === 0) {
                const { data: p } = await supabase
                    .from('pets')
                    .select('id, name, species, breed, customers(name), perfume_allowed, accessories_allowed, special_care, is_adapted')
                    .order('created_at', { ascending: false })
                    .limit(30)
                if (p) setPets(p as any)

                const { data: s } = await supabase
                    .from('services')
                    .select('id, name, duration_minutes, base_price, category_id, target_species, scheduling_rules, service_categories (id, name, color, icon)')
                    .eq('org_id', profile.org_id)
                    .neq('is_active', false)
                    .order('name')

                if (s) setServices(s as unknown as Service[])
            }

            // Calculate Date Range based on viewMode
            // Create local date objects to avoid UTC shifting issues
            const [y, m, d] = selectedDate.split('-').map(Number)
            let start = new Date(y, m - 1, d) // 00:00:00 Local Time
            let end = new Date(y, m - 1, d)   // 00:00:00 Local Time

            if (viewMode === 'day') {
                end.setHours(23, 59, 59)
            } else if (viewMode === 'week') {
                const day = start.getDay() // Local day
                const diff = start.getDate() - day + (day === 0 ? -6 : 1) // adjust when day is sunday
                start.setDate(diff) // Set local date to Monday
                // Set end to Sunday
                end = new Date(start) // Copy Monday
                end.setDate(start.getDate() + 6)
                end.setHours(23, 59, 59)
            } else {
                start.setDate(1)
                end = new Date(start.getFullYear(), start.getMonth() + 1, 0)
                end.setHours(23, 59, 59)
            }

            const startDateStr = start.toISOString()
            const endDateStr = end.toISOString()

            // Fetch Blocks
            const { data: blks } = await supabase
                .from('schedule_blocks')
                .select('*')
                .eq('org_id', profile.org_id)
                .lt('start_at', endDateStr)
                .gt('end_at', startDateStr)

            if (blks) setBlocks(blks)

            // Fetch Appointments - Updated for multiday support
            const startDayStr = startDateStr.split('T')[0]
            const endDayStr = endDateStr.split('T')[0]

            // Defensive query: try with package_usage_index, fallback if it doesn't exist yet
            let { data: appts, error } = await supabase
                .from('appointments')
                .select(`
                    id, pet_id, service_id, scheduled_at, status, checklist, notes,
                    calculated_price, has_taxi, taxi_fee, has_extras, extras_fee, extras,
                    final_price, discount_percent, payment_status, payment_method, paid_at,
                    actual_check_in, actual_check_out,
                    check_in_date, check_out_date, check_out_time,
                    package_credit_id, package_slot_id, package_usage_index,
                    package_credits:package_credit_id (
                        total_quantity,
                        used_quantity,
                        customer_packages (
                            id,
                            calculated_price,
                            total_paid,
                            discount_percent,
                            payment_status,
                            payment_method,
                            purchased_at,
                            paid_at,
                            has_taxi,
                            taxi_fee,
                            package_credits (
                                total_quantity
                            )
                        )
                    ),
                    package_schedule_slots:package_slot_id (
                        customer_packages (
                            id,
                            calculated_price,
                            total_paid,
                            discount_percent,
                            payment_status,
                            payment_method,
                            purchased_at,
                            paid_at,
                            has_taxi,
                            taxi_fee
                        )
                    ),
                    pets ( 
                        id, name, species, breed, color, size, weight_kg, birth_date,
                        perfume_allowed, accessories_allowed, special_care, medical_notes, allergies, existing_conditions, temperament, is_adapted,
                        customers ( id, name, phone_1, phone_2, address, neighborhood, city )
                    ),
                    services ( 
                        name, duration_minutes, base_price, category_id,
                        service_categories ( name, color, icon )
                    )
                `)
                .eq('org_id', profile.org_id)
                .or(`and(scheduled_at.gte.${startDateStr},scheduled_at.lte.${endDateStr}),and(check_in_date.lte.${endDayStr},check_out_date.gte.${startDayStr})`)
                .neq('status', 'cancelled')

            if (error && (error.message.includes('package_usage_index') || error.message.includes('check_out_time'))) {
                console.warn('[Agenda] Optional column missing, falling back...')
                const fallback = await supabase
                    .from('appointments')
                    .select(`
                        id, pet_id, service_id, scheduled_at, status, checklist, notes,
                        calculated_price, has_taxi, taxi_fee, has_extras, extras_fee, extras,
                        final_price, discount_percent, payment_status, payment_method, paid_at,
                        actual_check_in, actual_check_out,
                        check_in_date, check_out_date,
                        package_credit_id, package_slot_id,
                        package_credits:package_credit_id (
                            total_quantity,
                            used_quantity,
                            customer_packages (
                                id,
                                calculated_price,
                                total_paid,
                                discount_percent,
                                payment_status,
                                payment_method,
                                purchased_at,
                                paid_at,
                                has_taxi,
                                taxi_fee
                            )
                        ),
                        package_schedule_slots:package_slot_id (
                            customer_packages (
                                id,
                                calculated_price,
                                total_paid,
                                discount_percent,
                                payment_status,
                                payment_method,
                                purchased_at,
                                paid_at,
                                has_taxi,
                                taxi_fee
                            )
                        ),
                        pets ( 
                            id, name, species, breed, color, size, weight_kg, birth_date,
                            perfume_allowed, accessories_allowed, special_care, medical_notes, allergies, existing_conditions, temperament, is_adapted,
                            customers ( id, name, phone_1, phone_2, address, neighborhood, city )
                        ),
                        services ( 
                            name, duration_minutes, base_price, category_id,
                            service_categories ( name, color, icon )
                        )
                    `)
                    .eq('org_id', profile.org_id)
                    .or(`and(scheduled_at.gte.${startDateStr},scheduled_at.lte.${endDateStr}),and(check_in_date.lte.${endDayStr},check_out_date.gte.${startDayStr})`)
                    .neq('status', 'cancelled')
                appts = fallback.data as any
                error = fallback.error
            }

            if (error) console.error(error)
            if (appts) {
                const typedAppts = appts as any[];
                console.log(`[Agenda] Loaded ${typedAppts.length} appointments.`);
                setAppointments(typedAppts as unknown as Appointment[])
            }

        } catch (error) {
            console.error('Error fetching data:', error)
        } finally {
            setLoading(false)
        }
    }, [selectedDate, viewMode, supabase]) // Simplified deps

    useEffect(() => {
        fetchData()
    }, [fetchData])


    useEffect(() => {
        if (blockState.success) {
            setShowBlockModal(false)
            fetchData()
        } else if (blockState.message) {
            alert(blockState.message)
        }
    }, [blockState, fetchData])



    const handleNewAppointment = (date?: string, hour?: number, petId?: string, serviceId?: string) => {
        const finalDate = date || selectedDate
        setSelectedDate(finalDate)
        if (hour) setSelectedHourSlot(hour.toString().padStart(2, '0'))
        if (petId) setPreSelectedPetId(petId)
        if (serviceId) setSelectedServiceId(serviceId)
        else setSelectedServiceId('')

        setShowNewModal(true)
    }

    const handleOpenDetail = (appt: Appointment) => {
        setSelectedAppointment(appt)
        setIsEditing(false)
        setCurrentChecklist(normalizeChecklist(appt.checklist as any[]))
        setPetAllergies(appt.pets?.allergies || '')
        setPetSpecialCare(appt.pets?.special_care || '')
        setShowDetailModal(true)
    }

    const handleDelete = async (id?: string) => {
        const appointmentId = id || selectedAppointment?.id
        if (!appointmentId) return
        
        if (confirm('Tem certeza que deseja cancelar este agendamento?')) {
            const res = await deleteAppointment(appointmentId)
            if (res.success) {
                setShowDetailModal(false)
                fetchData()
            } else {
                alert(res.message)
            }
        }
    }

    const handleSmartAction = async (appt: Appointment, action: 'checkin' | 'checkout' | 'start' | 'noshow' | 'undo_noshow') => {
        let res
        if (action === 'checkin') res = await checkInAppointment(appt.id)
        else if (action === 'checkout') res = await checkOutAppointment(appt.id)
        else if (action === 'start') res = await updateAppointmentStatus(appt.id, 'in_progress')
        else if (action === 'noshow') res = await updateAppointmentStatus(appt.id, 'no_show')
        else if (action === 'undo_noshow') res = await updateAppointmentStatus(appt.id, 'pending')

        if (res?.success) fetchData()
        else alert(res?.message || 'Erro ao atualizar status')
    }

    const getStatusLabel = (status: string) => {
        switch (status) {
            case 'pending': return '⏳ Pendente'
            case 'confirmed': return '✅ Confirmado'
            case 'in_progress': return '🔥 Em Andamento'
            case 'done': return '🏁 Finalizado'
            case 'cancelled': return '❌ Cancelado'
            case 'no_show': return '❌ Falta'
            default: return status
        }
    }

    const handleBlockDelete = async (id: string) => {
        if (confirm('Remover bloqueio?')) {
            await deleteScheduleBlock(id)
            fetchData()
        }
    }

    const handleCreateBlock = async (formData: FormData) => {
        console.log('[Agenda] Creating block...')
        try {
            const res = await createScheduleBlock(null, formData)
            console.log('[Agenda] Block result:', res)
            if (res.success) {
                setShowBlockModal(false)
                fetchData()
            } else {
                alert(res.message)
            }
        } catch (err) {
            console.error('[Agenda] Block error:', err)
            alert('Erro inesperado ao criar bloqueio.')
        }
    }

    const formatTime = (isoString: string) => {
        const date = new Date(isoString)
        // Adjust for timezone offset manually if needed, or rely on browser
        // Simple formatter:
        return date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    }

    const getCheckoutHour = (checkOutTime?: string | null): number => {
        if (checkOutTime && /^\d{2}:\d{2}/.test(checkOutTime)) {
            const h = parseInt(checkOutTime.slice(0, 2), 10)
            if (!isNaN(h)) return h
        }
        return 8
    }

    const renderAppointmentCard = (appt: Appointment) => {
        // Safe access for nested category properties
        const serviceCategory = (appt.services as any)?.service_categories
        const categoryColor = serviceCategory?.color || (Array.isArray(serviceCategory) ? serviceCategory[0]?.color : '#3B82F6')
        const categoryIcon = serviceCategory?.icon || (Array.isArray(serviceCategory) ? serviceCategory[0]?.icon : '📋')

        const serviceNameLower = appt.services?.name?.toLowerCase() || ''
        const isCrecheOrHotel = serviceNameLower.includes('creche') || serviceNameLower.includes('hospedagem') || serviceNameLower.includes('hotel') || serviceNameLower.includes('day care')
        const needsAdaptation = isCrecheOrHotel && appt.pets && !appt.pets.is_adapted

        const isPackage = !!(appt.package_credit_id || appt.package_slot_id)
        const petName = appt.pets?.name || 'Pet Desconhecido'
        const ownerName = appt.pets?.customers?.name || 'Cliente'

        return (
            <div
                key={appt.id}
                className={`${styles.appointmentCard} ${isPackage ? styles.packageCard : ''}`}
                onClick={(e) => { e.stopPropagation(); handleOpenDetail(appt) }}
                style={{
                    minWidth: '300px',
                    borderLeft: `4px solid ${(appt.status as string) === 'no_show' ? '#EF4444' : (needsAdaptation ? '#f1c40f' : categoryColor)}`,
                    backgroundColor: appt.status === 'done' ? 'var(--bg-tertiary)' : (appt.status as string) === 'no_show' ? 'rgba(239, 68, 68, 0.05)' : (isPackage ? 'rgba(155, 89, 182, 0.05)' : (needsAdaptation ? 'rgba(241, 196, 15, 0.05)' : 'var(--bg-secondary)')),
                    opacity: appt.status === 'done' || (appt.status as string) === 'no_show' ? 0.7 : 1
                }}
            >
                {isPackage && (() => {
                    // Usa o total_quantity do crédito específico do appointment (e não a soma de todos os serviços)
                    const pgRaw = appt.package_credits;
                    const pg = Array.isArray(pgRaw) ? pgRaw[0] : pgRaw;
                    const total = pg?.total_quantity || null;
                    // package_usage_index é a posição real (1-based) gravada no banco ao criar o slot
                    const rawIdx = appt.package_usage_index;
                    const idx = rawIdx ? (total ? Math.min(rawIdx, total) : rawIdx) : null;
                    return (
                        <div className={styles.packageHeaderBadge} title={idx ? `Sessão ${idx} de ${total}` : 'Sessão de pacote'}>
                            <Package size={14} style={{ marginRight: '4px' }} />
                            {idx && total ? `Sessão ${idx} de ${total}` : idx ? `Sessão ${idx}` : 'Pacote'}
                        </div>
                    );
                })()}
                <div className={styles.timeDisplay}>
                    {(() => {
                        const isMultiDayStay = !!(appt.check_in_date && appt.check_out_date && appt.check_out_date !== appt.check_in_date)
                        if (isMultiDayStay) {
                            if (selectedDate === appt.check_out_date) {
                                return `📤 Check-out ${appt.check_out_time?.slice(0, 5) || '08:00'}`
                            }
                            if (selectedDate === appt.check_in_date) {
                                return `📥 Check-in ${formatTime(appt.scheduled_at)}`
                            }
                            return '🏠 Hospedado'
                        }
                        return formatTime(appt.scheduled_at)
                    })()}
                </div>
                <div className={styles.cardTop}>
                    <div className={styles.petInfoMain}>
                        <div className={styles.petAvatar}>{appt.pets?.species === 'cat' ? '🐱' : '🐶'}</div>
                        <div className={styles.petDetails}>
                             <div className={styles.petName}>
                                {petName}
                                {appt.has_taxi && (
                                    <span style={{ fontSize: '1rem', marginLeft: '0.4rem' }} title={`Taxi Dog: R$ ${appt.taxi_fee?.toFixed(2)}`}>
                                        🚗
                                    </span>
                                )}
                                {needsAdaptation && (
                                    <span style={{ fontSize: '0.7rem', padding: '0.1rem 0.4rem', background: '#f1c40f', color: '#000', borderRadius: '4px', marginLeft: '0.5rem', fontWeight: 'bold' }}>
                                        ⚠️ Adaptação Pendente
                                    </span>
                                )}
                                <span className={styles.statusBadge}>
                                    {appt.actual_check_in && !appt.actual_check_out ? '🟢 Em Andamento' :
                                        appt.actual_check_out ? '🏁 Finalizado' :
                                            getStatusLabel(appt.status)}
                                </span>
                            </div>
                            <span className={styles.petBreed}>{appt.pets?.breed}</span>
                            <span className={styles.tutorName}>👤 {ownerName}</span>
                        </div>
                    </div>
                </div>

                <div className={styles.serviceLine}>
                    <span style={{ marginRight: '0.25rem' }}>{categoryIcon}</span>
                    {appt.services?.name}
                    <PetPreferencesBadges pet={appt.pets} />
                    {isPackage && (
                        <div className={styles.packageProgressBadge}>
                            {(() => {
                                const pgRaw = appt.package_credits || appt.package_schedule_slots;
                                const pg = Array.isArray(pgRaw) ? pgRaw[0] : pgRaw;
                                const total = pg?.total_quantity;
                                // Usa package_usage_index do banco (confiável) como posição X
                                // Nunca deixa X > total para evitar "5 de 4"
                                const idx = appt.package_usage_index && total
                                    ? Math.min(appt.package_usage_index, total)
                                    : null;
                                if (idx && total) return `Sessão ${idx} de ${total}`;
                                if (total) return `Pacote (${total} sessões)`;
                                return 'Pacote';
                            })()}
                        </div>
                    )}
                </div>
                {(() => {
                    const pgRaw = appt.package_credits || appt.package_schedule_slots;
                    const pg = Array.isArray(pgRaw) ? pgRaw[0] : pgRaw;
                    const cpRaw = pg?.customer_packages;
                    const cp = Array.isArray(cpRaw) ? cpRaw[0] : cpRaw;

                    const cpCalcPrice = Number(cp?.calculated_price || 0);
                    const cpDiscount = Number(cp?.discount_percent || 0);
                    const cpTotalPaid = cp?.total_paid != null ? Number(cp.total_paid) : null;

                    // Determinar preço original imutável do pacote
                    let cpTrueOriginal = cpCalcPrice;
                    if (cpTotalPaid !== null && cpCalcPrice > 0 && cpTotalPaid > 0 && cpCalcPrice > cpTotalPaid) {
                        cpTrueOriginal = cpCalcPrice;
                    } else if (cpDiscount > 0 && cpDiscount < 100) {
                        const paidOrCalc = cpTotalPaid ?? cpCalcPrice;
                        if (paidOrCalc > 0) {
                            cpTrueOriginal = parseFloat((paidOrCalc / (1 - cpDiscount / 100)).toFixed(2));
                        }
                    }
                    const cpEffectiveTotal = cpTotalPaid !== null ? cpTotalPaid : (cpDiscount > 0 && cpTrueOriginal > 0 ? Number((cpTrueOriginal * (1 - cpDiscount / 100)).toFixed(2)) : cpTrueOriginal);

                    return (
                        <PaymentControls
                            appointmentId={appt.id}
                            calculatedPrice={appt.calculated_price ?? (appt.services as any)?.base_price ?? null}
                            finalPrice={appt.final_price ?? null}
                            taxiFee={(appt.has_taxi || Number(appt.taxi_fee || 0) > 0) ? Number(appt.taxi_fee || 0) : 0}
                            discountPercent={isPackage ? (cp?.discount_percent ?? null) : (appt.discount_percent ?? null)}
                            paymentStatus={isPackage ? (cp?.payment_status || 'pending') : (appt.payment_status || 'pending')}
                            paymentMethod={(cp?.payment_method || appt.payment_method) ?? null}
                            packageTotal={cpEffectiveTotal || cpTrueOriginal || null}
                            packageOriginalPrice={cpTrueOriginal || null}
                            packageDiscountPercent={cp?.discount_percent ?? null}
                            packageMethod={cp?.payment_method ?? null}
                            packageDate={cp?.purchased_at ?? null}
                            packagePaidAt={cp?.paid_at ?? null}
                            packageHasTaxi={cp?.has_taxi ?? false}
                            packageTaxiFee={cp?.taxi_fee ?? 0}
                            customerPackageId={cp?.id ?? null}
                            onUpdate={() => fetchData()}
                            compact
                            isPackage={isPackage}
                            hasExtras={appt.has_extras}
                            extrasFee={appt.extras_fee}
                            extras={appt.extras}
                            apptPaymentStatus={appt.payment_status}
                            apptPaymentMethod={appt.payment_method}
                            apptPaidAt={appt.paid_at ?? null}
                            packagePaymentStatus={cp?.payment_status ?? null}
                        />
                    );
                })()}

                <div className={styles.quickActions}>
                    {!appt.actual_check_in && (appt.status as string) !== 'no_show' && (
                        <button className={styles.actionBtn} onClick={(e) => { e.stopPropagation(); handleSmartAction(appt, 'checkin') }}>Entrada ➡️</button>
                    )}
                    {appt.actual_check_in && !appt.actual_check_out && (
                        <button className={styles.actionBtn} onClick={(e) => { e.stopPropagation(); handleSmartAction(appt, 'checkout') }}>Saída ⬅️</button>
                    )}
                    {!appt.actual_check_in && appt.status !== 'done' && (appt.status as string) !== 'no_show' && (
                        <button className={styles.actionBtn} style={{ background: 'transparent', color: '#EF4444' }} onClick={(e) => { e.stopPropagation(); handleSmartAction(appt, 'noshow') }}>Falta ❌</button>
                    )}
                    {(appt.status as string) === 'no_show' && (
                        <button className={styles.actionBtn} style={{ background: 'transparent', color: '#8B5CF6' }} onClick={(e) => { e.stopPropagation(); handleSmartAction(appt, 'undo_noshow') }}>Desfazer Falta ↩️</button>
                    )}
                    <div className={styles.cardTopActions}>
                        <button
                            className={styles.quickEditBtn}
                            onClick={(e) => {
                                e.stopPropagation();
                                printThermalTicket(appt as any, supabase);
                            }}
                            title="Imprimir Comanda (58mm)"
                        >
                            🖨️
                        </button>
                        <button className={styles.quickEditBtn} onClick={(e) => { e.stopPropagation(); setEditingAppointment(appt); }} title="Editar">✏️</button>
                        <button className={styles.quickDeleteBtn} onClick={(e) => { e.stopPropagation(); handleDelete(appt.id); }} title="Excluir">🗑️</button>
                    </div>
                    <button className={styles.detailBtn} onClick={(e) => { e.stopPropagation(); handleOpenDetail(appt) }}>Detalhes</button>
                </div>
            </div>
        )
    }

    const renderDayView = () => {
        const hours = Array.from({ length: 11 }, (_, i) => i + 8) // 08h to 18h
        return (
            <div className={styles.dayGrid}>
                {hours.map(h => {
                    const timeStr = `${h.toString().padStart(2, '0')}:00`
                    const slotAppts = appointments.filter(a => {
                        const isMultiday = !!(a.check_in_date && a.check_out_date)
                        const apptDateStr = new Date(a.scheduled_at).toLocaleDateString('en-CA')
                        const matchesDay = isMultiday
                            ? (selectedDate >= a.check_in_date! && selectedDate <= a.check_out_date!)
                            : apptDateStr === selectedDate

                        // For multiday, we show them at a "check-in" hour (e.g., 14h) or spread them?
                        // User mentioned indicating them across all relevant days.
                        // If it's the start day, show at scheduled_at hour.
                        // If it's a middle day, maybe show at a default hour or at the top.
                        // Let's stick to showing them if they match the day.
                        // For day view, if it matches the day, we need to decide WHICH hour to show it in.
                        // If it's just a regular service, it has an hour.
                        // If it's hospedagem, it spans days.

                        const d = new Date(a.scheduled_at)
                        const localH = d.getHours()

                        // If it's the start day of a multiday or a single day appointment, 
                        // decide which hour it matches.
                        let hourMatches = localH === h

                        // If scheduled before the first visible hour, show in the first hour
                        if (localH < 8 && h === 8) hourMatches = true
                        // If scheduled after the last visible hour, show in the last hour
                        if (localH > 18 && h === 18) hourMatches = true

                        if (isMultiday && a.check_in_date && a.check_out_date) {
                            if (selectedDate === a.check_out_date && a.check_out_date !== a.check_in_date) {
                                const outH = getCheckoutHour(a.check_out_time)
                                hourMatches = outH === h || (outH < 8 && h === 8) || (outH > 18 && h === 18)
                            } else if (selectedDate > a.check_in_date && selectedDate < a.check_out_date) {
                                hourMatches = h === 8
                            }
                        }

                        const serviceCategory = (a.services as any)?.service_categories
                        const categoryName = Array.isArray(serviceCategory)
                            ? serviceCategory[0]?.name
                            : serviceCategory?.name

                        const matchesCategory = !categoryFilter || categoryName === categoryFilter
                        const matchesSearch = !searchTerm ||
                            a.pets?.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
                            a.pets?.customers?.name?.toLowerCase().includes(searchTerm.toLowerCase())

                        return matchesDay && hourMatches && matchesCategory && matchesSearch
                    })

                    const slotBlocks = blocks.filter(b => {
                        const bStart = new Date(b.start_at)
                        const bEnd = new Date(b.end_at)
                        const [y, m, d] = selectedDate.split('-').map(Number)
                        const slotTime = new Date(y, m - 1, d, h)
                        return slotTime >= bStart && slotTime < bEnd
                    })
                    const isBlocked = slotBlocks.length > 0

                    return (
                        <div key={h} className={`${styles.hourRow} ${isBlocked ? styles.blockedRow : ''}`}>
                            <div className={styles.hourLabel}>{timeStr}</div>
                            <div className={styles.hourContent}>
                                {slotBlocks.map(b => (
                                    <div key={b.id} className={styles.blockedCard}>
                                        🔒 {b.reason}
                                        <button onClick={() => handleBlockDelete(b.id)} style={{ marginLeft: 'auto', background: 'transparent', border: 'none', cursor: 'pointer', color: 'inherit' }}>×</button>
                                    </div>
                                ))}
                                {slotAppts.map(renderAppointmentCard)}
                                <button className={styles.addSlotBtn} onClick={() => handleNewAppointment(selectedDate, h)}>
                                    +
                                </button>
                            </div>
                        </div>
                    )
                })}
            </div>
        )
    }

    const renderWeekView = () => {
        const weekDays = Array.from({ length: 7 }, (_, i) => {
            const [y, m, d] = selectedDate.split('-').map(Number)
            const date = new Date(y, m - 1, d)
            const day = date.getDay()
            const diff = date.getDate() - day + (day === 0 ? -6 : 1) + i
            date.setDate(diff)
            return date
        })
        const hours = Array.from({ length: 11 }, (_, i) => i + 8)

        return (
            <div className={styles.weekGrid}>
                <div className={styles.weekHeaderCell}>Hora</div>
                {weekDays.map(d => {
                    const dateStr = d.toISOString().split('T')[0]
                    const isToday = dateStr === todayStr
                    return (
                        <div key={d.toISOString()} className={`${styles.weekHeaderCell} ${isToday ? styles.today : ''}`} style={{ fontWeight: dateStr === selectedDate ? 'bold' : 'normal', color: dateStr === selectedDate ? 'var(--primary)' : 'inherit' }}>
                            <div>{d.toLocaleDateString('pt-BR', { weekday: 'short' })}</div>
                            <div>{d.getDate()}</div>
                        </div>
                    )
                })}

                {hours.map(h => (
                    <div key={h} style={{ display: 'contents' }}>
                        <div className={styles.weekTimeCell}>{h}:00</div>
                        {weekDays.map(d => {
                            const dateStr = d.toISOString().split('T')[0]
                            const slotAppts = appointments.filter(a => {
                                const isMultiday = !!(a.check_in_date && a.check_out_date)
                                const apptDateStr = new Date(a.scheduled_at).toLocaleDateString('en-CA')
                                const matchesDay = isMultiday
                                    ? (dateStr >= a.check_in_date! && dateStr <= a.check_out_date!)
                                    : apptDateStr === dateStr

                                const ad = new Date(a.scheduled_at)
                                const localH = ad.getHours()
                                let hourMatches = localH === h

                                // Boundary check for week view
                                if (localH < 8 && h === 8) hourMatches = true
                                if (localH > 18 && h === 18) hourMatches = true

                                if (isMultiday && a.check_in_date && a.check_out_date) {
                                    if (dateStr === a.check_out_date && a.check_out_date !== a.check_in_date) {
                                        const outH = getCheckoutHour(a.check_out_time)
                                        hourMatches = outH === h || (outH < 8 && h === 8) || (outH > 18 && h === 18)
                                    } else if (dateStr > a.check_in_date && dateStr < a.check_out_date) {
                                        hourMatches = h === 8 // Middle days at 8 AM
                                    }
                                }

                                const serviceCategory = (a.services as any)?.service_categories
                                const categoryName = Array.isArray(serviceCategory)
                                    ? serviceCategory[0]?.name
                                    : serviceCategory?.name

                                const matchesCategory = !categoryFilter || categoryName === categoryFilter
                                const matchesSearch = !searchTerm ||
                                    a.pets?.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
                                    a.pets?.customers?.name?.toLowerCase().includes(searchTerm.toLowerCase())

                                return matchesDay && hourMatches && matchesCategory && matchesSearch
                            })
                            const [y, m, dayNum] = dateStr.split('-').map(Number)
                            const slotTime = new Date(y, m - 1, dayNum, h)
                            const slotBlocks = blocks.filter(b => {
                                const bStart = new Date(b.start_at)
                                const bEnd = new Date(b.end_at)
                                return slotTime >= bStart && slotTime < bEnd
                            })
                            const isBlocked = slotBlocks.length > 0

                            const isToday = dateStr === todayStr
                            return (
                                <div
                                    key={`${dateStr}-${h}`}
                                    className={`${styles.weekCell} ${isBlocked ? styles.blockedCell : ''} ${isToday ? styles.today : ''}`}
                                    onClick={() => { setSelectedDate(dateStr); setViewMode('day') }}
                                >
                                    {isBlocked && <div className={styles.weekBlockIndicator}>🔒</div>}
                                    {slotAppts.map(appt => {
                                        const serviceCategory = (appt.services as any)?.service_categories
                                        const categoryColor = serviceCategory?.color || (Array.isArray(serviceCategory) ? serviceCategory[0]?.color : '#3B82F6')
                                        const petName = appt.pets?.name || 'Pet'
                                        const isCheckoutDay = !!(appt.check_in_date && appt.check_out_date && appt.check_out_date !== appt.check_in_date && dateStr === appt.check_out_date)
                                        const outLabel = appt.check_out_time?.slice(0, 5) || '08:00'
                                        return (
                                            <div
                                                key={appt.id}
                                                className={styles.weekEventPill}
                                                style={{ backgroundColor: categoryColor }}
                                                title={`${petName} - ${appt.services?.name}${isCheckoutDay ? ` (Check-out ${outLabel})` : ''}`}
                                            >
                                                {isCheckoutDay ? `📤 ${outLabel} ` : ''}{petName}
                                                <div className={styles.pillActions}>
                                                    <button className={styles.quickPillBtn} onClick={(e) => { e.stopPropagation(); setEditingAppointment(appt); }}>✏️</button>
                                                    <button className={styles.quickPillBtn} onClick={(e) => { e.stopPropagation(); handleDelete(appt.id); }}>🗑️</button>
                                                </div>
                                            </div>
                                        )
                                    })}
                                </div>
                            )
                        })}
                    </div>
                ))}
            </div>
        )
    }

    const renderMonthView = () => {
        // Simple month view implementation
        const year = new Date(selectedDate).getFullYear()
        const month = new Date(selectedDate).getMonth()
        const firstDay = new Date(year, month, 1)
        const daysInMonth = new Date(year, month + 1, 0).getDate()

        const days = Array.from({ length: daysInMonth }, (_, i) => i + 1)

        return (
            <div className={styles.monthGrid}>
                {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map(d => <div key={d} className={styles.monthHeader}>{d}</div>)}
                {Array.from({ length: firstDay.getDay() }).map((_, i) => <div key={`empty-${i}`} />)}
                {days.map(day => {
                    const dateStr = `${year}-${(month + 1).toString().padStart(2, '0')}-${day.toString().padStart(2, '0')}`
                    const dayAppts = appointments.filter(a => {
                        const isMultiday = !!(a.check_in_date && a.check_out_date)
                        const apptDateStr = new Date(a.scheduled_at).toLocaleDateString('en-CA')
                        const matchesDay = isMultiday
                            ? (dateStr >= a.check_in_date! && dateStr <= a.check_out_date!)
                            : apptDateStr === dateStr

                        const serviceCategory = (a.services as any)?.service_categories
                        const categoryName = Array.isArray(serviceCategory)
                            ? serviceCategory[0]?.name
                            : serviceCategory?.name

                        const matchesCategory = !categoryFilter || categoryName === categoryFilter
                        const matchesSearch = !searchTerm ||
                            a.pets?.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
                            a.pets?.customers?.name?.toLowerCase().includes(searchTerm.toLowerCase())

                        return matchesDay && matchesCategory && matchesSearch
                    })
                    const isToday = dateStr === todayStr
                    return (
                        <div key={day} className={`${styles.monthCell} ${isToday ? styles.today : ''}`} onClick={() => { setSelectedDate(dateStr); setViewMode('day') }}>
                            <div className={styles.monthDate}>{day}</div>
                            {dayAppts.map((appt, idx) => {
                                const serviceCategory = (appt.services as any)?.service_categories
                                const categoryColor = serviceCategory?.color || (Array.isArray(serviceCategory) ? serviceCategory[0]?.color : '#3B82F6')
                                const petName = appt.pets?.name || 'Pet'
                                return (
                                    <div
                                        key={appt.id}
                                        className={styles.monthEventDot}
                                        style={{ borderLeftColor: categoryColor }}
                                        title={`${petName} - ${appt.services?.name}`}
                                    >
                                        {petName}
                                        <div className={styles.pillActions}>
                                            <button className={styles.quickPillBtn} onClick={(e) => { e.stopPropagation(); setEditingAppointment(appt); }}>✏️</button>
                                            <button className={styles.quickPillBtn} onClick={(e) => { e.stopPropagation(); handleDelete(appt.id); }}>🗑️</button>
                                        </div>
                                    </div>
                                )
                            })}
                        </div>
                    )
                })}
            </div>
        )
    }

    return (
        <div className={styles.container}>
            <div className={styles.header}>
                <h1 className={styles.title}>Agenda</h1>
                <div className={styles.actionGroup}>
                    <select className={styles.select} value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
                        <option value="">Filtro...</option>
                        {Array.from(new Set(services.flatMap(s => {
                            const sc = (s as any).service_categories
                            const name = Array.isArray(sc) ? sc[0]?.name : sc?.name
                            return name ? [name] : []
                        }))).map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                    <div style={{ display: 'flex', gap: '1rem', width: '100%' }}>
                        <button className={styles.actionButton} style={{ flex: 1 }} onClick={() => handleNewAppointment()}>+ Agendar</button>
                        <button className={styles.secondaryButton} style={{ flex: 1 }} onClick={() => setShowBlockModal(true)}>Bloquear</button>
                    </div>
                </div>
            </div>

            <div className={styles.toolbar}>
                <div className={styles.viewToggle}>
                    <button className={viewMode === 'day' ? `${styles.viewBtn} ${styles.viewBtnActive}` : styles.viewBtn} onClick={() => setViewMode('day')}>Dia</button>
                    <button className={viewMode === 'week' ? `${styles.viewBtn} ${styles.viewBtnActive}` : styles.viewBtn} onClick={() => setViewMode('week')}>Semana</button>
                    <button className={viewMode === 'month' ? `${styles.viewBtn} ${styles.viewBtnActive}` : styles.viewBtn} onClick={() => setViewMode('month')}>Mês</button>
                </div>

                <div className={styles.legend}>
                    <div className={styles.legendItem}>
                        <div className={styles.legendColor} style={{ backgroundColor: '#3B82F6' }} />
                        <span>Banho e Tosa</span>
                    </div>
                    <div className={styles.legendItem}>
                        <div className={styles.legendColor} style={{ backgroundColor: '#F59E0B' }} />
                        <span>Hospedagem</span>
                    </div>
                    <div className={styles.legendItem}>
                        <div className={styles.legendColor} style={{ backgroundColor: '#10B981' }} />
                        <span>Creche</span>
                    </div>
                </div>

                <div className={styles.dateNav}>
                    <button className={styles.navBtn} onClick={() => {
                        const d = new Date(selectedDate)
                        d.setDate(d.getDate() - 1)
                        setSelectedDate(d.toISOString().split('T')[0])
                    }}>◀</button>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <input type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} className={styles.dateInput} style={{ color: selectedDate === todayStr ? 'var(--primary)' : 'inherit' }} />
                        {selectedDate === todayStr && (
                            <span style={{ fontSize: '0.75rem', background: 'var(--primary)', color: 'white', padding: '0.2rem 0.5rem', borderRadius: '12px', fontWeight: 'bold' }}>Hoje</span>
                        )}
                    </div>
                    <button className={styles.navBtn} onClick={() => {
                        const d = new Date(selectedDate)
                        d.setDate(d.getDate() + 1)
                        setSelectedDate(d.toISOString().split('T')[0])
                    }}>▶</button>
                </div>
            </div>

            {loading ? <div className={styles.loading}>Carregando agenda...</div> : (
                <>
                    {viewMode === 'day' && renderDayView()}
                    {viewMode === 'week' && renderWeekView()}
                    {viewMode === 'month' && renderMonthView()}
                </>
            )}

            {/* Booking Modal */}
            <BookingModal
                isOpen={showNewModal}
                onClose={() => setShowNewModal(false)}
                onSuccess={fetchData}
                services={services}
                initialDate={selectedDate}
                initialPetId={preSelectedPetId || ''}
                initialServiceId={selectedServiceId}
                initialHour={selectedHourSlot || ''}
                blocks={blocks}
            />

            {/* Detail/Edit Modal */}
            {showDetailModal && selectedAppointment && (
                <div className={styles.modalOverlay} onClick={() => setShowDetailModal(false)}>
                    <div className={styles.modal} onClick={e => e.stopPropagation()}>
                        <div className={styles.modalHeader}>
                            <h2 className={styles.modalTitle}>Detalhes do Agendamento</h2>
                            <div className={styles.modalTools}>
                                    <button
                                        className={styles.editBtnSmall}
                                        style={{ background: '#2563eb', color: '#fff', border: 'none', display: 'flex', alignItems: 'center', gap: '4px' }}
                                        onClick={() => printThermalTicket(selectedAppointment as any, supabase)}
                                        title="Imprimir comanda térmica (58mm)"
                                    >
                                        <Printer size={14} /> Imprimir Ficha
                                    </button>
                                    <button className={styles.editBtnSmall} onClick={() => {
                                        setEditingAppointment(selectedAppointment)
                                        setShowDetailModal(false)
                                    }}>✏️ Editar</button>
                                    <button className={styles.deleteBtnSmall} onClick={() => handleDelete()}>🗑️ Cancelar</button>
                                </div>
                            </div>

                        {selectedAppointment && (
                            <div className={styles.detailContent}>
                                <div className={styles.detailRow}>
                                    <strong>Pet:</strong> {selectedAppointment.pets?.name} ({selectedAppointment.pets?.species === 'cat' ? 'Gato' : 'Cão'})
                                </div>
                                <div className={styles.detailRow}>
                                    <strong>Serviço:</strong> {selectedAppointment.services?.name}
                                </div>
                                {(() => {
                                    const pgRaw = selectedAppointment.package_credits || selectedAppointment.package_schedule_slots;
                                    const pg = Array.isArray(pgRaw) ? pgRaw[0] : pgRaw;
                                    const cpRaw = pg?.customer_packages;
                                    const cp = Array.isArray(cpRaw) ? cpRaw[0] : cpRaw;
                                    const isPkg = !!(selectedAppointment.package_credit_id || selectedAppointment.package_slot_id || cp);
                                    
                                    if (isPkg && cp) {
                                        const cpBase = Number(cp.calculated_price || 0);
                                        const cpDisc = Number(cp.discount_percent || 0);
                                        const cpPaid = cp.total_paid != null ? Number(cp.total_paid) : null;
                                        const cpEffective = cpPaid !== null && (cpPaid > 0 || cpDisc > 0)
                                            ? cpPaid
                                            : (cpDisc > 0 && cpBase > 0 ? Number((cpBase * (1 - cpDisc / 100)).toFixed(2)) : cpBase);
                                        const hasDisc = cpDisc > 0;
                                        
                                        return (
                                            <div className={styles.detailRow}>
                                                <strong>Valor:</strong> Incluso no Pacote (Mensalidade: R$ {cpEffective.toFixed(2)}{hasDisc ? ` com ${cpDisc}% desc.` : ''})
                                            </div>
                                        );
                                    }

                                    return (
                                        <div className={styles.detailRow}>
                                            <strong>Valor:</strong> R$ {(selectedAppointment.final_price ?? selectedAppointment.calculated_price ?? (selectedAppointment.services as any)?.base_price ?? 0).toFixed(2)}
                                        </div>
                                    );
                                })()}
                                <div className={styles.detailRow}>
                                    <strong>Data:</strong> {new Date(selectedAppointment.scheduled_at).toLocaleString('pt-BR')}
                                </div>
                                <div className={styles.detailRow}>
                                    <strong>Status:</strong> {getStatusLabel(selectedAppointment.status)}
                                </div>
                                {selectedAppointment.notes && (
                                    <div className={styles.detailRow}>
                                        <strong>Notas:</strong> {selectedAppointment.notes}
                                    </div>
                                )}

                                {/* Checklist Section */}
                                <div className={styles.checklistSection}>
                                    <h3>Checklist de Atendimento</h3>
                                    {currentChecklist.map((item, idx) => (
                                        <div key={idx} className={styles.checklistItem}>
                                            <input
                                                type="checkbox"
                                                checked={item.completed}
                                                onChange={async (e) => {
                                                    const newList = [...currentChecklist]
                                                    newList[idx].completed = e.target.checked
                                                    newList[idx].completed_at = e.target.checked ? new Date().toISOString() : null
                                                    setCurrentChecklist(newList)
                                                    await updateChecklist(selectedAppointment.id, newList)
                                                    fetchData()
                                                }}
                                            />
                                            <div style={{ display: 'flex', flexDirection: 'column' }}>
                                                <span style={{ textDecoration: item.completed ? 'line-through' : 'none', color: item.completed ? '#94a3b8' : 'inherit' }}>
                                                    {item.text}
                                                </span>
                                                {item.completed && item.completed_at && (
                                                    <span style={{ fontSize: '0.75rem', color: '#10b981' }}>
                                                        Concluído às {new Date(item.completed_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>

                                {/* Preferences Section */}
                                <div className={styles.preferencesParams}>
                                    <h3>Preferências do Pet</h3>
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem', marginBottom: '1rem' }}>
                                        <div className={styles.prefToggle}>
                                            <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
                                                <input
                                                    type="checkbox"
                                                    checked={selectedAppointment.pets?.perfume_allowed !== false}
                                                    onChange={async () => {
                                                        const val = !(selectedAppointment.pets?.perfume_allowed !== false)
                                                        setSelectedAppointment({
                                                            ...selectedAppointment,
                                                            pets: { ...selectedAppointment.pets!, perfume_allowed: val }
                                                        })
                                                        await updatePetPreferences(selectedAppointment.pets!.id, { perfume_allowed: val })
                                                        fetchData()
                                                    }}
                                                /> <span><strong>Perfume:</strong> {selectedAppointment.pets?.perfume_allowed !== false ? 'Permitido' : 'Não Permitido'}</span>
                                            </label>
                                        </div>
                                        <div className={styles.prefToggle}>
                                            <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
                                                <input
                                                    type="checkbox"
                                                    checked={selectedAppointment.pets?.accessories_allowed !== false}
                                                    onChange={async () => {
                                                        const val = !(selectedAppointment.pets?.accessories_allowed !== false)
                                                        setSelectedAppointment({
                                                            ...selectedAppointment,
                                                            pets: { ...selectedAppointment.pets!, accessories_allowed: val }
                                                        })
                                                        await updatePetPreferences(selectedAppointment.pets!.id, { accessories_allowed: val })
                                                        fetchData()
                                                    }}
                                                /> <span><strong>Acessórios/Laços:</strong> {selectedAppointment.pets?.accessories_allowed !== false ? 'Permitido' : 'Não Permitido'}</span>
                                            </label>
                                        </div>
                                    </div>

                                    {/* Alergias */}
                                    <div style={{ marginTop: '0.75rem', background: 'rgba(255, 255, 255, 0.03)', padding: '0.75rem', borderRadius: '6px', border: '1px solid var(--border)' }}>
                                        <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: '#f59e0b', marginBottom: '0.35rem' }}>
                                            ⚠️ Alergias?
                                        </label>
                                        <input
                                            type="text"
                                            className={styles.input}
                                            style={{ width: '100%', fontSize: '0.85rem', padding: '0.5rem 0.75rem' }}
                                            value={petAllergies}
                                            onChange={(e) => setPetAllergies(e.target.value)}
                                            onBlur={async () => {
                                                if (selectedAppointment.pets && petAllergies !== (selectedAppointment.pets.allergies || '')) {
                                                    setSelectedAppointment({
                                                        ...selectedAppointment,
                                                        pets: { ...selectedAppointment.pets, allergies: petAllergies }
                                                    })
                                                    await updatePetPreferences(selectedAppointment.pets.id, { allergies: petAllergies })
                                                    fetchData()
                                                }
                                            }}
                                            placeholder="Possui alergias? Digite aqui (ou deixe em branco se não houver)..."
                                        />
                                    </div>

                                    {/* Outros / Cuidados Especiais */}
                                    <div style={{ marginTop: '0.75rem', background: 'rgba(255, 255, 255, 0.03)', padding: '0.75rem', borderRadius: '6px', border: '1px solid var(--border)' }}>
                                        <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.35rem' }}>
                                            📝 Outros (Cuidados ou Preferências):
                                        </label>
                                        <input
                                            type="text"
                                            className={styles.input}
                                            style={{ width: '100%', fontSize: '0.85rem', padding: '0.5rem 0.75rem' }}
                                            value={petSpecialCare}
                                            onChange={(e) => setPetSpecialCare(e.target.value)}
                                            onBlur={async () => {
                                                if (selectedAppointment.pets && petSpecialCare !== (selectedAppointment.pets.special_care || '')) {
                                                    setSelectedAppointment({
                                                        ...selectedAppointment,
                                                        pets: { ...selectedAppointment.pets, special_care: petSpecialCare }
                                                    })
                                                    await updatePetPreferences(selectedAppointment.pets.id, { special_care: petSpecialCare })
                                                    fetchData()
                                                }
                                            }}
                                            placeholder="Ex: Cuidado com patinha traseira, não usar secador muito quente..."
                                        />
                                    </div>

                                    {selectedAppointment.pets?.existing_conditions && (
                                        <div style={{ marginTop: '0.75rem', background: 'rgba(236, 72, 153, 0.08)', padding: '0.75rem', borderRadius: '6px', border: '1px solid rgba(236, 72, 153, 0.3)' }}>
                                            <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#f9a8d4', marginBottom: '0.2rem' }}>
                                                🩺 Doença Pré-existente (Ficha do Pet):
                                            </div>
                                            <div style={{ fontSize: '0.85rem', color: 'var(--text-primary)' }}>
                                                {selectedAppointment.pets.existing_conditions}
                                            </div>
                                        </div>
                                    )}
                                </div>

                                <div className={styles.detailActions}>
                                    {selectedAppointment.status === 'pending' && (
                                        <button className={styles.confirmBtn} onClick={async () => {
                                            setSelectedAppointment({ ...selectedAppointment, status: 'confirmed' })
                                            await updateAppointmentStatus(selectedAppointment.id, 'confirmed')
                                            fetchData()
                                        }}>Confirmar Agendamento</button>
                                    )}
                                    <button className={styles.closeBtn} onClick={() => setShowDetailModal(false)}>Fechar</button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Block Modal */}
            {showBlockModal && (
                <div className={styles.modalOverlay} onClick={() => setShowBlockModal(false)}>
                    <div className={styles.modal} onClick={e => e.stopPropagation()}>
                        <h2 className={styles.modalTitle}>Novo Bloqueio</h2>
                        <form action={blockAction}>
                            <div className={styles.formGroup}>
                                <label className={styles.label}>Motivo</label>
                                <input name="reason" className={styles.input} required placeholder="Ex: Almoço, Feriado..." />
                            </div>
                            <div className={styles.row}>
                                <div className={styles.formGroup}>
                                    <label className={styles.label}>Início</label>
                                    <input name="start_at" type="datetime-local" className={styles.input} required defaultValue={`${selectedDate}T08:00`} />
                                </div>
                                <div className={styles.formGroup}>
                                    <label className={styles.label}>Fim</label>
                                    <input name="end_at" type="datetime-local" className={styles.input} required defaultValue={`${selectedDate}T18:00`} />
                                </div>
                            </div>

                            <div className={styles.formGroup} style={{ marginTop: '1rem', padding: '1rem', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', background: 'rgba(0,0,0,0.2)' }}>
                                <label className={styles.label} style={{ marginBottom: '0.8rem', display: 'block', color: '#e2e8f0' }}>Restrição de Espécie (Opcional)</label>
                                <div style={{ display: 'flex', gap: '1.5rem' }}>
                                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.95rem', color: '#f1f5f9', cursor: 'pointer' }}>
                                        <input type="checkbox" name="allowed_species[]" value="dog" style={{ accentColor: 'var(--primary)', width: '18px', height: '18px' }} /> 🐶 Permitir Cães
                                    </label>
                                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.95rem', color: '#f1f5f9', cursor: 'pointer' }}>
                                        <input type="checkbox" name="allowed_species[]" value="cat" style={{ accentColor: 'var(--primary)', width: '18px', height: '18px' }} /> 🐱 Permitir Gatos
                                    </label>
                                </div>
                                <small style={{ display: 'block', marginTop: '0.8rem', color: '#94a3b8', fontSize: '0.8rem', fontStyle: 'italic' }}>
                                    ℹ️ Se ambos estiverem desmarcados, bloqueia TUDO. Se marcar um, APENAS esse será permitido.
                                </small>
                            </div>

                            <div className={styles.formGroup} style={{ marginTop: '1rem', padding: '1rem', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', background: 'rgba(0,0,0,0.2)' }}>
                                <label className={styles.label} style={{ marginBottom: '0.8rem', display: 'block', color: '#e2e8f0' }}>Serviços a Bloquear (Opcional)</label>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: '0.8rem' }}>
                                    {Array.from(new Set(services.flatMap(s => {
                                        const sc = (s as any).service_categories
                                        const name = Array.isArray(sc) ? sc[0]?.name : sc?.name
                                        return name ? [name] : []
                                    }))).map(catName => (
                                        <label key={catName} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem', color: '#f1f5f9', cursor: 'pointer' }}>
                                            <input type="checkbox" name="blocked_categories[]" value={catName} style={{ accentColor: 'var(--primary)', width: '16px', height: '16px' }} />
                                            {catName}
                                        </label>
                                    ))}
                                </div>
                                <small style={{ display: 'block', marginTop: '0.8rem', color: '#94a3b8', fontSize: '0.8rem', fontStyle: 'italic' }}>
                                    ℹ️ Deixe desmarcado para bloquear TODOS os serviços. Marque categorias específicas para bloquear APENAS elas.
                                </small>
                            </div>

                            <div className={styles.modalActions}>
                                <button type="button" className={styles.cancelBtn} onClick={() => setShowBlockModal(false)}>Cancelar</button>
                                <button type="submit" className={styles.submitBtn} disabled={isBlockPending}>
                                    {isBlockPending ? 'Bloqueando...' : 'Bloquear'}
                                </button>
                            </div>
                        </form>
                    </div >
                </div >
            )
            }
            {editingAppointment && (
                <EditAppointmentModal
                    appointment={editingAppointment as any}
                    onClose={() => setEditingAppointment(null)}
                    onSave={() => {
                        fetchData()
                        setEditingAppointment(null)
                    }}
                />
            )}
        </div >
    )
}
