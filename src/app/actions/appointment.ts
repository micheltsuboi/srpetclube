'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { createNotification } from './notification'
import { fixPackageUsageIndices } from './fix_data'

interface CreateAppointmentState {
    message: string
    success: boolean
}

export async function createAppointment(prevState: CreateAppointmentState, formData: FormData) {
    const supabase = await createClient()

    // 1. Auth Check
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { message: 'Não autorizado.', success: false }

    const { data: profile } = await supabase
        .from('profiles')
        .select('org_id, role')
        .eq('id', user.id)
        .single()

    if (!profile?.org_id) return { message: 'Organização não encontrada.', success: false }

    const isCustomer = profile.role === 'customer'

    // 2. Extract Data
    let petIds: string[] = []
    const petIdsJson = formData.get('petIds') as string
    if (petIdsJson) {
        try {
            const parsed = JSON.parse(petIdsJson)
            if (Array.isArray(parsed) && parsed.length > 0) {
                petIds = parsed.filter(id => typeof id === 'string' && id.trim().length > 0)
            }
        } catch (e) {
            console.error('Error parsing petIds JSON:', e)
        }
    }
    if (petIds.length === 0) {
        const petIdsAll = formData.getAll('petId') as string[]
        if (petIdsAll && petIdsAll.length > 0) {
            petIds = petIdsAll.filter(id => id && id.trim().length > 0)
        }
    }
    if (petIds.length === 0) {
        const single = formData.get('petId') as string
        if (single && single.trim()) {
            petIds = [single.trim()]
        }
    }

    const serviceId = formData.get('serviceId') as string
    const date = formData.get('date') as string
    const time = formData.get('time') as string
    const notes = formData.get('notes') as string
    const staffId = formData.get('staffId') as string // Optional

    // Hospedagem Specifics
    const checkInDate = formData.get('checkInDate') as string
    const checkOutDate = formData.get('checkOutDate') as string
    const checkOutTimeRaw = ((formData.get('checkOutTime') as string) || '').trim()
    const cleanCheckOutTime = /^\d{2}:\d{2}/.test(checkOutTimeRaw) ? checkOutTimeRaw.slice(0, 5) : '08:00'

    // Taxi Dog Extract
    const rawTaxiFee = parseFloat(formData.get('taxiFee') as string || '0')
    const hasTaxi = formData.get('hasTaxi') === 'true' || rawTaxiFee > 0
    const taxiFee = rawTaxiFee

    // Extras Extract
    const extrasStr = formData.get('extras') as string || '[]'
    let extrasList: Array<{ name: string, price: number }> = []
    try {
        extrasList = JSON.parse(extrasStr)
    } catch (e) {
        console.error('Error parsing extras JSON:', e)
    }
    const hasExtras = extrasList.length > 0
    const extrasFee = extrasList.reduce((sum, item) => sum + (item.price || 0), 0)

    if (petIds.length === 0 || !serviceId) {
        return { message: 'Preencha todos os campos obrigatórios (selecione ao menos um pet e um serviço).', success: false }
    }

    // validate date/time only if NOT Hospedagem or if single day
    if ((!date || !time) && (!checkInDate || !checkOutDate)) {
        return { message: 'Selecione a data ou período.', success: false }
    }

    // Get Service & Category
    const { data: serviceData } = await supabase
        .from('services')
        .select(`
            id, 
            name,
            duration_minutes, 
            base_price,
            category_id,
            checklist_template,
            service_categories (id, name)
        `)
        .eq('id', serviceId)
        .single()

    console.log('[CreateAppointment] Service Data:', serviceData)

    if (!serviceData) return { message: 'Serviço não encontrado.', success: false }

    const serviceAny = serviceData as any
    const categoryName = serviceAny.service_categories?.name
    const isCreche = categoryName === 'Creche'
    const isHospedagem = categoryName === 'Hospedagem'

    // Prepare Date Range / Scheduled At
    let scheduledAt: string
    let checkIn: string | null = null
    let checkOut: string | null = null

    if (isHospedagem && checkInDate && checkOutDate) {
        checkIn = checkInDate
        checkOut = checkOutDate
        const cleanTime = (time && /^\d{2}:\d{2}/.test(time)) ? time.slice(0, 5) : '09:00'
        scheduledAt = new Date(`${checkInDate}T${cleanTime}:00-03:00`).toISOString()
    } else {
        try {
            scheduledAt = new Date(`${date}T${time}:00-03:00`).toISOString()
        } catch (e) {
            return { message: 'Data ou hora inválida.', success: false }
        }
    }

    const successfulPetNames: string[] = []
    const errors: string[] = []

    for (const petId of petIds) {
        // Validate Assessment for Creche/Hospedagem (Only for CUSTOMERS)
        if ((isCreche || isHospedagem) && isCustomer) {
            const { data: assessment } = await supabase
                .from('pet_assessments')
                .select('status')
                .eq('pet_id', petId)
                .single()

            if (!assessment || assessment.status !== 'approved') {
                errors.push(`Pet precisa de avaliação aprovada para ${categoryName}.`)
                continue
            }
        }

        // Get pet data
        const { data: petData, error: petError } = await supabase
            .from('pets')
            .select('id, name, customer_id, weight_kg, species')
            .eq('id', petId)
            .single()

        if (petError || !petData) {
            errors.push(`Pet não encontrado (ID: ${petId}).`)
            continue
        }

        // Check for Schedule Blocks (Conflict Check)
        if (!isHospedagem) {
            const { data: blocks } = await supabase
                .from('schedule_blocks')
                .select('id, reason, allowed_species')
                .eq('org_id', profile.org_id)
                .lte('start_at', scheduledAt)
                .gte('end_at', scheduledAt)

            const blockingBlocks = blocks?.filter(block => {
                const blockTags: string[] = block.allowed_species || []
                const allowedSpecies = blockTags.filter(t => !t.startsWith('blocked_cat_'))
                const blockedCategories = blockTags.filter(t => t.startsWith('blocked_cat_')).map(t => t.replace('blocked_cat_', ''))

                let blockApplies = false
                if (blockedCategories.length > 0) {
                    if (blockedCategories.includes(categoryName || '')) blockApplies = true
                } else {
                    blockApplies = true
                }

                if (blockApplies) {
                    if (allowedSpecies.length > 0) {
                        const species = (petData as any).species || 'dog'
                        return !allowedSpecies.includes(species)
                    } else {
                        return true
                    }
                }
                return false
            })

            if (blockingBlocks && blockingBlocks.length > 0 && !isCreche && !isHospedagem) {
                if (isCustomer) {
                    errors.push(`${petData.name}: conflito com bloqueio (${blockingBlocks[0].reason}).`)
                    continue
                }
            }
        }

        // Verify Credits
        let packageCreditId: string | null = null
        const ignorePackage = formData.get('ignorePackage') === 'true'

        if (!ignorePackage) {
            const { data: creditData } = await supabase.rpc('use_package_credit_for_pet', {
                p_pet_id: petId,
                p_service_id: serviceId
            })

            if (creditData) {
                packageCreditId = creditData
            }
        }

        // Pricing Calculation Logic
        const targetDate = date || checkInDate || new Date().toISOString().split('T')[0]
        const appointmentDayOfWeek = targetDate ? new Date(`${targetDate}T12:00:00`).getDay() : new Date().getDay()
        let calculatedPrice = (serviceData as any).base_price
        const weight = (petData as any).weight_kg ?? (petData as any).weight
        const petSize = (petData as any).size

        // 1. Tentar RPC get_price
        try {
            const { data: rpcPrice, error: rpcErr } = await supabase.rpc('get_price', {
                p_pet_id: petId,
                p_service_id: serviceId,
                p_date: targetDate
            })
            if (!rpcErr && typeof rpcPrice === 'number' && rpcPrice > 0) {
                calculatedPrice = rpcPrice
            }
        } catch (e) {
            console.error('Error calling get_price RPC:', e)
        }

        // 2. Reforço de Matriz de Preço com prioridade estrita para Peso + Dia da Semana
        if (weight !== null && weight !== undefined) {
            const { data: rules } = await supabase
                .from('pricing_matrix')
                .select('*')
                .eq('service_id', serviceId)
                .eq('is_active', true)

            if (rules && rules.length > 0) {
                const matchingRules = rules.filter(r => {
                    if (r.day_of_week !== null && r.day_of_week !== appointmentDayOfWeek) return false
                    const hasWeight = r.weight_min !== null || r.weight_max !== null
                    if (hasWeight) {
                        if (r.weight_min !== null && weight < r.weight_min) return false
                        if (r.weight_max !== null && weight > r.weight_max) return false
                        return true
                    }
                    if (r.size && petSize) return r.size === petSize
                    return false
                }).sort((a, b) => {
                    const aDowWeight = (a.day_of_week !== null && (a.weight_min !== null || a.weight_max !== null)) ? 1 : 0
                    const bDowWeight = (b.day_of_week !== null && (b.weight_min !== null || b.weight_max !== null)) ? 1 : 0
                    if (aDowWeight !== bDowWeight) return bDowWeight - aDowWeight

                    const aDow = a.day_of_week !== null ? 1 : 0
                    const bDow = b.day_of_week !== null ? 1 : 0
                    if (aDow !== bDow) return bDow - aDow

                    const aWeight = (a.weight_min !== null || a.weight_max !== null) ? 1 : 0
                    const bWeight = (b.weight_min !== null || b.weight_max !== null) ? 1 : 0
                    if (aWeight !== bWeight) return bWeight - aWeight

                    return (b.fixed_price || 0) - (a.fixed_price || 0)
                })

                if (matchingRules.length > 0 && matchingRules[0].fixed_price !== null) {
                    calculatedPrice = matchingRules[0].fixed_price
                }
            }
        }

        // Hospedagem Daily Rate Calculation
        let days = 1
        if (isHospedagem && checkIn && checkOut) {
            const start = new Date(checkIn)
            const end = new Date(checkOut)
            start.setHours(12, 0, 0, 0)
            end.setHours(12, 0, 0, 0)

            const diffTime = Math.abs(end.getTime() - start.getTime())
            const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24))
            days = diffDays > 0 ? diffDays : 1
            calculatedPrice = calculatedPrice * days
        }

        const finalChecklist = (serviceAny.checklist_template || []).map((item: string) => ({
            text: item,
            completed: false,
            completed_at: null
        }))

        let packageUsageIndex: number | null = null
        let inheritedHasTaxi = hasTaxi
        let inheritedTaxiFee = taxiFee

        if (packageCreditId) {
            try {
                const { data: creditInfo } = await supabase
                    .from('package_credits')
                    .select(`
                        customer_package_id,
                        customer_packages (
                            has_taxi,
                            taxi_fee
                        )
                    `)
                    .eq('id', packageCreditId)
                    .single()

                if (creditInfo?.customer_package_id) {
                    const pkg = (creditInfo.customer_packages as any)
                    if (pkg?.has_taxi) {
                        inheritedHasTaxi = true
                        inheritedTaxiFee = 0
                    }

                    const { data: siblingCredits } = await supabase
                        .from('package_credits')
                        .select('id')
                        .eq('customer_package_id', creditInfo.customer_package_id)
                    
                    if (siblingCredits && siblingCredits.length > 0) {
                        const creditIds = siblingCredits.map(c => c.id)
                        const { count: totalInPkg } = await supabase
                            .from('appointments')
                            .select('id', { count: 'exact', head: true })
                            .in('package_credit_id', creditIds)
                            .neq('status', 'cancelled')
                            
                        packageUsageIndex = (totalInPkg || 0) + 1
                    } else {
                        packageUsageIndex = 1
                    }
                }
            } catch (e) {
                console.error('Error calculating session index:', e)
            }
        }

        // Se consumiu crédito de pacote: o preço do serviço é coberto pelo pacote (0,00)
        // Se houver extras ou táxi avulso, cobra apenas os extras/táxi
        const finalCalculatedPrice = packageCreditId ? 0 : calculatedPrice
        const finalPriceToCharge = packageCreditId 
            ? ((inheritedHasTaxi ? inheritedTaxiFee : 0) + extrasFee)
            : (calculatedPrice + (inheritedHasTaxi ? inheritedTaxiFee : 0) + extrasFee)
        const paymentStatus = packageCreditId && finalPriceToCharge === 0 ? 'paid' : 'pending'

        // Create Appointment
        const insertPayload: Record<string, any> = {
            org_id: profile.org_id,
            pet_id: petId,
            service_id: serviceId,
            service_category_id: serviceAny.category_id,
            customer_id: petData.customer_id,
            staff_id: staffId || null,
            scheduled_at: scheduledAt,
            notes: notes || null,
            status: 'pending',
            package_credit_id: packageCreditId,
            package_usage_index: packageUsageIndex,
            checklist: finalChecklist,
            check_in_date: checkIn,
            check_out_date: checkOut,
            check_out_time: isHospedagem ? cleanCheckOutTime : null,
            calculated_price: finalCalculatedPrice,
            final_price: finalPriceToCharge,
            has_taxi: inheritedHasTaxi,
            taxi_fee: inheritedTaxiFee,
            has_extras: hasExtras,
            extras_fee: extrasFee,
            extras: extrasList,
            payment_status: paymentStatus,
            paid_at: paymentStatus === 'paid' ? new Date().toISOString() : null,
            discount_percent: 0
        }

        let { error } = await supabase
            .from('appointments')
            .insert(insertPayload)

        if (error && error.message?.includes('check_out_time')) {
            const { check_out_time: _omit, ...fallbackPayload } = insertPayload
            const retry = await supabase.from('appointments').insert(fallbackPayload)
            error = retry.error
        }

        if (error) {
            errors.push(`${petData.name}: erro ao salvar (${error.message})`)
            continue
        }

        successfulPetNames.push(petData.name)

        // Generate Notification
        const formattedDate = date ? new Date(`${date}T12:00:00`).toLocaleDateString('pt-BR') :
            (checkInDate ? new Date(`${checkInDate}T12:00:00`).toLocaleDateString('pt-BR') : '')

        await createNotification({
            org_id: profile.org_id,
            type: 'new_appointment',
            title: 'Novo Agendamento 📅',
            message: `Novo agendamento de ${serviceAny.name} para o pet ${petData.name} em ${formattedDate}.`,
            link: isHospedagem ? '/owner/hospedagem' : (isCreche ? '/owner/creche' : '/owner/agenda')
        })

        await fixPackageUsageIndices(petId)
    }

    revalidatePath('/owner/agenda')
    revalidatePath('/owner/pets')
    revalidatePath('/owner/creche')
    revalidatePath('/owner/banho-tosa')
    revalidatePath('/owner/hospedagem')
    revalidatePath('/owner/financeiro')
    revalidatePath('/owner')

    if (successfulPetNames.length === 0) {
        return { message: errors.join(' | ') || 'Não foi possível criar os agendamentos.', success: false }
    }

    if (successfulPetNames.length === 1) {
        return { 
            message: errors.length > 0 
                ? `Agendamento criado para ${successfulPetNames[0]}, mas ocorreram erros: ${errors.join('; ')}`
                : 'Agendamento criado com sucesso!', 
            success: true 
        }
    }

    return {
        message: `${successfulPetNames.length} agendamentos criados com sucesso para: ${successfulPetNames.join(', ')}!${errors.length > 0 ? ` (Avisos: ${errors.join('; ')})` : ''}`,
        success: true
    }
}

