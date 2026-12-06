import Link from 'next/link';

export default function NotFoundPage() {
  return (
    <main className="mx-auto max-w-2xl px-6 py-20 text-center">
      <h1 className="text-3xl font-bold text-slate-900">Page Not Found</h1>
      <p className="mt-3 text-sm text-slate-600">
        The requested hospital page could not be found.
      </p>
      <Link
        href="/en"
        className="mt-6 inline-block rounded-md bg-sky-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-800"
      >
        Return Home
      </Link>
    </main>
  );
}
