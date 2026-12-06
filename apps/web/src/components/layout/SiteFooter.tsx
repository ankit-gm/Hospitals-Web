import Link from 'next/link';
import { HospitalPublicSettings, SupportedLocale, getDictionary } from '@hospital-website/shared';

export function SiteFooter({
  locale,
  hospital,
}: {
  locale: SupportedLocale;
  hospital: HospitalPublicSettings;
}) {
  const dict = getDictionary(locale);

  return (
    <footer className="mt-16 border-t border-slate-200 bg-slate-900 text-slate-200">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 md:grid-cols-3">
        <div>
          <h2 className="text-base font-bold text-white">{hospital.hospitalName}</h2>
          <p className="mt-2 text-sm text-slate-300">{hospital.address}</p>
          <p className="mt-2 text-sm text-slate-300">
            {dict.common.helplineLabel}: {hospital.emergencyHelpline}
          </p>
          <p className="mt-1 text-sm text-slate-300">{hospital.email}</p>
        </div>

        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-white">
            {dict.footer.quickLinks}
          </h2>
          <ul className="mt-3 space-y-2 text-sm">
            <li>
              <Link href={`/${locale}/departments`} className="hover:text-white hover:underline">
                {dict.nav.departments}
              </Link>
            </li>
            <li>
              <Link href={`/${locale}/doctors`} className="hover:text-white hover:underline">
                {dict.nav.doctors}
              </Link>
            </li>
            <li>
              <Link href={`/${locale}/packages`} className="hover:text-white hover:underline">
                {dict.nav.packages}
              </Link>
            </li>
            <li>
              <Link href={`/${locale}/careers`} className="hover:text-white hover:underline">
                {dict.nav.careers}
              </Link>
            </li>
            <li>
              <Link href={`/${locale}/gallery`} className="hover:text-white hover:underline">
                {dict.nav.gallery}
              </Link>
            </li>
          </ul>
        </div>

        <div>
          <h2 className="text-sm font-semibold uppercase tracking-wider text-white">
            {dict.footer.patientInfo}
          </h2>
          <ul className="mt-3 space-y-2 text-sm">
            <li>
              <Link href={`/${locale}/emergency`} className="hover:text-white hover:underline">
                {dict.nav.emergency}
              </Link>
            </li>
            <li>
              <Link href={`/${locale}/insurance`} className="hover:text-white hover:underline">
                {dict.nav.insurance}
              </Link>
            </li>
            <li>
              <Link href={`/${locale}/contact`} className="hover:text-white hover:underline">
                {dict.nav.contact}
              </Link>
            </li>
            <li>
              <Link href={`/${locale}/privacy`} className="hover:text-white hover:underline">
                {dict.nav.privacy}
              </Link>
            </li>
          </ul>
        </div>
      </div>

      <div className="border-t border-slate-800 px-4 py-4 text-center text-xs text-slate-400">
        {dict.footer.dpdpNotice} · {hospital.hospitalName}
      </div>
    </footer>
  );
}