export async function updateAppointmentStatus(id: string, status: string) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { message: 'Não autorizado.', success: false }

    const { error } = await supabase
        .from('appointments')
        .update({ status })
        .eq('id', id)

    if (error) return { message: error.message, success: false }

    // Sync status to package_schedule_slots if it belongs to a package
    await supabase
        .from('package_schedule_slots')
        .update({ status })
        .eq('appointment_id', id)

    revalidatePath('/owner/agenda')
    return { message: 'Status atualizado.', success: true }
}

export async function updateChecklist(id: string, checklist: { text?: string, label?: string, item?: string, completed?: boolean, checked?: boolean, done?: boolean, completed_at?: string | null }[]) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { message: 'Não autorizado.', success: false }

    // Check if appointment is finished? Maybe
    // Just update JSONB
    const { error } = await supabase
        .from('appointments')
        .update({ checklist })
        .eq('id', id)

    if (error) return { message: error.message, success: false }

    revalidatePath('/owner/agenda')
    revalidatePath('/owner/banho-tosa')
    revalidatePath('/owner/creche')
    revalidatePath('/owner/hospedagem')
    return { message: 'Checklist salvo.', success: true }
}

export async function seedServices() {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { message: 'Não autorizado.', success: false }

    const { data: profile } = await supabase.from('profiles').select('org_id').eq('id', user.id).single()
    if (!profile?.org_id) return { message: 'Erro na organização.', success: false }

    const services = [
        { name: 'Banho', base_price: 45.00, category: 'banho', duration_minutes: 60 },
        { name: 'Tosa Higiênica', base_price: 30.00, category: 'tosa', duration_minutes: 30 },
        { name: 'Banho e Tosa', base_price: 80.00, category: 'banho_tosa', duration_minutes: 90 },
        { name: 'Hidratação', base_price: 25.00, category: 'outro', duration_minutes: 30 }
    ]

    for (const service of services) {
        const { count } = await supabase
            .from('services')
            .select('*', { count: 'exact', head: true })
            .eq('org_id', profile.org_id)
            .eq('name', service.name)

        if (count === 0) {
            await supabase.from('services').insert({ ...service, org_id: profile.org_id })
        }
    }

    revalidatePath('/owner/agenda')
    return { message: 'Serviços cadastrados!', success: true }
}

