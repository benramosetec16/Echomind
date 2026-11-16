-- EchoMind Libras Lab — Dataset & Class Schema Migration
-- Fase 1: Construção do Dataset Real de Libras (Coordenadas Cinemáticas Não-PII)

CREATE TABLE IF NOT EXISTS public.libras_sign_classes (
    id TEXT PRIMARY KEY, -- ex: 'LIBRAS_OLA', 'LIBRAS_SIM'
    name TEXT NOT NULL,
    gloss TEXT NOT NULL,
    description TEXT,
    linguistic_notes JSONB NOT NULL DEFAULT '{}'::jsonb,
    validated_by TEXT NOT NULL,
    validation_status TEXT NOT NULL DEFAULT 'draft' CHECK (validation_status IN ('draft', 'under_review', 'validated')),
    category TEXT NOT NULL DEFAULT 'geral',
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE IF NOT EXISTS public.libras_dataset_samples (
    id TEXT PRIMARY KEY,
    format_version TEXT NOT NULL DEFAULT '1.0.0',
    class_id TEXT NOT NULL REFERENCES public.libras_sign_classes(id) ON DELETE CASCADE,
    participant_pseudonym_id TEXT NOT NULL,
    participant_handedness TEXT NOT NULL DEFAULT 'right',
    participant_consent_agreed BOOLEAN NOT NULL DEFAULT true,
    participant_consent_date TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    duration_ms INTEGER NOT NULL,
    frame_count INTEGER NOT NULL,
    fps INTEGER NOT NULL,
    pipeline_version TEXT NOT NULL DEFAULT 'echomind-libras-lab-v1.0',
    quality_metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
    temporal_frames JSONB NOT NULL, -- Sequência temporal de landmarks 3D
    review_status TEXT NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'approved', 'rejected')),
    reviewer_notes TEXT,
    reviewed_by TEXT,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- Índices para consultas eficientes
CREATE INDEX IF NOT EXISTS idx_libras_samples_class ON public.libras_dataset_samples(class_id);
CREATE INDEX IF NOT EXISTS idx_libras_samples_status ON public.libras_dataset_samples(review_status);
CREATE INDEX IF NOT EXISTS idx_libras_samples_participant ON public.libras_dataset_samples(participant_pseudonym_id);
CREATE INDEX IF NOT EXISTS idx_libras_samples_created ON public.libras_dataset_samples(created_at DESC);

-- RLS (Row Level Security)
ALTER TABLE public.libras_sign_classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.libras_dataset_samples ENABLE ROW LEVEL SECURITY;

-- Apenas administradores e autorizados podem ler/escrever no Libras Lab
DROP POLICY IF EXISTS "Permitir leitura de classes para usuários autenticados" ON public.libras_sign_classes;
CREATE POLICY "Permitir leitura de classes para usuários autenticados"
    ON public.libras_sign_classes FOR SELECT
    TO authenticated
    USING (true);

DROP POLICY IF EXISTS "Permitir gestão de classes para administradores" ON public.libras_sign_classes;
CREATE POLICY "Permitir gestão de classes para administradores"
    ON public.libras_sign_classes FOR ALL
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles
            WHERE profiles.id = auth.uid() AND profiles.role = 'administrador'
        )
    );

DROP POLICY IF EXISTS "Permitir acesso total a amostras para administradores" ON public.libras_dataset_samples;
CREATE POLICY "Permitir acesso total a amostras para administradores"
    ON public.libras_dataset_samples FOR ALL
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles
            WHERE profiles.id = auth.uid() AND profiles.role = 'administrador'
        )
    );
