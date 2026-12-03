-- Adiciona horário previsto de check-out para reservas de hospedagem
ALTER TABLE public.appointments
ADD COLUMN IF NOT EXISTS check_out_time TEXT;
