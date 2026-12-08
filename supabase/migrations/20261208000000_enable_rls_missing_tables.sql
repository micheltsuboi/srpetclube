-- =====================================================
-- MIGRATION: Enable RLS on remaining public tables
-- Tables: service_categories, pet_assessments, appointment_daily_reports
-- Fixes Supabase Security Advisor: rls_disabled_in_public
-- =====================================================

-- 1. service_categories
ALTER TABLE public.service_categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can view service categories" ON public.service_categories;
DROP POLICY IF EXISTS "Admins can manage service categories" ON public.service_categories;

CREATE POLICY "Authenticated users can view service categories"
  ON public.service_categories
  FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Admins can manage service categories"
  ON public.service_categories
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid()
        AND role IN ('superadmin', 'admin', 'owner')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid()
        AND role IN ('superadmin', 'admin', 'owner')
    )
  );

-- 2. pet_assessments
ALTER TABLE public.pet_assessments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Superadmin can manage all pet assessments" ON public.pet_assessments;
DROP POLICY IF EXISTS "Staff can manage org pet assessments" ON public.pet_assessments;
DROP POLICY IF EXISTS "Tutors can view own pet assessments" ON public.pet_assessments;
DROP POLICY IF EXISTS "Tutors can insert own pet assessments" ON public.pet_assessments;
DROP POLICY IF EXISTS "Tutors can update own pet assessments" ON public.pet_assessments;

CREATE POLICY "Superadmin can manage all pet assessments"
  ON public.pet_assessments
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND role = 'superadmin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND role = 'superadmin'
    )
  );

CREATE POLICY "Staff can manage org pet assessments"
  ON public.pet_assessments
  FOR ALL
  TO authenticated
  USING (
    org_id IN (
      SELECT org_id FROM public.profiles
      WHERE id = auth.uid()
        AND role IN ('admin', 'owner', 'staff')
    )
  )
  WITH CHECK (
    org_id IN (
      SELECT org_id FROM public.profiles
      WHERE id = auth.uid()
        AND role IN ('admin', 'owner', 'staff')
    )
  );

CREATE POLICY "Tutors can view own pet assessments"
  ON public.pet_assessments
  FOR SELECT
  TO authenticated
  USING (
    pet_id IN (
      SELECT p.id
      FROM public.pets p
      JOIN public.customers c ON c.id = p.customer_id
      WHERE c.user_id = auth.uid()
    )
  );

CREATE POLICY "Tutors can insert own pet assessments"
  ON public.pet_assessments
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.pets p
      JOIN public.customers c ON c.id = p.customer_id
      WHERE p.id = pet_assessments.pet_id
        AND c.user_id = auth.uid()
        AND c.org_id = pet_assessments.org_id
    )
  );

CREATE POLICY "Tutors can update own pet assessments"
  ON public.pet_assessments
  FOR UPDATE
  TO authenticated
  USING (
    pet_id IN (
      SELECT p.id
      FROM public.pets p
      JOIN public.customers c ON c.id = p.customer_id
      WHERE c.user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.pets p
      JOIN public.customers c ON c.id = p.customer_id
      WHERE p.id = pet_assessments.pet_id
        AND c.user_id = auth.uid()
        AND c.org_id = pet_assessments.org_id
    )
  );

-- 3. appointment_daily_reports
ALTER TABLE public.appointment_daily_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Superadmin can manage all daily reports" ON public.appointment_daily_reports;
DROP POLICY IF EXISTS "Staff can manage org daily reports" ON public.appointment_daily_reports;
DROP POLICY IF EXISTS "Tutors can view own appointment daily reports" ON public.appointment_daily_reports;

CREATE POLICY "Superadmin can manage all daily reports"
  ON public.appointment_daily_reports
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND role = 'superadmin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles
      WHERE id = auth.uid() AND role = 'superadmin'
    )
  );

CREATE POLICY "Staff can manage org daily reports"
  ON public.appointment_daily_reports
  FOR ALL
  TO authenticated
  USING (
    org_id IN (
      SELECT org_id FROM public.profiles
      WHERE id = auth.uid()
        AND role IN ('admin', 'owner', 'staff')
    )
  )
  WITH CHECK (
    org_id IN (
      SELECT org_id FROM public.profiles
      WHERE id = auth.uid()
        AND role IN ('admin', 'owner', 'staff')
    )
  );

CREATE POLICY "Tutors can view own appointment daily reports"
  ON public.appointment_daily_reports
  FOR SELECT
  TO authenticated
  USING (
    appointment_id IN (
      SELECT a.id
      FROM public.appointments a
      JOIN public.pets p ON p.id = a.pet_id
      JOIN public.customers c ON c.id = p.customer_id
      WHERE c.user_id = auth.uid()
    )
  );