export async function deleteAppointment(id: string) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { message: 'Não autorizado.', success: false }

    // **NOVO**: Buscar se o agendamento usou crédito de pacote
    const { data: appointment } = await supabase
        .from('appointments')
        .select('package_credit_id')
        .eq('id', id)
        .single()

    // Se usou crédito, devolver antes de deletar
    if (appointment?.package_credit_id) {
        await supabase.rpc('return_package_credit', {
            p_credit_id: appointment.package_credit_id
        })
    }

    const { error } = await supabase.from('appointments').delete().eq('id', id)
    if (error) return { message: error.message, success: false }

    revalidatePath('/owner/agenda')
    revalidatePath('/owner/pets')
    return { message: 'Agendamento excluído.', success: true }
}

export async function updateAppointment(prevState: CreateAppointmentState, formData: FormData) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { message: 'Não autorizado.', success: false }

    const id = formData.get('id') as string
    const date = formData.get('date') as string
    const time = formData.get('time') as string
    const serviceId = formData.get('serviceId') as string
    const notes = formData.get('notes') as string
    const checkInDate = formData.get('checkInDate') as string
    const checkOutDate = formData.get('checkOutDate') as string
    const checkOutTimeRaw = ((formData.get('checkOutTime') as string) || '').trim()
    const cleanCheckOutTime = /^\d{2}:\d{2}/.test(checkOutTimeRaw) ? checkOutTimeRaw.slice(0, 5) : '08:00'
    const editActualCheckInOut = formData.get('editActualCheckInOut') === 'true'
    const rawActualCheckIn = ((formData.get('actualCheckIn') as string) || '').trim()
    const rawActualCheckOut = ((formData.get('actualCheckOut') as string) || '').trim()
    const rawTaxiFee = parseFloat(formData.get('taxiFee') as string || '0')
    const hasTaxi = formData.get('hasTaxi') === 'true' || rawTaxiFee > 0
    const taxiFee = rawTaxiFee

    // Extras Extract
    const extrasStr = formData.get('extras') as string || '[]'
    let extrasList: Array<{ name: string, price: number }> = []
    try {
        extrasList = JSON.parse(extrasStr)
    } catch (e) {
        console.error('Error parsing extras JSON:', e)
    }
    const hasExtras = extrasList.length > 0
    const extrasFee = extrasList.reduce((sum, item) => sum + (item.price || 0), 0)

    if (!id || !date || !time || !serviceId) {
        return { message: 'Dados incompletos.', success: false }
    }

    // 1. Fetch current appointment to get pet_id and package link
    const { data: currentAppt } = await supabase
        .from('appointments')
        .select('pet_id, service_id, status, package_credit_id, package_slot_id, payment_status, has_taxi, taxi_fee, has_extras, extras_fee, calculated_price, final_price, discount_percent, discount, check_in_date, check_out_date, actual_check_in, actual_check_out')
        .eq('id', id)
        .single()

    if (!currentAppt) return { message: 'Agendamento não encontrado.', success: false }

    // 2. Fetch service category and base price
    const { data: serviceData } = await supabase
        .from('services')
        .select('category_id, base_price, service_categories(name)')
        .eq('id', serviceId)
        .single()

    const isActuallyHospedagem = (serviceData as any)?.service_categories?.name === 'Hospedagem';

    let scheduledAt: string
    try {
        const cleanTime = (time && /^\d{2}:\d{2}/.test(time)) ? time.slice(0, 5) : '09:00'
        const effectiveDate = (isActuallyHospedagem && checkInDate) ? checkInDate : date
        scheduledAt = new Date(`${effectiveDate}T${cleanTime}:00-03:00`).toISOString()
    } catch (_) {
        return { message: 'Data inválida.', success: false }
    }

    let parsedActualCheckIn: string | null = null
    let parsedActualCheckOut: string | null = null
    if (editActualCheckInOut) {
        const parseLocalDateTime = (raw: string): string | null => {
            if (!raw) return null
            const normalized = raw.length === 16 ? `${raw}:00` : raw
            const withOffset = /(Z|[+-]\d{2}:\d{2})$/.test(normalized) ? normalized : `${normalized}-03:00`
            const parsed = new Date(withOffset)
            if (isNaN(parsed.getTime())) {
                throw new Error('INVALID_DATETIME')
            }
            return parsed.toISOString()
        }
        try {
            parsedActualCheckIn = parseLocalDateTime(rawActualCheckIn)
            parsedActualCheckOut = parseLocalDateTime(rawActualCheckOut)
        } catch {
            return { message: 'Data/hora de check-in ou check-out inválida.', success: false }
        }
        if (parsedActualCheckOut && !parsedActualCheckIn) {
            return { message: 'Informe o check-in real antes de registrar o check-out real.', success: false }
        }
        if (parsedActualCheckIn && parsedActualCheckOut && new Date(parsedActualCheckOut) < new Date(parsedActualCheckIn)) {
            return { message: 'O check-out real não pode ser anterior ao check-in real.', success: false }
        }
        const maxAllowedNow = Date.now() + 15 * 60 * 1000
        if (
            (parsedActualCheckIn && new Date(parsedActualCheckIn).getTime() > maxAllowedNow) ||
            (parsedActualCheckOut && new Date(parsedActualCheckOut).getTime() > maxAllowedNow)
        ) {
            return {
                message: 'Check-in/Check-out Real só pode ser preenchido para entradas/saídas que já aconteceram. Para alterar o horário previsto, use o campo Hora do agendamento.',
                success: false
            }
        }
    }

    // 3. Recalculate price if service changed OR just for safety
    let calculatedPrice = serviceData?.base_price || 0
    
    // Call RPC for dynamic pricing (same as createAppointment)
    const { data: rpcPrice } = await supabase.rpc('get_price', {
        p_pet_id: currentAppt.pet_id,
        p_service_id: serviceId,
        p_date: date || checkInDate || new Date().toISOString().split('T')[0]
    })
    if (rpcPrice) calculatedPrice = rpcPrice

    let days = 1
    if (isActuallyHospedagem && checkInDate && checkOutDate) {
        const start = new Date(checkInDate.includes('T') ? checkInDate : `${checkInDate}T12:00:00`)
        const end = new Date(checkOutDate.includes('T') ? checkOutDate : `${checkOutDate}T12:00:00`)
        start.setHours(12, 0, 0, 0)
        end.setHours(12, 0, 0, 0)

        const diffTime = Math.abs(end.getTime() - start.getTime())
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24))
        days = diffDays > 0 ? diffDays : 1

        calculatedPrice = calculatedPrice * days
    }

    const isPackageAppt = !!(currentAppt.package_credit_id || currentAppt.package_slot_id)
    const finalCalcPrice = isPackageAppt ? 0 : calculatedPrice

    // Preserve existing discount when keeping the same service (e.g., adding Day Use/extra to discounted Hospedagem)
    const serviceChanged = currentAppt.service_id !== serviceId
    const datesChanged = isActuallyHospedagem && (
        (checkInDate || null) !== (currentAppt.check_in_date || null) ||
        (checkOutDate || null) !== (currentAppt.check_out_date || null)
    )
    const taxiChanged = Boolean(hasTaxi) !== Boolean(currentAppt.has_taxi) || Number(taxiFee || 0) !== Number(currentAppt.taxi_fee || 0)
    const extrasChanged = Number(extrasFee || 0) !== Number(currentAppt.extras_fee || 0)

    const preservedDiscountPercent = (!serviceChanged && !isPackageAppt)
        ? (Number(currentAppt.discount_percent) || 0)
        : 0
    let preservedDiscount = 0
    if (!serviceChanged && !isPackageAppt) {
        const storedDiscount = Number(currentAppt.discount) || 0
        if (storedDiscount > 0 && preservedDiscountPercent === 0) {
            preservedDiscount = Math.min(calculatedPrice, storedDiscount)
        } else if (preservedDiscountPercent > 0) {
            preservedDiscount = (!datesChanged && storedDiscount > 0)
                ? Math.min(calculatedPrice, storedDiscount)
                : Number(((calculatedPrice * preservedDiscountPercent) / 100).toFixed(2))
        }
    }
    const discountedServicePrice = Math.max(0, Number((calculatedPrice - preservedDiscount).toFixed(2)))
    const finalPriceToCharge = isPackageAppt
        ? ((hasTaxi ? taxiFee : 0) + extrasFee)
        : Number((discountedServicePrice + (hasTaxi ? taxiFee : 0) + extrasFee).toFixed(2))

    const preservePaidFinancials = currentAppt.payment_status === 'paid' && !serviceChanged && !datesChanged && !taxiChanged && !extrasChanged

    const updateData: any = {
        service_id: serviceId,
        service_category_id: serviceData?.category_id,
        scheduled_at: scheduledAt,
        notes: notes || null,
        has_taxi: hasTaxi,
        taxi_fee: taxiFee,
        has_extras: hasExtras,
        extras_fee: extrasFee,
        extras: extrasList,
        calculated_price: preservePaidFinancials ? currentAppt.calculated_price : finalCalcPrice,
        final_price: preservePaidFinancials ? currentAppt.final_price : finalPriceToCharge,
        discount_percent: preservePaidFinancials ? currentAppt.discount_percent : preservedDiscountPercent,
        discount: preservePaidFinancials ? currentAppt.discount : preservedDiscount
    }

    if (editActualCheckInOut) {
        updateData.actual_check_in = parsedActualCheckIn
        updateData.actual_check_out = parsedActualCheckOut

        const nonSyncableStatuses = ['canceled', 'cancelled', 'no_show']
        if (!nonSyncableStatuses.includes(currentAppt.status || '')) {
            if (parsedActualCheckOut) {
                updateData.status = 'done'
            } else if (parsedActualCheckIn) {
                updateData.status = 'in_progress'
            } else if (['in_progress', 'done', 'completed'].includes(currentAppt.status || '')) {
                updateData.status = 'pending'
            }
        }
    }

    // Se o serviço tiver extras ou taxas a cobrar, NÃO pode ficar como pago automaticamente!
    // Deve ficar como 'pending' para que o staff ou admin marque como pago após o recebimento
    if (hasExtras && extrasFee > 0) {
        if (isPackageAppt || currentAppt.payment_status !== 'paid' || Number(currentAppt.extras_fee || 0) !== extrasFee) {
            updateData.payment_status = 'pending'
            updateData.payment_method = null
            updateData.paid_at = null
        }
    } else if (isPackageAppt && !hasTaxi && extrasFee === 0) {
        // Se for pacote puro sem nenhum extra ou táxi avulso, o agendamento em si não tem cobrança avulsa
        updateData.payment_status = 'paid'
    }

    if (checkInDate) updateData.check_in_date = checkInDate
    if (checkOutDate) updateData.check_out_date = checkOutDate
    if (isActuallyHospedagem) {
        updateData.check_out_time = cleanCheckOutTime
    }

    // Se NÃO for hospedagem, garantir que as datas/hora de check-in/out sejam removidas
    // Isso evita que o card fique "preso" em um range de datas antigo na agenda
    if (!isActuallyHospedagem) {
        updateData.check_in_date = null
        updateData.check_out_date = null
        updateData.check_out_time = null
    }

    let { error } = await supabase
        .from('appointments')
        .update(updateData)
        .eq('id', id)

    if (error && error.message?.includes('check_out_time')) {
        const { check_out_time: _omit, ...fallbackUpdate } = updateData
        const retry = await supabase.from('appointments').update(fallbackUpdate).eq('id', id)
        error = retry.error
    }

    if (error) return { message: error.message, success: false }

    if (updateData.status === 'done' && currentAppt.status !== 'done' && currentAppt.status !== 'completed') {
        try {
            await supabase.rpc('complete_package_slot', {
                p_appointment_id: id
            })
        } catch (slotErr) {
            console.warn('[updateAppointment] Slot update failed (non-critical):', slotErr)
        }
    }

    // Sincronizar índices do pacote para este pet
    await fixPackageUsageIndices(currentAppt.pet_id)

    revalidatePath('/owner/agenda')
    revalidatePath('/owner/banho-tosa')
    revalidatePath('/owner/hospedagem')
    revalidatePath('/owner/creche')
    revalidatePath('/owner/pets')
    return { message: 'Agendamento atualizado com sucesso!', success: true }
}

