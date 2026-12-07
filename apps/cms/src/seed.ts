import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { getPayload } from 'payload';
import config from './payload.config';

for (const candidate of ['../../.env', '.env']) {
  const full = path.resolve(process.cwd(), candidate);
  if (fs.existsSync(full)) {
    dotenv.config({ path: full });
  }
}

interface LocalizedText {
  en: string;
  hi: string;
}

function lexicalParagraph(text: string) {
  return {
    root: {
      type: 'root',
      format: '' as const,
      indent: 0,
      version: 1,
      direction: 'ltr' as const,
      children: [
        {
          type: 'paragraph',
          format: '' as const,
          indent: 0,
          version: 1,
          direction: 'ltr' as const,
          textFormat: 0,
          textStyle: '',
          children: [
            {
              detail: 0,
              format: 0,
              mode: 'normal',
              style: '',
              text,
              type: 'text',
              version: 1,
            },
          ],
        },
      ],
    },
  };
}

const DEPARTMENTS_SEED: Array<{
  hmsDepartmentId: string;
  code: string;
  slug: string;
  name: LocalizedText;
  summary: LocalizedText;
  conditionsTreated: LocalizedText;
  isFeatured: boolean;
  displayOrder: number;
}> = [
  {
    hmsDepartmentId: 'hms-dept-card',
    code: 'CARD',
    slug: 'cardiology',
    name: { en: 'Cardiology', hi: 'हृदय रोग विभाग (कार्डियोलॉजी)' },
    summary: {
      en: 'Comprehensive heart, interventional cardiology, electrophysiology, and cardiac critical care.',
      hi: 'संपूर्ण हृदय देखभाल, इंटरवेंशनल कार्डियोलॉजी और कार्डियक क्रिटिकल केयर।',
    },
    conditionsTreated: {
      en: 'Coronary artery disease, arrhythmias, heart failure, hypertension, valvular heart disease',
      hi: 'कोरोनरी आर्टरी रोग, अनियमित धड़कन, हार्ट फेल्योर, उच्च रक्तचाप',
    },
    isFeatured: true,
    displayOrder: 1,
  },
  {
    hmsDepartmentId: 'hms-dept-neur',
    code: 'NEUR',
    slug: 'neurology',
    name: { en: 'Neurology', hi: 'न्यूरोलॉजी (मस्तिष्क एवं तंत्रिका)' },
    summary: {
      en: 'Advanced stroke unit, epilepsy clinic, neurosurgery support, and movement disorder care.',
      hi: 'उन्नत स्ट्रोक यूनिट, मिर्गी क्लिनिक और मस्तिष्क व रीढ़ की हड्डी का उपचार।',
    },
    conditionsTreated: {
      en: 'Acute stroke, epilepsy, migraine, Parkinson disease, neuropathy, spine disorders',
      hi: 'स्ट्रोक, मिर्गी, माइग्रेन, पार्किंसंस रोग, न्यूरोपैथी',
    },
    isFeatured: true,
    displayOrder: 2,
  },
  {
    hmsDepartmentId: 'hms-dept-onco',
    code: 'ONCO',
    slug: 'oncology',
    name: { en: 'Oncology', hi: 'कैंसर रोग विभाग (ऑन्कोलॉजी)' },
    summary: {
      en: 'Multidisciplinary medical, surgical, and daycare infusion oncology services.',
      hi: 'मेडिकल, सर्जिकल और डे-केयर कीमोथेरेपी सहित समग्र कैंसर उपचार।',
    },
    conditionsTreated: {
      en: 'Solid tumours, haematologic malignancies, targeted therapy, palliative care',
      hi: 'ठोस ट्यूमर, रक्त कैंसर, टारगेटेड थेरेपी और पेलिएटिव केयर',
    },
    isFeatured: true,
    displayOrder: 3,
  },
  {
    hmsDepartmentId: 'hms-dept-orth',
    code: 'ORTH',
    slug: 'orthopedics',
    name: { en: 'Orthopedics', hi: 'हड्डी एवं जोड़ रोग (ऑर्थोपेडिक्स)' },
    summary: {
      en: 'Joint replacement, arthroscopy, trauma orthopedics, and sports injury rehabilitation.',
      hi: 'जॉइंट रिप्लेसमेंट, आर्थोस्कोपी, ट्रॉमा और खेल चोट पुनर्वास।',
    },
    conditionsTreated: {
      en: 'Osteoarthritis, ACL tears, complex fractures, spine deformities',
      hi: 'ऑस्टियोआर्थराइटिस, लिगामेंट चोट, जटिल फ्रैक्चर',
    },
    isFeatured: true,
    displayOrder: 4,
  },
  {
    hmsDepartmentId: 'hms-dept-gmed',
    code: 'GMED',
    slug: 'general-medicine',
    name: { en: 'General Medicine', hi: 'सामान्य चिकित्सा (जनरल मेडिसिन)' },
    summary: {
      en: 'Internal medicine, diabetes and metabolic care, infectious disease, and preventive check-ups.',
      hi: 'इंटरनल मेडिसिन, मधुमेह देखभाल, संक्रामक रोग और निवारक स्वास्थ्य जांच।',
    },
    conditionsTreated: {
      en: 'Diabetes, thyroid disorders, seasonal fevers, hypertension, respiratory infections',
      hi: 'मधुमेह, थायरॉइड, बुखार, उच्च रक्तचाप, श्वसन संक्रमण',
    },
    isFeatured: false,
    displayOrder: 5,
  },
  {
    hmsDepartmentId: 'hms-dept-pedi',
    code: 'PEDI',
    slug: 'pediatrics',
    name: { en: 'Pediatrics', hi: 'बाल रोग विभाग (पीडियाट्रिक्स)' },
    summary: {
      en: 'Neonatal intensive care (NICU), pediatric vaccinations, and child growth & wellness clinics.',
      hi: 'नवजात गहन चिकित्सा (NICU), टीकाकरण और बाल स्वास्थ्य क्लिनिक।',
    },
    conditionsTreated: {
      en: 'Newborn care, childhood asthma, immunization, developmental milestones',
      hi: 'नवजात देखभाल, बाल दमा, टीकाकरण, विकास निगरानी',
    },
    isFeatured: false,
    displayOrder: 6,
  },
  {
    hmsDepartmentId: 'hms-dept-emer',
    code: 'EMER',
    slug: 'emergency',
    name: { en: 'Emergency & Trauma', hi: 'आपातकालीन एवं ट्रॉमा सेवाएं' },
    summary: {
      en: '24/7 Level-1 emergency resuscitation, rapid triage, ambulance dispatch, and MLC support.',
      hi: '24/7 लेवल-1 आपातकालीन चिकित्सा, रैपिड ट्रायज और एम्बुलेंस सेवा।',
    },
    conditionsTreated: {
      en: 'Polytrauma, acute myocardial infarction, stroke golden-hour care, poisoning',
      hi: 'पॉलीट्रॉमा, हार्ट अटैक, स्ट्रोक गोल्डन-आवर केयर',
    },
    isFeatured: true,
    displayOrder: 7,
  },
];

