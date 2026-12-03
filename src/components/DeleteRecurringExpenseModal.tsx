'use client'

import { useEffect, useState } from 'react'

interface DeleteRecurringExpenseModalProps {
    isOpen: boolean
    mode: 'transaction' | 'template'
    expenseName: string
    expenseCategory?: string
    expenseAmount?: number
    expenseDateLabel?: string
    isDeleting?: boolean
    onClose: () => void
    onConfirmPermanent: (deleteCurrentMonthTx?: boolean) => void
    onConfirmSkipMonth?: () => void
}

const formatBRL = (value: number) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value)

export default function DeleteRecurringExpenseModal({
    isOpen,
    mode,
    expenseName,
    expenseCategory,
    expenseAmount,
    expenseDateLabel,
    isDeleting = false,
    onClose,
    onConfirmPermanent,
    onConfirmSkipMonth
}: DeleteRecurringExpenseModalProps) {
    const [deleteCurrentMonth, setDeleteCurrentMonth] = useState(true)

    useEffect(() => {
        if (isOpen) {
            setDeleteCurrentMonth(true)
        }
    }, [isOpen, expenseName, mode])

    if (!isOpen) return null

    return (
        <div
            onClick={() => { if (!isDeleting) onClose() }}
            style={{
                position: 'fixed',
                inset: 0,
                zIndex: 2000,
                background: 'rgba(0, 0, 0, 0.72)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '1rem'
            }}
        >
            <div
                onClick={e => e.stopPropagation()}
                style={{
                    width: '100%',
                    maxWidth: '460px',
                    background: '#1e293b',
                    color: '#f8fafc',
                    borderRadius: '14px',
                    border: '1px solid rgba(255, 255, 255, 0.14)',
                    boxShadow: '0 20px 50px rgba(0, 0, 0, 0.45)',
                    padding: '1.35rem'
                }}
            >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', marginBottom: '0.9rem' }}>
                    <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: '#ffffff' }}>
                        {mode === 'template' ? '🗑️ Excluir Despesa Fixa Permanentemente' : '🗑️ Excluir Despesa Fixa'}
                    </h3>
                    <button
                        type="button"
                        disabled={isDeleting}
                        onClick={onClose}
                        aria-label="Fechar"
                        style={{
                            background: 'transparent',
                            border: 'none',
                            color: '#94a3b8',
                            fontSize: '1.4rem',
                            lineHeight: 1,
                            cursor: isDeleting ? 'not-allowed' : 'pointer',
                            padding: 0
                        }}
                    >
                        ×
                    </button>
                </div>

                <div style={{
                    background: 'rgba(255, 255, 255, 0.05)',
                    border: '1px solid rgba(255, 255, 255, 0.09)',
                    borderRadius: '10px',
                    padding: '0.75rem 0.9rem',
                    marginBottom: '1rem',
                    fontSize: '0.9rem'
                }}>
                    <div style={{ fontWeight: 700, color: '#ffffff', marginBottom: '0.2rem' }}>
                        {expenseName}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', color: '#cbd5e1', fontSize: '0.82rem' }}>
                        {expenseCategory && <span>Categoria: {expenseCategory}</span>}
                        {typeof expenseAmount === 'number' && <span>• Valor: <strong style={{ color: '#f87171' }}>{formatBRL(expenseAmount)}</strong></span>}
                        {expenseDateLabel && <span>• {expenseDateLabel}</span>}
                    </div>
                </div>

                {mode === 'transaction' ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                        <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => onConfirmPermanent()}
                            style={{
                                width: '100%',
                                textAlign: 'left',
                                background: '#e74c3c',
                                color: '#ffffff',
                                border: '1px solid #dc2626',
                                borderRadius: '10px',
                                padding: '0.75rem 0.9rem',
                                cursor: isDeleting ? 'not-allowed' : 'pointer',
                                opacity: isDeleting ? 0.7 : 1
                            }}
                        >
                            <div style={{ fontWeight: 700, fontSize: '0.95rem', marginBottom: '0.2rem' }}>
                                🗑️ {isDeleting ? 'Excluindo...' : 'Excluir permanentemente'}
                            </div>
                            <div style={{ fontSize: '0.78rem', color: 'rgba(255, 255, 255, 0.92)', lineHeight: 1.35 }}>
                                Remove este lançamento e cancela definitivamente a recorrência (não voltará a aparecer nos próximos meses).
                            </div>
                        </button>

                        {onConfirmSkipMonth && (
                            <button
                                type="button"
                                disabled={isDeleting}
                                onClick={onConfirmSkipMonth}
                                style={{
                                    width: '100%',
                                    textAlign: 'left',
                                    background: 'rgba(245, 158, 11, 0.12)',
                                    color: '#fef3c7',
                                    border: '1px solid rgba(245, 158, 11, 0.4)',
                                    borderRadius: '10px',
                                    padding: '0.75rem 0.9rem',
                                    cursor: isDeleting ? 'not-allowed' : 'pointer',
                                    opacity: isDeleting ? 0.7 : 1
                                }}
                            >
                                <div style={{ fontWeight: 700, fontSize: '0.95rem', marginBottom: '0.2rem' }}>
                                    ⏭️ Excluir apenas este mês
                                </div>
                                <div style={{ fontSize: '0.78rem', color: '#fde68a', lineHeight: 1.35 }}>
                                    Remove somente o lançamento deste mês; a despesa continuará sendo gerada nos próximos meses.
                                </div>
                            </button>
                        )}

                        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.25rem' }}>
                            <button
                                type="button"
                                disabled={isDeleting}
                                onClick={onClose}
                                style={{
                                    background: 'rgba(255, 255, 255, 0.08)',
                                    color: '#e2e8f0',
                                    border: '1px solid rgba(255, 255, 255, 0.15)',
                                    borderRadius: '8px',
                                    padding: '0.5rem 1rem',
                                    fontSize: '0.88rem',
                                    cursor: isDeleting ? 'not-allowed' : 'pointer'
                                }}
                            >
                                Cancelar
                            </button>
                        </div>
                    </div>
                ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                        <p style={{ margin: 0, fontSize: '0.88rem', color: '#cbd5e1', lineHeight: 1.45 }}>
                            Esta conta fixa será desativada permanentemente e não voltará a ser gerada automaticamente nos próximos meses.
                        </p>

                        <label style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.5rem',
                            fontSize: '0.86rem',
                            color: '#f1f5f9',
                            cursor: 'pointer',
                            userSelect: 'none'
                        }}>
                            <input
                                type="checkbox"
                                checked={deleteCurrentMonth}
                                disabled={isDeleting}
                                onChange={e => setDeleteCurrentMonth(e.target.checked)}
                            />
                            <span>Remover também o lançamento já gerado no mês atual</span>
                        </label>

                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem', marginTop: '0.25rem' }}>
                            <button
                                type="button"
                                disabled={isDeleting}
                                onClick={onClose}
                                style={{
                                    background: 'rgba(255, 255, 255, 0.08)',
                                    color: '#e2e8f0',
                                    border: '1px solid rgba(255, 255, 255, 0.15)',
                                    borderRadius: '8px',
                                    padding: '0.55rem 1rem',
                                    fontSize: '0.88rem',
                                    cursor: isDeleting ? 'not-allowed' : 'pointer'
                                }}
                            >
                                Cancelar
                            </button>
                            <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => onConfirmPermanent(deleteCurrentMonth)}
                                style={{
                                    background: '#e74c3c',
                                    color: '#ffffff',
                                    border: '1px solid #dc2626',
                                    borderRadius: '8px',
                                    padding: '0.55rem 1rem',
                                    fontSize: '0.88rem',
                                    fontWeight: 700,
                                    cursor: isDeleting ? 'not-allowed' : 'pointer',
                                    opacity: isDeleting ? 0.7 : 1
                                }}
                            >
                                {isDeleting ? 'Excluindo...' : 'Confirmar Exclusão Permanente'}
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    )
}
