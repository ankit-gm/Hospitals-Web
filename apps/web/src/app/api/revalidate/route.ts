import { revalidatePath, revalidateTag } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';

export async function POST(req: NextRequest) {
  const expected = process.env.REVALIDATE_SECRET || 'dev-revalidate-secret-change-me';
  const provided = req.headers.get('x-revalidate-secret');

  if (!provided || provided !== expected) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 });
  }

  revalidateTag('cms-public', 'max');
  revalidatePath('/en', 'layout');
  revalidatePath('/hi', 'layout');

  return NextResponse.json({ revalidated: true, timestamp: new Date().toISOString() });
}