async function seed(): Promise<void> {
  process.env.SKIP_CMS_WEBHOOKS = 'true';
  const payload = await getPayload({ config });

  // 1. Admin & Editor users
  const users = [
    { email: 'cms-admin@apollomemorial.in', name: 'CMS Admin', role: 'admin' as const },
    { email: 'cms-editor@apollomemorial.in', name: 'Content Editor', role: 'editor' as const },
  ];
  for (const u of users) {
    const existing = await payload.find({
      collection: 'users',
      where: { email: { equals: u.email } },
      limit: 1,
    });
    if (existing.docs.length === 0) {
      await payload.create({
        collection: 'users',
        data: {
          ...u,
          password: process.env.CMS_SEED_PASSWORD || 'CmsAdmin@2026!',
        },
      });
    }
  }

  // 2. Hospital Settings Global (en + hi)
  await payload.updateGlobal({
    slug: 'hospital-settings',
    locale: 'en',
    data: {
      hospitalName: 'Apollo Memorial Central Hospital',
      tagline: 'Multi-Specialty Healthcare & Research Institute',
      city: 'Mumbai',
      emergencyHelpline: '+91 22 2640 1000',
      ambulanceHelpline: '1066',
      email: 'care@apollomemorial.in',
      address: 'Plot 45, Hill Road, Bandra West, Mumbai 400050',
      accreditationText: 'Configurable Hospital Accreditation Metadata',
      aboutSummary:
        'Apollo Memorial Central Hospital in Bandra West, Mumbai delivers evidence-based multi-specialty care across 7 clinical departments with 24/7 emergency and ICU support.',
      mission:
        'Provide safe, transparent, patient-first clinical excellence backed by digital health interoperability.',
      vision: 'Accessible quaternary healthcare for Mumbai and western India.',
      privacyPolicyVersion: '2026.1',
      privacyPolicySummary:
        'We process personal data strictly for consented healthcare delivery, appointment coordination, and statutory compliance under the Digital Personal Data Protection Act, 2023.',
    },
  });
  await payload.updateGlobal({
    slug: 'hospital-settings',
    locale: 'hi',
    data: {
      hospitalName: 'अपोलो मेमोरियल सेंट्रल हॉस्पिटल',
      tagline: 'मल्टी-स्पेशलिटी हेल्थकेयर एवं रिसर्च इंस्टीट्यूट',
      city: 'मुंबई',
      address: 'प्लॉट 45, हिल रोड, बांद्रा वेस्ट, मुंबई 400050',
      aboutSummary:
        'बांद्रा वेस्ट, मुंबई स्थित अपोलो मेमोरियल सेंट्रल हॉस्पिटल 7 विशेषज्ञ विभागों और 24/7 आपातकालीन व आईसीयू सेवाओं के साथ उच्च गुणवत्ता वाली चिकित्सा प्रदान करता है।',
      mission: 'रोगी-केंद्रित, सुरक्षित और पारदर्शी चिकित्सा सेवा प्रदान करना।',
      vision: 'मुंबई और पश्चिमी भारत के लिए सुलभ एवं उन्नत स्वास्थ्य सेवाएं।',
      privacyPolicySummary:
        'आपका व्यक्तिगत डेटा केवल डिजिटल पर्सनल डेटा प्रोटेक्शन (DPDP) अधिनियम 2023 के तहत स्पष्ट सहमति के साथ स्वास्थ्य सेवाओं और अपॉइंटमेंट हेतु उपयोग किया जाता है।',
    },
  });

  // 3. Departments (7 HMS Departments)
  const deptIdBySlug = new Map<string, number>();
  for (const d of DEPARTMENTS_SEED) {
    const existing = await payload.find({
      collection: 'departments',
      where: { slug: { equals: d.slug } },
      limit: 1,
    });
    let docId: number;
    if (existing.docs[0]) {
      docId = Number(existing.docs[0].id);
      await payload.update({
        collection: 'departments',
        id: docId,
        locale: 'en',
        data: {
          hmsDepartmentId: d.hmsDepartmentId,
          code: d.code,
          slug: d.slug,
          name: d.name.en,
          summary: d.summary.en,
          conditionsTreated: d.conditionsTreated.en,
          isFeatured: d.isFeatured,
          displayOrder: d.displayOrder,
          _status: 'published',
        },
      });
    } else {
      const created = await payload.create({
        collection: 'departments',
        locale: 'en',
        data: {
          hmsDepartmentId: d.hmsDepartmentId,
          code: d.code,
          slug: d.slug,
          name: d.name.en,
          summary: d.summary.en,
          conditionsTreated: d.conditionsTreated.en,
          isFeatured: d.isFeatured,
          displayOrder: d.displayOrder,
          _status: 'published',
        },
      });
      docId = Number(created.id);
    }
    await payload.update({
      collection: 'departments',
      id: docId,
      locale: 'hi',
      data: {
        name: d.name.hi,
        summary: d.summary.hi,
        conditionsTreated: d.conditionsTreated.hi,
      },
    });
    deptIdBySlug.set(d.slug, docId);
  }

  // 4. Doctors (matching HMS seeded practitioners + department coverage)
  const doctorsSeed = [
    {
      hmsDoctorId: 'hms-doc-marcus-smith',
      slug: 'dr-marcus-smith',
      deptSlug: 'cardiology',
      fullName: { en: 'Dr. Marcus Smith', hi: 'डॉ. मार्कस स्मिथ' },
      designation: { en: 'Director — Interventional Cardiology', hi: 'निदेशक — इंटरवेंशनल कार्डियोलॉजी' },
      specialization: { en: 'Interventional Cardiology', hi: 'इंटरवेंशनल कार्डियोलॉजी' },
      qualification: 'MBBS, MD, FACC',
      experienceYears: 18,
      consultationFeeInr: 800,
      languagesSpoken: { en: 'English, Hindi', hi: 'अंग्रेज़ी, हिन्दी' },
      timingsSummary: { en: 'Mon–Sat: 09:30 AM – 01:30 PM', hi: 'सोम–शनि: सुबह 09:30 – दोपहर 01:30' },
      bio: {
        en: 'Dr. Marcus Smith leads complex coronary angioplasty, structural heart interventions, and preventive cardiology programs at Apollo Memorial Central Hospital.',
        hi: 'डॉ. मार्कस स्मिथ जटिल एंजियोप्लास्टी और निवारक हृदय देखभाल कार्यक्रमों का नेतृत्व करते हैं।',
      },
      isFeatured: true,
    },
    {
      hmsDoctorId: 'hms-doc-rachel-ray',
      slug: 'dr-rachel-ray',
      deptSlug: 'general-medicine',
      fullName: { en: 'Dr. Rachel Ray', hi: 'डॉ. रेचल रे' },
      designation: { en: 'Senior Consultant — Diagnostic Imaging & Medicine', hi: 'वरिष्ठ सलाहकार — डायग्नोस्टिक इमेजिंग एवं मेडिसिन' },
      specialization: { en: 'Diagnostic Radiology & Internal Medicine', hi: 'डायग्नोस्टिक रेडियोलॉजी एवं इंटरनल मेडिसिन' },
      qualification: 'MBBS, MD (Radiology)',
      experienceYears: 14,
      consultationFeeInr: 1000,
      languagesSpoken: { en: 'English, Hindi, Marathi', hi: 'अंग्रेज़ी, हिन्दी, मराठी' },
      timingsSummary: { en: 'Mon–Fri: 10:00 AM – 04:00 PM', hi: 'सोम–शुक्र: सुबह 10:00 – शाम 04:00' },
      bio: {
        en: 'Dr. Rachel Ray oversees cross-sectional CT/MRI diagnostics and multidisciplinary internal medicine evaluations.',
        hi: 'डॉ. रेचल रे सीटी/एमआरआई डायग्नोस्टिक्स और आंतरिक चिकित्सा मूल्यांकन की देखरेख करती हैं।',
      },
      isFeatured: true,
    },
    {
      hmsDoctorId: 'hms-doc-anil-kapoor',
      slug: 'dr-anil-kapoor',
      deptSlug: 'emergency',
      fullName: { en: 'Dr. Anil Kapoor', hi: 'डॉ. अनिल कपूर' },
      designation: { en: 'Lead — Critical Care & Anaesthesiology', hi: 'प्रमुख — क्रिटिकल केयर एवं एनेस्थिसियोलॉजी' },
      specialization: { en: 'Critical Care & Cardiac Anaesthesia', hi: 'क्रिटिकल केयर एवं कार्डियक एनेस्थीसिया' },
      qualification: 'MBBS, MD (Anaesthesiology)',
      experienceYears: 16,
      consultationFeeInr: 750,
      languagesSpoken: { en: 'English, Hindi', hi: 'अंग्रेज़ी, हिन्दी' },
      timingsSummary: { en: 'Mon–Sat: 08:00 AM – 02:00 PM', hi: 'सोम–शनि: सुबह 08:00 – दोपहर 02:00' },
      bio: {
        en: 'Dr. Anil Kapoor manages perioperative cardiac anaesthesia, ICU ventilation protocols, and rapid trauma resuscitation.',
        hi: 'डॉ. अनिल कपूर आईसीयू वेंटिलेशन प्रोटोकॉल और आपातकालीन ट्रॉमा देखभाल का प्रबंधन करते हैं।',
      },
      isFeatured: true,
    },
    {
      hmsDoctorId: 'hms-doc-priya-nair',
      slug: 'dr-priya-nair',
      deptSlug: 'neurology',
      fullName: { en: 'Dr. Priya Nair', hi: 'डॉ. प्रिया नायर' },
      designation: { en: 'Head — Stroke & Neurology', hi: 'प्रमुख — स्ट्रोक एवं न्यूरोलॉजी' },
      specialization: { en: 'Stroke & Neuro-Electrophysiology', hi: 'स्ट्रोक एवं न्यूरो-इलेक्ट्रोफिजियोलॉजी' },
      qualification: 'MBBS, MD, DM (Neurology)',
      experienceYears: 13,
      consultationFeeInr: 900,
      languagesSpoken: { en: 'English, Hindi, Malayalam', hi: 'अंग्रेज़ी, हिन्दी, मलयालम' },
      timingsSummary: { en: 'Mon–Sat: 11:00 AM – 03:00 PM', hi: 'सोम–शनि: सुबह 11:00 – दोपहर 03:00' },
      bio: {
        en: 'Dr. Priya Nair directs the 24/7 acute stroke thrombolysis pathway and refractory epilepsy clinic.',
        hi: 'डॉ. प्रिया नायर 24/7 स्ट्रोक थ्रोम्बोलिसिस और मिर्गी क्लिनिक का संचालन करती हैं।',
      },
      isFeatured: true,
    },
    {
      hmsDoctorId: 'hms-doc-rohan-deshmukh',
      slug: 'dr-rohan-deshmukh',
      deptSlug: 'orthopedics',
      fullName: { en: 'Dr. Rohan Deshmukh', hi: 'डॉ. रोहन देशमुख' },
      designation: { en: 'Chief Joint Replacement Surgeon', hi: 'मुख्य जॉइंट रिप्लेसमेंट सर्जन' },
      specialization: { en: 'Robotic Joint Replacement & Arthroscopy', hi: 'रोबोटिक जॉइंट रिप्लेसमेंट एवं आर्थोस्कोपी' },
      qualification: 'MBBS, MS (Ortho)',
      experienceYears: 15,
      consultationFeeInr: 850,
      languagesSpoken: { en: 'English, Hindi, Marathi', hi: 'अंग्रेज़ी, हिन्दी, मराठी' },
      timingsSummary: { en: 'Tue–Sat: 04:00 PM – 07:30 PM', hi: 'मंगल–शनि: शाम 04:00 – 07:30' },
      bio: {
        en: 'Dr. Rohan Deshmukh specializes in minimally invasive knee and hip replacement and ligament reconstruction.',
        hi: 'डॉ. रोहन देशमुख मिनिमली इनवेसिव घुटने व कूल्हे के प्रत्यारोपण के विशेषज्ञ हैं।',
      },
      isFeatured: false,
    },
    {
      hmsDoctorId: 'hms-doc-meera-joshi',
      slug: 'dr-meera-joshi',
      deptSlug: 'pediatrics',
      fullName: { en: 'Dr. Meera Joshi', hi: 'डॉ. मीरा जोशी' },
      designation: { en: 'Senior Pediatrician & Neonatologist', hi: 'वरिष्ठ बाल रोग एवं नवजात विशेषज्ञ' },
      specialization: { en: 'Pediatrics & Neonatology', hi: 'बाल रोग एवं नियोनेटोलॉजी' },
      qualification: 'MBBS, MD (Pediatrics)',
      experienceYears: 12,
      consultationFeeInr: 650,
      languagesSpoken: { en: 'English, Hindi, Marathi', hi: 'अंग्रेज़ी, हिन्दी, मराठी' },
      timingsSummary: { en: 'Mon–Sat: 09:00 AM – 01:00 PM', hi: 'सोम–शनि: सुबह 09:00 – दोपहर 01:00' },
      bio: {
        en: 'Dr. Meera Joshi provides Level-III NICU care, childhood immunization, and adolescent wellness guidance.',
        hi: 'डॉ. मीरा जोशी एनआईसीयू देखभाल और बच्चों के टीकाकरण का मार्गदर्शन करती हैं।',
      },
      isFeatured: false,
    },
    {
      hmsDoctorId: 'hms-doc-kavita-rao',
      slug: 'dr-kavita-rao',
      deptSlug: 'oncology',
      fullName: { en: 'Dr. Kavita Rao', hi: 'डॉ. कविता राव' },
      designation: { en: 'Senior Medical Oncologist', hi: 'वरिष्ठ मेडिकल ऑन्कोलॉजिस्ट' },
      specialization: { en: 'Medical Oncology & Immunotherapy', hi: 'मेडिकल ऑन्कोलॉजी एवं इम्यूनोथेरेपी' },
      qualification: 'MBBS, MD, DM (Medical Oncology)',
      experienceYears: 14,
      consultationFeeInr: 1100,
      languagesSpoken: { en: 'English, Hindi', hi: 'अंग्रेज़ी, हिन्दी' },
      timingsSummary: { en: 'Mon–Fri: 10:30 AM – 03:30 PM', hi: 'सोम–शुक्र: सुबह 10:30 – दोपहर 03:30' },
      bio: {
        en: 'Dr. Kavita Rao leads precision oncology tumor boards, targeted therapies, and daycare infusion protocols.',
        hi: 'डॉ. कविता राव प्रिसिजन ऑन्कोलॉजी और डे-केयर इन्फ्यूजन प्रोटोकॉल का नेतृत्व करती हैं।',
      },
      isFeatured: false,
    },
  ];

  for (const doc of doctorsSeed) {
    const deptId = deptIdBySlug.get(doc.deptSlug);
    if (!deptId) continue;
    const existing = await payload.find({
      collection: 'doctors',
      where: { slug: { equals: doc.slug } },
      limit: 1,
    });
    const baseEn = {
      hmsDoctorId: doc.hmsDoctorId,
      slug: doc.slug,
      fullName: doc.fullName.en,
      designation: doc.designation.en,
      specialization: doc.specialization.en,
      qualification: doc.qualification,
      experienceYears: doc.experienceYears,
      consultationFeeInr: doc.consultationFeeInr,
      languagesSpoken: doc.languagesSpoken.en,
      timingsSummary: doc.timingsSummary.en,
      bio: lexicalParagraph(doc.bio.en),
      department: deptId,
      isFeatured: doc.isFeatured,
      _status: 'published' as const,
    };
    let id: number;
    if (existing.docs[0]) {
      id = Number(existing.docs[0].id);
      await payload.update({
        collection: 'doctors',
        id,
        locale: 'en',
        data: baseEn,
      });
    } else {
      const created = await payload.create({
        collection: 'doctors',
        locale: 'en',
        data: baseEn,
      });
      id = Number(created.id);
    }

    await payload.update({
      collection: 'doctors',
      id,
      locale: 'hi',
      data: {
        fullName: doc.fullName.hi,
        designation: doc.designation.hi,
        specialization: doc.specialization.hi,
        languagesSpoken: doc.languagesSpoken.hi,
        timingsSummary: doc.timingsSummary.hi,
        bio: lexicalParagraph(doc.bio.hi),
      },
    });
  }

  // 5. Services
  const servicesSeed = [
    {
      slug: '24x7-emergency-trauma',
      deptSlug: 'emergency',
      title: { en: '24/7 Emergency & Cardiac Ambulance', hi: '24/7 आपातकालीन और कार्डियक एम्बुलेंस' },
      category: { en: 'Emergency Care', hi: 'आपातकालीन देखभाल' },
      summary: {
        en: 'Rapid 5-level triage, resuscitation bays, and GPS-equipped ACLS ambulances across Mumbai.',
        hi: 'मुंबई भर में त्वरित ट्रायज और जीपीएस-युक्त एसीएलएस एम्बुलेंस सेवा।',
      },
      isEmergency: true,
    },
    {
      slug: 'cath-lab-angioplasty',
      deptSlug: 'cardiology',
      title: { en: 'Digital Cath Lab & Primary Angioplasty', hi: 'डिजिटल कैथ लैब एवं प्राइमरी एंजियोप्लास्टी' },
      category: { en: 'Cardiac Diagnostics', hi: 'हृदय निदान' },
      summary: {
        en: 'Round-the-clock coronary angiography, stenting, and pacemaker implantation.',
        hi: 'चौबीसों घंटे कोरोनरी एंजियोग्राफी और स्टेंटिंग सुविधा।',
      },
      isEmergency: false,
    },
    {
      slug: 'mri-ct-diagnostics',
      deptSlug: 'general-medicine',
      title: { en: '3T MRI, 128-Slice CT & NABL-Aligned Lab', hi: '3T एमआरआई, 128-स्लाइस सीटी एवं लैब' },
      category: { en: 'Diagnostics', hi: 'डायग्नोस्टिक्स' },
      summary: {
        en: 'Same-day digital pathology and radiology reporting accessible in the Patient Portal.',
        hi: 'रोगी पोर्टल पर उसी दिन डिजिटल पैथोलॉजी और रेडियोलॉजी रिपोर्ट।',
      },
      isEmergency: false,
    },
  ];
  for (const s of servicesSeed) {
    const existing = await payload.find({ collection: 'services', where: { slug: { equals: s.slug } }, limit: 1 });
    const deptId = deptIdBySlug.get(s.deptSlug);
    const id = existing.docs[0]
      ? existing.docs[0].id
      : (
          await payload.create({
            collection: 'services',
            locale: 'en',
            data: {
              slug: s.slug,
              title: s.title.en,
              category: s.category.en,
              summary: s.summary.en,
              isEmergency: s.isEmergency,
              department: deptId,
              _status: 'published',
            },
          })
        ).id;
    await payload.update({
      collection: 'services',
      id,
      locale: 'hi',
      data: { title: s.title.hi, category: s.category.hi, summary: s.summary.hi },
    });
  }

  // 6. Health Packages
  const packagesSeed = [
    {
      slug: 'executive-heart-check',
      title: { en: 'Executive Cardiac & Whole-Body Check', hi: 'एग्जीक्यूटिव हार्ट एवं फुल-बॉडी चेकअप' },
      description: {
        en: 'Comprehensive preventive evaluation covering cardiac risk markers, liver, kidney, and metabolic health.',
        hi: 'हृदय, लिवर, किडनी और मेटाबॉलिक स्वास्थ्य की संपूर्ण निवारक जांच।',
      },
      priceInr: 5500,
      discountedPriceInr: 3999,
      testsIncluded: {
        en: 'CBC, Lipid Profile, HbA1c, LFT, KFT, ECG, 2D Echo, Chest X-Ray, Physician Consultation',
        hi: 'सीबीसी, लिपिड प्रोफाइल, HbA1c, लिवर व किडनी टेस्ट, ईसीजी, 2डी इको, डॉक्टर परामर्श',
      },
      idealFor: { en: 'Adults 30+ years', hi: '30 वर्ष से अधिक वयस्क' },
    },
    {
      slug: 'senior-citizen-wellness',
      title: { en: 'Senior Citizen Comprehensive Wellness', hi: 'वरिष्ठ नागरिक समग्र स्वास्थ्य पैकेज' },
      description: {
        en: 'Tailored geriatric screening for bone density, diabetes, thyroid, and cardiovascular health.',
        hi: 'वरिष्ठ नागरिकों के लिए हड्डी, मधुमेह, थायरॉइड और हृदय की विशेष जांच।',
      },
      priceInr: 6500,
      discountedPriceInr: 4799,
      testsIncluded: {
        en: 'CBC, Vitamin D, Vitamin B12, TSH, HbA1c, KFT, Urine Routine, ECG, Cardiologist Review',
        hi: 'सीबीसी, विटामिन D, B12, थायरॉइड, HbA1c, किडनी टेस्ट, ईसीजी, विशेषज्ञ परामर्श',
      },
      idealFor: { en: 'Seniors 60+ years', hi: '60 वर्ष से अधिक वरिष्ठ नागरिक' },
    },
  ];
  for (const pkg of packagesSeed) {
    const existing = await payload.find({ collection: 'health-packages', where: { slug: { equals: pkg.slug } }, limit: 1 });
    const id = existing.docs[0]
      ? existing.docs[0].id
      : (
          await payload.create({
            collection: 'health-packages',
            locale: 'en',
            data: {
              slug: pkg.slug,
              title: pkg.title.en,
              description: pkg.description.en,
              priceInr: pkg.priceInr,
              discountedPriceInr: pkg.discountedPriceInr,
              testsIncluded: pkg.testsIncluded.en,
              idealFor: pkg.idealFor.en,
              isActive: true,
              _status: 'published',
            },
          })
        ).id;
    await payload.update({
      collection: 'health-packages',
      id,
      locale: 'hi',
      data: {
        title: pkg.title.hi,
        description: pkg.description.hi,
        testsIncluded: pkg.testsIncluded.hi,
        idealFor: pkg.idealFor.hi,
      },
    });
  }

  // 7. Blogs
  const blogsSeed = [
    {
      slug: 'recognizing-golden-hour-stroke-signs',
      title: {
        en: 'Recognizing Stroke Early: Why the Golden Hour Saves Lives',
        hi: 'स्ट्रोक के शुरुआती लक्षण पहचानें: गोल्डन आवर क्यों जीवन बचाता है',
      },
      excerpt: {
        en: 'Learn the BE-FAST warning signs and how rapid emergency arrival enables clot-busting therapy.',
        hi: 'BE-FAST लक्षण जानें और समय पर अस्पताल पहुंचने से कैसे जीवन बचाया जा सकता है।',
      },
      content: {
        en: 'Balance loss, Eye vision changes, Face drooping, Arm weakness, and Speech difficulty require calling 1066 immediately. Reaching a stroke-ready center within 4.5 hours enables thrombolysis.',
        hi: 'चेहरे का टेढ़ापन, हाथ में कमजोरी या बोलने में कठिनाई होने पर तुरंत 1066 पर कॉल करें। 4.5 घंटे के भीतर अस्पताल पहुंचना जीवनरक्षक होता है।',
      },
      category: { en: 'Neurology', hi: 'न्यूरोलॉजी' },
    },
    {
      slug: 'preventive-heart-screening-india',
      title: {
        en: 'Preventive Heart Screening After 30 in Urban India',
        hi: '30 की उम्र के बाद हृदय की निवारक जांच क्यों ज़रूरी है',
      },
      excerpt: {
        en: 'Annual lipid, blood sugar, and blood pressure checks catch silent cardiac risk factors early.',
        hi: 'वार्षिक लिपिड, ब्लड शुगर और ब्लड प्रेशर जांच से हृदय जोखिम समय रहते पकड़े जाते हैं।',
      },
      content: {
        en: 'South Asians face earlier onset of coronary artery disease. Combine 150 minutes of weekly brisk walking with annual HbA1c and lipid screening.',
        hi: 'नियमित व्यायाम, संतुलित आहार और वार्षिक HbA1c व लिपिड जांच से हृदय रोग का खतरा काफी कम किया जा सकता है।',
      },
      category: { en: 'Cardiology', hi: 'हृदय स्वास्थ्य' },
    },
  ];
  for (const b of blogsSeed) {
    const existing = await payload.find({ collection: 'blogs', where: { slug: { equals: b.slug } }, limit: 1 });
    const id = existing.docs[0]
      ? existing.docs[0].id
      : (
          await payload.create({
            collection: 'blogs',
            locale: 'en',
            data: {
              slug: b.slug,
              title: b.title.en,
              excerpt: b.excerpt.en,
              content: lexicalParagraph(b.content.en),
              category: b.category.en,
              authorName: 'Apollo Memorial Clinical Editorial Board',
              publishedAt: new Date().toISOString(),
              _status: 'published',
            },
          })
        ).id;
    await payload.update({
      collection: 'blogs',
      id,
      locale: 'hi',
      data: {
        title: b.title.hi,
        excerpt: b.excerpt.hi,
        content: lexicalParagraph(b.content.hi),
        category: b.category.hi,
      },
    });
  }

  // 8. FAQs
  const faqsSeed = [
    {
      question: { en: 'How do I book an OPD appointment online?', hi: 'मैं ऑनलाइन ओपीडी अपॉइंटमेंट कैसे बुक कर सकता/सकती हूँ?' },
      answer: {
        en: 'Select your department, choose a doctor and available date, pick a real-time slot, and confirm with your mobile number or UHID.',
        hi: 'विभाग, डॉक्टर और तारीख चुनें, उपलब्ध समय स्लॉट चुनें और अपने मोबाइल नंबर या UHID से बुकिंग पक्की करें।',
      },
      category: { en: 'Appointments', hi: 'अपॉइंटमेंट' },
      sortOrder: 1,
    },
    {
      question: { en: 'Is cashless insurance / TPA accepted?', hi: 'क्या कैशलेस बीमा / टीपीए स्वीकार किया जाता है?' },
      answer: {
        en: 'Yes, our Insurance Desk supports major TPAs and insurers. Please carry your policy card and government photo ID at admission.',
        hi: 'हाँ, हमारा बीमा डेस्क प्रमुख टीपीए और बीमा कंपनियों के साथ कैशलेस सुविधा प्रदान करता है।',
      },
      category: { en: 'Insurance', hi: 'बीमा' },
      sortOrder: 2,
    },
  ];
  const existingFaqs = await payload.find({ collection: 'faqs', limit: 10 });
  if (existingFaqs.docs.length === 0) {
    for (const f of faqsSeed) {
      const created = await payload.create({
        collection: 'faqs',
        locale: 'en',
        data: {
          question: f.question.en,
          answer: f.answer.en,
          category: f.category.en,
          sortOrder: f.sortOrder,
          _status: 'published',
        },
      });
      await payload.update({
        collection: 'faqs',
        id: created.id,
        locale: 'hi',
        data: {
          question: f.question.hi,
          answer: f.answer.hi,
          category: f.category.hi,
        },
      });
    }
  }

  // 9. Careers
  const careersSeed = [
    {
      slug: 'staff-nurse-icu',
      title: { en: 'Critical Care Staff Nurse (ICU)', hi: 'क्रिटिकल केयर स्टाफ नर्स (ICU)' },
      departmentName: { en: 'ICU & Critical Care', hi: 'आईसीयू एवं क्रिटिकल केयर' },
      location: { en: 'Bandra West, Mumbai', hi: 'बांद्रा वेस्ट, मुंबई' },
      employmentType: 'FULL_TIME' as const,
      experienceRequired: { en: '2–5 years ICU experience', hi: '2–5 वर्ष आईसीयू अनुभव' },
      description: {
        en: 'B.Sc Nursing / GNM with Maharashtra Nursing Council registration for 24x7 rotational ICU shifts.',
        hi: 'महाराष्ट्र नर्सिंग काउंसिल पंजीकरण के साथ बी.एससी नर्सिंग / जीएनएम।',
      },
    },
  ];
  for (const c of careersSeed) {
    const existing = await payload.find({ collection: 'careers', where: { slug: { equals: c.slug } }, limit: 1 });
    if (existing.docs.length === 0) {
      const created = await payload.create({
        collection: 'careers',
        locale: 'en',
        data: {
          slug: c.slug,
          title: c.title.en,
          departmentName: c.departmentName.en,
          location: c.location.en,
          employmentType: c.employmentType,
          experienceRequired: c.experienceRequired.en,
          description: c.description.en,
          isActive: true,
          _status: 'published',
        },
      });
      await payload.update({
        collection: 'careers',
        id: created.id,
        locale: 'hi',
        data: {
          title: c.title.hi,
          departmentName: c.departmentName.hi,
          location: c.location.hi,
          experienceRequired: c.experienceRequired.hi,
          description: c.description.hi,
        },
      });
    }
  }

  // 10. Gallery Items
  const existingGallery = await payload.find({ collection: 'gallery-items', limit: 5 });
  if (existingGallery.docs.length === 0) {
    const items = [
      {
        title: { en: 'Modular Cardiac Operation Theatre', hi: 'मॉड्यूलर कार्डियक ऑपरेशन थिएटर' },
        caption: { en: 'HEPA-filtered laminar airflow surgical suite', hi: 'HEPA-फिल्टर्ड लैमिनार एयरफ्लो सर्जिकल सुइट' },
        category: { en: 'Facilities', hi: 'सुविधाएं' },
        imageUrl: '/images/gallery-ot.svg',
        sortOrder: 1,
      },
      {
        title: { en: '24/7 Emergency & Triage Bay', hi: '24/7 आपातकालीन और ट्रायज बे' },
        caption: { en: 'Dedicated trauma resuscitation and rapid diagnostics', hi: 'समर्पित ट्रॉमा पुनर्जीवन एवं त्वरित निदान' },
        category: { en: 'Emergency', hi: 'आपातकालीन' },
        imageUrl: '/images/gallery-emergency.svg',
        sortOrder: 2,
      },
    ];
    for (const g of items) {
      const created = await payload.create({
        collection: 'gallery-items',
        locale: 'en',
        data: {
          title: g.title.en,
          caption: g.caption.en,
          category: g.category.en,
          imageUrl: g.imageUrl,
          sortOrder: g.sortOrder,
          _status: 'published',
        },
      });
      await payload.update({
        collection: 'gallery-items',
        id: created.id,
        locale: 'hi',
        data: { title: g.title.hi, caption: g.caption.hi, category: g.category.hi },
      });
    }
  }

  // 11. Insurance / TPAs
  const tpas = [
    { name: 'Medi Assist India TPA', tpaCode: 'MEDI-ASSIST', partnerType: 'TPA' as const, helplinePhone: '1800-425-9449' },
    { name: 'MDIndia Health Insurance TPA', tpaCode: 'MD-INDIA', partnerType: 'TPA' as const, helplinePhone: '1800-233-4505' },
    { name: 'Star Health & Allied Insurance', tpaCode: 'STAR-HEALTH', partnerType: 'INSURER' as const, helplinePhone: '1800-425-2255' },
    { name: 'HDFC ERGO Health Insurance', tpaCode: 'HDFC-ERGO', partnerType: 'INSURER' as const, helplinePhone: '1800-266-0700' },
  ];
  for (const t of tpas) {
    const existing = await payload.find({ collection: 'insurance-tpas', where: { tpaCode: { equals: t.tpaCode } }, limit: 1 });
    if (existing.docs.length === 0) {
      await payload.create({
        collection: 'insurance-tpas',
        locale: 'en',
        data: {
          name: t.name,
          tpaCode: t.tpaCode,
          partnerType: t.partnerType,
          helplinePhone: t.helplinePhone,
          cashlessAvailable: true,
          isActive: true,
          _status: 'published',
        },
      });
    }
  }

  console.log('CMS seed completed: Apollo Memorial Central Hospital (7 departments, 7 doctors, packages, blogs, FAQs, careers, gallery, TPAs)');
}

await seed();

