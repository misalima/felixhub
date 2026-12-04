import { NextRequest, NextResponse } from 'next/server';
import { getExamFilters } from '@/services/server/examService';
import { verifyApiAuth } from '@/lib/authServer';

export async function GET(req: NextRequest) {
  try {
    const isAuth = await verifyApiAuth(req);
    if (!isAuth) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }

    const filters = await getExamFilters();
    return NextResponse.json(filters);
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "Desconhecido";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