export async function updatePetPreferences(
    petId: string,
    prefs: {
        perfume_allowed?: boolean
        accessories_allowed?: boolean
        allergies?: string | null
        special_care?: string | null
    }
) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { message: 'Não autorizado.', success: false }

    const { error } = await supabase
        .from('pets')
        .update(prefs)
        .eq('id', petId)

    if (error) return { message: error.message, success: false }

    revalidatePath('/owner/agenda')
    revalidatePath('/owner/banho-tosa')
    revalidatePath('/owner/creche')
    revalidatePath('/owner/hospedagem')
    return { message: 'Preferências atualizadas.', success: true }
}

export async function getPetAppointmentsByCategory(petId: string, category: string) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return []

    const { data: profile } = await supabase.from('profiles').select('org_id').eq('id', user.id).single()
    if (!profile?.org_id) return []

    let { data, error } = await supabase
        .from('appointments')
        .select(`
            id, pet_id, service_id, scheduled_at, status, notes,
            check_in_date, check_out_date, check_out_time, actual_check_in, actual_check_out,
            has_taxi, taxi_fee, has_extras, extras_fee, extras,
            package_credit_id, package_usage_index,
            package_credits (
                total_quantity,
                customer_packages (
                    has_taxi,
                    taxi_fee,
                    package_credits (
                        total_quantity
                    )
                )
            ),
            services!inner (
                name,
                service_categories!inner ( name )
            )
        `)
        .eq('pet_id', petId)
        .eq('org_id', profile.org_id)
        .eq('services.service_categories.name', category)
        .order('scheduled_at', { ascending: false })
        .limit(25)

    if (error && error.message?.includes('check_out_time')) {
        const fallback = await supabase
            .from('appointments')
            .select(`
                id, pet_id, service_id, scheduled_at, status, notes,
                check_in_date, check_out_date, actual_check_in, actual_check_out,
                has_taxi, taxi_fee, has_extras, extras_fee, extras,
                package_credit_id, package_usage_index,
                package_credits (
                    total_quantity,
                    customer_packages (
                        has_taxi,
                        taxi_fee,
                        package_credits (
                            total_quantity
                        )
                    )
                ),
                services!inner (
                    name,
                    service_categories!inner ( name )
                )
            `)
            .eq('pet_id', petId)
            .eq('org_id', profile.org_id)
            .eq('services.service_categories.name', category)
            .order('scheduled_at', { ascending: false })
            .limit(25)
        data = fallback.data as any
    }

    return data || []
}


