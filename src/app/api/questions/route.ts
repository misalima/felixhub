import { NextRequest, NextResponse } from 'next/server';
import { getQuestions, createQuestion } from '@/services/server/questionService';
import { verifyApiAuth } from '@/lib/authServer';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);

  try {
    const isAuth = await verifyApiAuth(req);
    if (!isAuth) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }

    const data = await getQuestions({
      area: searchParams.get('area'),
      subject: searchParams.get('subject'),
      search: searchParams.get('search'),
      difficulty: searchParams.get('difficulty'),
      level: searchParams.get('level'),
      hideUsed: searchParams.get('hideUsed') === 'true',
      page: Number(searchParams.get('page')) || 1,
      pageSize: searchParams.get('pageSize') === '0' ? 0 : (Number(searchParams.get('pageSize')) || 20),
    });
    return NextResponse.json(data);
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "Desconhecido";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const isAuth = await verifyApiAuth(req);
    if (!isAuth) {
      return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });
    }

    const body = await req.json();
    const data = await createQuestion(body);
    return NextResponse.json(data, { status: 201 });
  } catch (error: unknown) {
    if (error instanceof Error && error.message === 'Preencha todos os campos obrigatórios.') {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ error: 'Erro interno.' }, { status: 500 });
  }
}
