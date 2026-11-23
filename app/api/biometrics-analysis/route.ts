import { NextResponse } from 'next/server';
import { callGroqJson } from '@/lib/ai/groq';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

export async function POST(req: Request) {
  try {
    const cookieStore = await cookies();
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return cookieStore.getAll();
          },
        },
      }
    );

    const { data: userData, error: authError } = await supabase.auth.getUser();
    if (authError || !userData?.user) {
      return NextResponse.json({ error: "Usuário não autenticado." }, { status: 401 });
    }

    // Busca os últimos 14 registros de biometria para ter mais base histórica
    const { data: history } = await supabase
      .from("biometrics")
      .select("*")
      .eq("user_id", userData.user.id)
      .order("created_at", { ascending: false })
      .limit(14);

    if (!history || history.length === 0) {
      return NextResponse.json({ 
        resumo: "Não há dados biométricos suficientes para uma análise.",
        tendencias: "Indefinido",
        fatores_atencao: [],
        recomendacoes: ["Por favor, faça um registro biométrico primeiro."],
        nivel_risco: "Baixo"
      });
    }

    const systemPrompt = `Você é o EchoMind AI, um sistema de análise institucional.
Baseie-se no Copenhagen Psychosocial Questionnaire (COPSOQ) e na NR-1 (GRO e PGR) para prevenção.
NUNCA faça diagnóstico médico. 
Avalie estes dados biométricos do usuário:
${JSON.stringify(history, null, 2)}

Analise os padrões de sono, energia e batimentos cardíacos.
Retorne APENAS JSON no formato:
{
  "resumo": "Descrição objetiva e concisa da situação biométrica em 2 parágrafos.",
  "tendencias": "Ex: melhora na energia, redução do sono, picos de BPM.",
  "fatores_atencao": ["Possível sobrecarga", "Déficit de sono", "Batimentos anormais no repouso"],
  "recomendacoes": ["Organização da rotina", "Higiene do sono", "Prática de relaxamento"],
  "nivel_risco": "Baixo" // Pode ser: Baixo, Moderado, Elevado ou Crítico, baseado no histórico, jamais num único pico.
}`;

    const analise = await callGroqJson({
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: "Analise os dados biométricos e retorne o JSON solicitado." }
      ],
      temperature: 0.2,
      max_tokens: 1000,
    });

    return NextResponse.json(analise);
  } catch (error: any) {
    console.error("Biometrics AI Analysis Error:", error?.message || error);
    return NextResponse.json(
      { error: error?.message || "Erro ao gerar a análise. Tente novamente em instantes.", code: error?.code || 'BIOMETRICS_AI_ERROR' },
      { status: error?.status || 500 }
    );
  }
}