export async function updatePaymentStatus(id: string, paymentStatus: string, paymentMethod?: string, paidAt?: string) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { message: 'Não autorizado.', success: false }

    const updateData: Record<string, unknown> = {
        payment_status: paymentStatus
    }

    if (paymentStatus === 'paid') {
        const realPaidDate = paidAt 
            ? (paidAt.includes('T') ? paidAt : `${paidAt}T12:00:00`)
            : (new Date().toISOString().split('T')[0] + 'T12:00:00')

        updateData.paid_at = realPaidDate
        if (paymentMethod) {
            updateData.payment_method = paymentMethod
        }
    } else if (paymentStatus === 'pending') {
        updateData.paid_at = null
        updateData.payment_method = null
    }

    const { error } = await supabase
        .from('appointments')
        .update(updateData)
        .eq('id', id)

    if (error) return { message: error.message, success: false }

    revalidatePath('/owner/agenda')
    revalidatePath('/owner/banho-tosa')
    revalidatePath('/owner/creche')
    revalidatePath('/owner/hospedagem')
    revalidatePath('/owner')
    return { message: paymentStatus === 'paid' ? 'Pagamento registrado!' : 'Status de pagamento atualizado.', success: true }
}

export async function applyDiscount(id: string, value: number, type: 'percent' | 'fixed', frontendBasePrice?: number) {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { message: 'Não autorizado.', success: false }

    // Fetch current appointment with taxi and extras
    const { data: appt, error: fetchErr } = await supabase
        .from('appointments')
        .select(`calculated_price, has_taxi, taxi_fee, has_extras, extras_fee, services(base_price)`)
        .eq('id', id)
        .single()

    if (fetchErr || !appt) return { message: 'Agendamento não encontrado.', success: false }

    const dbBasePrice = appt.calculated_price ?? (appt.services as any)?.base_price ?? 0
    const basePrice = frontendBasePrice ?? dbBasePrice

    let serviceFinalPrice: number
    let discountPercent: number
    let discountAmount: number

    if (type === 'percent') {
        if (value < 0 || value > 100) {
            return { message: 'Desconto deve ser entre 0% e 100%.', success: false }
        }
        discountPercent = value
        serviceFinalPrice = basePrice * (1 - discountPercent / 100)
        discountAmount = basePrice - serviceFinalPrice
    } else {
        if (value < 0 || value > basePrice) {
            return { message: 'Desconto não pode ser maior que o valor base.', success: false }
        }
        discountAmount = value
        serviceFinalPrice = basePrice - discountAmount
        discountPercent = basePrice > 0 ? (discountAmount / basePrice) * 100 : 0
    }

    const hasTaxiEffective = !!(appt.has_taxi || Number(appt.taxi_fee || 0) > 0)
    const taxiAmount = hasTaxiEffective ? Number(appt.taxi_fee || 0) : 0
    const extrasAmount = (appt.has_extras || Number(appt.extras_fee || 0) > 0) ? Number(appt.extras_fee || 0) : 0
    const totalFinalPrice = parseFloat((serviceFinalPrice + taxiAmount + extrasAmount).toFixed(2))

    const { error } = await supabase
        .from('appointments')
        .update({
            discount_percent: parseFloat(discountPercent.toFixed(2)),
            discount: parseFloat(discountAmount.toFixed(2)),
            final_price: totalFinalPrice,
            has_taxi: hasTaxiEffective,
            taxi_fee: taxiAmount
        })
        .eq('id', id)

    if (error) return { message: error.message, success: false }

    revalidatePath('/owner/agenda')
    revalidatePath('/owner/banho-tosa')
    revalidatePath('/owner/creche')
    revalidatePath('/owner/hospedagem')
    revalidatePath('/owner')

    const displayValue = type === 'percent' ? `${value}%` : `R$ ${value.toFixed(2)}`
    return { message: `Desconto de ${displayValue} aplicado! Valor total a pagar: R$ ${totalFinalPrice.toFixed(2)}`, success: true }
}
