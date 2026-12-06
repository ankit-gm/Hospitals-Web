import {
  HospitalPublicSettings,
  PublicBlogDto,
  PublicCareerDto,
  PublicDepartmentDto,
  PublicDoctorDto,
  PublicFaqDto,
  PublicGalleryItemDto,
  PublicHealthPackageDto,
  PublicInsuranceTpaDto,
  PublicServiceDto,
} from '../types/public-content';
import { SupportedLocale } from './locales';

export interface PublicCatalogSnapshot {
  hospital: HospitalPublicSettings;
  departments: PublicDepartmentDto[];
  doctors: PublicDoctorDto[];
  services: PublicServiceDto[];
  packages: PublicHealthPackageDto[];
  blogs: PublicBlogDto[];
  faqs: PublicFaqDto[];
  careers: PublicCareerDto[];
  gallery: PublicGalleryItemDto[];
  insuranceTpas: PublicInsuranceTpaDto[];
}

export function getDefaultCatalog(locale: SupportedLocale): PublicCatalogSnapshot {
  const isHi = locale === 'hi';

  const hospital: HospitalPublicSettings = {
    hospitalName: isHi
      ? 'अपोलो मेमोरियल सेंट्रल हॉस्पिटल'
      : process.env.NEXT_PUBLIC_HOSPITAL_NAME || 'Apollo Memorial Central Hospital',
    tagline: isHi
      ? 'मल्टी-स्पेशलिटी हेल्थकेयर एवं रिसर्च इंस्टीट्यूट'
      : 'Multi-Specialty Healthcare & Research Institute',
    city: isHi ? 'मुंबई' : process.env.NEXT_PUBLIC_HOSPITAL_CITY || 'Mumbai',
    emergencyHelpline: process.env.NEXT_PUBLIC_EMERGENCY_PHONE || '+91 22 2640 1000',
    ambulanceHelpline: process.env.NEXT_PUBLIC_AMBULANCE_HELPLINE || '1066',
    email: 'care@apollomemorial.in',
    address: isHi
      ? 'प्लॉट 45, हिल रोड, बांद्रा वेस्ट, मुंबई 400050'
      : 'Plot 45, Hill Road, Bandra West, Mumbai 400050',
    accreditationText: null,
    aboutSummary: isHi
      ? 'बांद्रा वेस्ट, मुंबई स्थित अपोलो मेमोरियल सेंट्रल हॉस्पिटल 7 विशेषज्ञ विभागों और 24/7 आपातकालीन व आईसीयू सेवाओं के साथ उच्च गुणवत्ता वाली चिकित्सा प्रदान करता है।'
      : 'Apollo Memorial Central Hospital in Bandra West, Mumbai delivers evidence-based multi-specialty care across 7 clinical departments with 24/7 emergency and ICU support.',
    mission: isHi
      ? 'रोगी-केंद्रित, सुरक्षित और पारदर्शी चिकित्सा सेवा प्रदान करना।'
      : 'Provide safe, transparent, patient-first clinical excellence backed by digital health interoperability.',
    vision: isHi
      ? 'मुंबई और पश्चिमी भारत के लिए सुलभ एवं उन्नत स्वास्थ्य सेवाएं।'
      : 'Accessible quaternary healthcare for Mumbai and western India.',
    privacyPolicyVersion: process.env.DPDP_CONSENT_POLICY_VERSION || '2026.1',
    privacyPolicySummary: isHi
      ? 'आपका व्यक्तिगत डेटा केवल डिजिटल पर्सनल डेटा प्रोटेक्शन (DPDP) अधिनियम 2023 के तहत स्पष्ट सहमति के साथ स्वास्थ्य सेवाओं और अपॉइंटमेंट हेतु उपयोग किया जाता है।'
      : 'We process personal data strictly for consented healthcare delivery, appointment coordination, and statutory compliance under the Digital Personal Data Protection Act, 2023.',
  };

  const departments: PublicDepartmentDto[] = [
    {
      id: 'dept-card',
      hmsDepartmentId: 'hms-dept-card',
      code: 'CARD',
      slug: 'cardiology',
      name: isHi ? 'हृदय रोग विभाग (कार्डियोलॉजी)' : 'Cardiology',
      summary: isHi
        ? 'संपूर्ण हृदय देखभाल, इंटरवेंशनल कार्डियोलॉजी और कार्डियक क्रिटिकल केयर।'
        : 'Comprehensive heart, interventional cardiology, electrophysiology, and cardiac critical care.',
      conditionsTreated: isHi
        ? 'कोरोनरी आर्टरी रोग, अनियमित धड़कन, हार्ट फेल्योर, उच्च रक्तचाप'
        : 'Coronary artery disease, arrhythmias, heart failure, hypertension, valvular heart disease',
      isFeatured: true,
      displayOrder: 1,
    },
    {
      id: 'dept-neur',
      hmsDepartmentId: 'hms-dept-neur',
      code: 'NEUR',
      slug: 'neurology',
      name: isHi ? 'न्यूरोलॉजी (मस्तिष्क एवं तंत्रिका)' : 'Neurology',
      summary: isHi
        ? 'उन्नत स्ट्रोक यूनिट, मिर्गी क्लिनिक और मस्तिष्क व रीढ़ की हड्डी का उपचार।'
        : 'Advanced stroke unit, epilepsy clinic, neurosurgery support, and movement disorder care.',
      conditionsTreated: isHi
        ? 'स्ट्रोक, मिर्गी, माइग्रेन, पार्किंसंस रोग, न्यूरोपैथी'
        : 'Acute stroke, epilepsy, migraine, Parkinson disease, neuropathy, spine disorders',
      isFeatured: true,
      displayOrder: 2,
    },
    {
      id: 'dept-onco',
      hmsDepartmentId: 'hms-dept-onco',
      code: 'ONCO',
      slug: 'oncology',
      name: isHi ? 'कैंसर रोग विभाग (ऑन्कोलॉजी)' : 'Oncology',
      summary: isHi
        ? 'मेडिकल, सर्जिकल और डे-केयर कीमोथेरेपी सहित समग्र कैंसर उपचार।'
        : 'Multidisciplinary medical, surgical, and daycare infusion oncology services.',
      conditionsTreated: isHi
        ? 'ठोस ट्यूमर, रक्त कैंसर, टारगेटेड थेरेपी और पेलिएटिव केयर'
        : 'Solid tumours, haematologic malignancies, targeted therapy, palliative care',
      isFeatured: true,
      displayOrder: 3,
    },
    {
      id: 'dept-orth',
      hmsDepartmentId: 'hms-dept-orth',
      code: 'ORTH',
      slug: 'orthopedics',
      name: isHi ? 'हड्डी एवं जोड़ रोग (ऑर्थोपेडिक्स)' : 'Orthopedics',
      summary: isHi
        ? 'जॉइंट रिप्लेसमेंट, आर्थोस्कोपी, ट्रॉमा और खेल चोट पुनर्वास।'
        : 'Joint replacement, arthroscopy, trauma orthopedics, and sports injury rehabilitation.',
      conditionsTreated: isHi
        ? 'ऑस्टियोआर्थराइटिस, लिगामेंट चोट, जटिल फ्रैक्चर'
        : 'Osteoarthritis, ACL tears, complex fractures, spine deformities',
      isFeatured: true,
      displayOrder: 4,
    },
    {
      id: 'dept-gmed',
      hmsDepartmentId: 'hms-dept-gmed',
      code: 'GMED',
      slug: 'general-medicine',
      name: isHi ? 'सामान्य चिकित्सा (जनरल मेडिसिन)' : 'General Medicine',
      summary: isHi
        ? 'इंटरनल मेडिसिन, मधुमेह देखभाल, संक्रामक रोग और निवारक स्वास्थ्य जांच।'
        : 'Internal medicine, diabetes and metabolic care, infectious disease, and preventive check-ups.',
      conditionsTreated: isHi
        ? 'मधुमेह, थायरॉइड, बुखार, उच्च रक्तचाप, श्वसन संक्रमण'
        : 'Diabetes, thyroid disorders, seasonal fevers, hypertension, respiratory infections',
      isFeatured: false,
      displayOrder: 5,
    },
    {
      id: 'dept-pedi',
      hmsDepartmentId: 'hms-dept-pedi',
      code: 'PEDI',
      slug: 'pediatrics',
      name: isHi ? 'बाल रोग विभाग (पीडियाट्रिक्स)' : 'Pediatrics',
      summary: isHi
        ? 'नवजात गहन चिकित्सा (NICU), टीकाकरण और बाल स्वास्थ्य क्लिनिक।'
        : 'Neonatal intensive care (NICU), pediatric vaccinations, and child growth & wellness clinics.',
      conditionsTreated: isHi
        ? 'नवजात देखभाल, बाल दमा, टीकाकरण, विकास निगरानी'
        : 'Newborn care, childhood asthma, immunization, developmental milestones',
      isFeatured: false,
      displayOrder: 6,
    },
    {
      id: 'dept-emer',
      hmsDepartmentId: 'hms-dept-emer',
      code: 'EMER',
      slug: 'emergency',
      name: isHi ? 'आपातकालीन एवं ट्रॉमा सेवाएं' : 'Emergency & Trauma',
      summary: isHi
        ? '24/7 लेवल-1 आपातकालीन चिकित्सा, रैपिड ट्रायज और एम्बुलेंस सेवा।'
        : '24/7 Level-1 emergency resuscitation, rapid triage, ambulance dispatch, and MLC support.',
      conditionsTreated: isHi
        ? 'पॉलीट्रॉमा, हार्ट अटैक, स्ट्रोक गोल्डन-आवर केयर'
        : 'Polytrauma, acute myocardial infarction, stroke golden-hour care, poisoning',
      isFeatured: true,
      displayOrder: 7,
    },
  ];

  const doctors: PublicDoctorDto[] = [
    {
      id: 'doc-marcus-smith',
      hmsDoctorId: 'hms-doc-marcus-smith',
      slug: 'dr-marcus-smith',
      fullName: isHi ? 'डॉ. मार्कस स्मिथ' : 'Dr. Marcus Smith',
      designation: isHi ? 'निदेशक — इंटरवेंशनल कार्डियोलॉजी' : 'Director — Interventional Cardiology',
      specialization: isHi ? 'इंटरवेंशनल कार्डियोलॉजी' : 'Interventional Cardiology',
      qualification: 'MBBS, MD, FACC',
      experienceYears: 18,
      consultationFeeInr: 800,
      languagesSpoken: isHi ? 'अंग्रेज़ी, हिन्दी' : 'English, Hindi',
      timingsSummary: isHi ? 'सोम–शनि: सुबह 09:30 – दोपहर 01:30' : 'Mon–Sat: 09:30 AM – 01:30 PM',
      bioText: isHi
        ? 'डॉ. मार्कस स्मिथ जटिल एंजियोप्लास्टी और निवारक हृदय देखभाल कार्यक्रमों का नेतृत्व करते हैं।'
        : 'Dr. Marcus Smith leads complex coronary angioplasty, structural heart interventions, and preventive cardiology programs at Apollo Memorial Central Hospital.',
      departmentId: 'dept-card',
      departmentSlug: 'cardiology',
      departmentName: departments[0]!.name,
      isFeatured: true,
    },
    {
      id: 'doc-rachel-ray',
      hmsDoctorId: 'hms-doc-rachel-ray',
      slug: 'dr-rachel-ray',
      fullName: isHi ? 'डॉ. रेचल रे' : 'Dr. Rachel Ray',
      designation: isHi
        ? 'वरिष्ठ सलाहकार — डायग्नोस्टिक इमेजिंग एवं मेडिसिन'
        : 'Senior Consultant — Diagnostic Imaging & Medicine',
      specialization: isHi
        ? 'डायग्नोस्टिक रेडियोलॉजी एवं इंटरनल मेडिसिन'
        : 'Diagnostic Radiology & Internal Medicine',
      qualification: 'MBBS, MD (Radiology)',
      experienceYears: 14,
      consultationFeeInr: 1000,
      languagesSpoken: isHi ? 'अंग्रेज़ी, हिन्दी, मराठी' : 'English, Hindi, Marathi',
      timingsSummary: isHi ? 'सोम–शुक्र: सुबह 10:00 – शाम 04:00' : 'Mon–Fri: 10:00 AM – 04:00 PM',
      bioText: isHi
        ? 'डॉ. रेचल रे सीटी/एमआरआई डायग्नोस्टिक्स और आंतरिक चिकित्सा मूल्यांकन की देखरेख करती हैं।'
        : 'Dr. Rachel Ray oversees cross-sectional CT/MRI diagnostics and multidisciplinary internal medicine evaluations.',
      departmentId: 'dept-gmed',
      departmentSlug: 'general-medicine',
      departmentName: departments[4]!.name,
      isFeatured: true,
    },
    {
      id: 'doc-anil-kapoor',
      hmsDoctorId: 'hms-doc-anil-kapoor',
      slug: 'dr-anil-kapoor',
      fullName: isHi ? 'डॉ. अनिल कपूर' : 'Dr. Anil Kapoor',
      designation: isHi ? 'प्रमुख — क्रिटिकल केयर एवं एनेस्थिसियोलॉजी' : 'Lead — Critical Care & Anaesthesiology',
      specialization: isHi ? 'क्रिटिकल केयर एवं कार्डियक एनेस्थीसिया' : 'Critical Care & Cardiac Anaesthesia',
      qualification: 'MBBS, MD (Anaesthesiology)',
      experienceYears: 16,
      consultationFeeInr: 750,
      languagesSpoken: isHi ? 'अंग्रेज़ी, हिन्दी' : 'English, Hindi',
      timingsSummary: isHi ? 'सोम–शनि: सुबह 08:00 – दोपहर 02:00' : 'Mon–Sat: 08:00 AM – 02:00 PM',
      bioText: isHi
        ? 'डॉ. अनिल कपूर आईसीयू वेंटिलेशन प्रोटोकॉल और आपातकालीन ट्रॉमा देखभाल का प्रबंधन करते हैं।'
        : 'Dr. Anil Kapoor manages perioperative cardiac anaesthesia, ICU ventilation protocols, and rapid trauma resuscitation.',
      departmentId: 'dept-emer',
      departmentSlug: 'emergency',
      departmentName: departments[6]!.name,
      isFeatured: true,
    },
    {
      id: 'doc-priya-nair',
      hmsDoctorId: 'hms-doc-priya-nair',
      slug: 'dr-priya-nair',
      fullName: isHi ? 'डॉ. प्रिया नायर' : 'Dr. Priya Nair',
      designation: isHi ? 'प्रमुख — स्ट्रोक एवं न्यूरोलॉजी' : 'Head — Stroke & Neurology',
      specialization: isHi ? 'स्ट्रोक एवं न्यूरो-इलेक्ट्रोफिजियोलॉजी' : 'Stroke & Neuro-Electrophysiology',
      qualification: 'MBBS, MD, DM (Neurology)',
      experienceYears: 13,
      consultationFeeInr: 900,
      languagesSpoken: isHi ? 'अंग्रेज़ी, हिन्दी, मलयालम' : 'English, Hindi, Malayalam',
      timingsSummary: isHi ? 'सोम–शनि: सुबह 11:00 – दोपहर 03:00' : 'Mon–Sat: 11:00 AM – 03:00 PM',
      bioText: isHi
        ? 'डॉ. प्रिया नायर 24/7 स्ट्रोक थ्रोम्बोलिसिस और मिर्गी क्लिनिक का संचालन करती हैं।'
        : 'Dr. Priya Nair directs the 24/7 acute stroke thrombolysis pathway and refractory epilepsy clinic.',
      departmentId: 'dept-neur',
      departmentSlug: 'neurology',
      departmentName: departments[1]!.name,
      isFeatured: true,
    },
    {
      id: 'doc-rohan-deshmukh',
      hmsDoctorId: 'hms-doc-rohan-deshmukh',
      slug: 'dr-rohan-deshmukh',
      fullName: isHi ? 'डॉ. रोहन देशमुख' : 'Dr. Rohan Deshmukh',
      designation: isHi ? 'मुख्य जॉइंट रिप्लेसमेंट सर्जन' : 'Chief Joint Replacement Surgeon',
      specialization: isHi ? 'रोबोटिक जॉइंट रिप्लेसमेंट एवं आर्थोस्कोपी' : 'Robotic Joint Replacement & Arthroscopy',
      qualification: 'MBBS, MS (Ortho)',
      experienceYears: 15,
      consultationFeeInr: 850,
      languagesSpoken: isHi ? 'अंग्रेज़ी, हिन्दी, मराठी' : 'English, Hindi, Marathi',
      timingsSummary: isHi ? 'मंगल–शनि: शाम 04:00 – 07:30' : 'Tue–Sat: 04:00 PM – 07:30 PM',
      bioText: isHi
        ? 'डॉ. रोहन देशमुख मिनिमली इनवेसिव घुटने व कूल्हे के प्रत्यारोपण के विशेषज्ञ हैं।'
        : 'Dr. Rohan Deshmukh specializes in minimally invasive knee and hip replacement and ligament reconstruction.',
      departmentId: 'dept-orth',
      departmentSlug: 'orthopedics',
      departmentName: departments[3]!.name,
      isFeatured: false,
    },
    {
      id: 'doc-meera-joshi',
      hmsDoctorId: 'hms-doc-meera-joshi',
      slug: 'dr-meera-joshi',
      fullName: isHi ? 'डॉ. मीरा जोशी' : 'Dr. Meera Joshi',
      designation: isHi ? 'वरिष्ठ बाल रोग एवं नवजात विशेषज्ञ' : 'Senior Pediatrician & Neonatologist',
      specialization: isHi ? 'बाल रोग एवं नियोनेटोलॉजी' : 'Pediatrics & Neonatology',
      qualification: 'MBBS, MD (Pediatrics)',
      experienceYears: 12,
      consultationFeeInr: 650,
      languagesSpoken: isHi ? 'अंग्रेज़ी, हिन्दी, मराठी' : 'English, Hindi, Marathi',
      timingsSummary: isHi ? 'सोम–शनि: सुबह 09:00 – दोपहर 01:00' : 'Mon–Sat: 09:00 AM – 01:00 PM',
      bioText: isHi
        ? 'डॉ. मीरा जोशी एनआईसीयू देखभाल और बच्चों के टीकाकरण का मार्गदर्शन करती हैं।'
        : 'Dr. Meera Joshi provides Level-III NICU care, childhood immunization, and adolescent wellness guidance.',
      departmentId: 'dept-pedi',
      departmentSlug: 'pediatrics',
      departmentName: departments[5]!.name,
      isFeatured: false,
    },
    {
      id: 'doc-kavita-rao',
      hmsDoctorId: 'hms-doc-kavita-rao',
      slug: 'dr-kavita-rao',
      fullName: isHi ? 'डॉ. कविता राव' : 'Dr. Kavita Rao',
      designation: isHi ? 'वरिष्ठ मेडिकल ऑन्कोलॉजिस्ट' : 'Senior Medical Oncologist',
      specialization: isHi ? 'मेडिकल ऑन्कोलॉजी एवं इम्यूनोथेरेपी' : 'Medical Oncology & Immunotherapy',
      qualification: 'MBBS, MD, DM (Medical Oncology)',
      experienceYears: 14,
      consultationFeeInr: 1100,
      languagesSpoken: isHi ? 'अंग्रेज़ी, हिन्दी' : 'English, Hindi',
      timingsSummary: isHi ? 'सोम–शुक्र: सुबह 10:30 – दोपहर 03:30' : 'Mon–Fri: 10:30 AM – 03:30 PM',
      bioText: isHi
        ? 'डॉ. कविता राव प्रिसिजन ऑन्कोलॉजी और डे-केयर इन्फ्यूजन प्रोटोकॉल का नेतृत्व करती हैं।'
        : 'Dr. Kavita Rao leads precision oncology tumor boards, targeted therapies, and daycare infusion protocols.',
      departmentId: 'dept-onco',
      departmentSlug: 'oncology',
      departmentName: departments[2]!.name,
      isFeatured: false,
    },
  ];

  const services: PublicServiceDto[] = [
    {
      id: 'svc-emergency',
      slug: '24x7-emergency-trauma',
      title: isHi ? '24/7 आपातकालीन और कार्डियक एम्बुलेंस' : '24/7 Emergency & Cardiac Ambulance',
      category: isHi ? 'आपातकालीन देखभाल' : 'Emergency Care',
      summary: isHi
        ? 'मुंबई भर में त्वरित ट्रायज और जीपीएस-युक्त एसीएलएस एम्बुलेंस सेवा।'
        : 'Rapid 5-level triage, resuscitation bays, and GPS-equipped ACLS ambulances across Mumbai.',
      isEmergency: true,
      departmentSlug: 'emergency',
    },
    {
      id: 'svc-cathlab',
      slug: 'cath-lab-angioplasty',
      title: isHi ? 'डिजिटल कैथ लैब एवं प्राइमरी एंजियोप्लास्टी' : 'Digital Cath Lab & Primary Angioplasty',
      category: isHi ? 'हृदय निदान' : 'Cardiac Diagnostics',
      summary: isHi
        ? 'चौबीसों घंटे कोरोनरी एंजियोग्राफी और स्टेंटिंग सुविधा।'
        : 'Round-the-clock coronary angiography, stenting, and pacemaker implantation.',
      isEmergency: false,
      departmentSlug: 'cardiology',
    },
    {
      id: 'svc-imaging',
      slug: 'mri-ct-diagnostics',
      title: isHi ? '3T एमआरआई, 128-स्लाइस सीटी एवं लैब' : '3T MRI, 128-Slice CT & NABL-Aligned Lab',
      category: isHi ? 'डायग्नोस्टिक्स' : 'Diagnostics',
      summary: isHi
        ? 'रोगी पोर्टल पर उसी दिन डिजिटल पैथोलॉजी और रेडियोलॉजी रिपोर्ट।'
        : 'Same-day digital pathology and radiology reporting accessible in the Patient Portal.',
      isEmergency: false,
      departmentSlug: 'general-medicine',
    },
  ];

  const packages: PublicHealthPackageDto[] = [
    {
      id: 'pkg-heart',
      slug: 'executive-heart-check',
      title: isHi ? 'एग्जीक्यूटिव हार्ट एवं फुल-बॉडी चेकअप' : 'Executive Cardiac & Whole-Body Check',
      description: isHi
        ? 'हृदय, लिवर, किडनी और मेटाबॉलिक स्वास्थ्य की संपूर्ण निवारक जांच।'
        : 'Comprehensive preventive evaluation covering cardiac risk markers, liver, kidney, and metabolic health.',
      priceInr: 5500,
      discountedPriceInr: 3999,
      testsIncluded: isHi
        ? 'सीबीसी, लिपिड प्रोफाइल, HbA1c, लिवर व किडनी टेस्ट, ईसीजी, 2डी इको, डॉक्टर परामर्श'
        : 'CBC, Lipid Profile, HbA1c, LFT, KFT, ECG, 2D Echo, Chest X-Ray, Physician Consultation',
      idealFor: isHi ? '30 वर्ष से अधिक वयस्क' : 'Adults 30+ years',
    },
    {
      id: 'pkg-senior',
      slug: 'senior-citizen-wellness',
      title: isHi ? 'वरिष्ठ नागरिक समग्र स्वास्थ्य पैकेज' : 'Senior Citizen Comprehensive Wellness',
      description: isHi
        ? 'वरिष्ठ नागरिकों के लिए हड्डी, मधुमेह, थायरॉइड और हृदय की विशेष जांच।'
        : 'Tailored geriatric screening for bone density, diabetes, thyroid, and cardiovascular health.',
      priceInr: 6500,
      discountedPriceInr: 4799,
      testsIncluded: isHi
        ? 'सीबीसी, विटामिन D, B12, थायरॉइड, HbA1c, किडनी टेस्ट, ईसीजी, विशेषज्ञ परामर्श'
        : 'CBC, Vitamin D, Vitamin B12, TSH, HbA1c, KFT, Urine Routine, ECG, Cardiologist Review',
      idealFor: isHi ? '60 वर्ष से अधिक वरिष्ठ नागरिक' : 'Seniors 60+ years',
    },
  ];

  const blogs: PublicBlogDto[] = [
    {
      id: 'blog-stroke',
      slug: 'recognizing-golden-hour-stroke-signs',
      title: isHi
        ? 'स्ट्रोक के शुरुआती लक्षण पहचानें: गोल्डन आवर क्यों जीवन बचाता है'
        : 'Recognizing Stroke Early: Why the Golden Hour Saves Lives',
      excerpt: isHi
        ? 'BE-FAST लक्षण जानें और समय पर अस्पताल पहुंचने से कैसे जीवन बचाया जा सकता है।'
        : 'Learn the BE-FAST warning signs and how rapid emergency arrival enables clot-busting therapy.',
      contentText: isHi
        ? 'चेहरे का टेढ़ापन, हाथ में कमजोरी या बोलने में कठिनाई होने पर तुरंत 1066 पर कॉल करें। 4.5 घंटे के भीतर अस्पताल पहुंचना जीवनरक्षक होता है।'
        : 'Balance loss, Eye vision changes, Face drooping, Arm weakness, and Speech difficulty require calling 1066 immediately. Reaching a stroke-ready center within 4.5 hours enables thrombolysis.',
      authorName: 'Apollo Memorial Clinical Editorial Board',
      category: isHi ? 'न्यूरोलॉजी' : 'Neurology',
      publishedAt: '2026-11-20T09:00:00.000Z',
    },
    {
      id: 'blog-heart',
      slug: 'preventive-heart-screening-india',
      title: isHi
        ? '30 की उम्र के बाद हृदय की निवारक जांच क्यों ज़रूरी है'
        : 'Preventive Heart Screening After 30 in Urban India',
      excerpt: isHi
        ? 'वार्षिक लिपिड, ब्लड शुगर और ब्लड प्रेशर जांच से हृदय जोखिम समय रहते पकड़े जाते हैं।'
        : 'Annual lipid, blood sugar, and blood pressure checks catch silent cardiac risk factors early.',
      contentText: isHi
        ? 'नियमित व्यायाम, संतुलित आहार और वार्षिक HbA1c व लिपिड जांच से हृदय रोग का खतरा काफी कम किया जा सकता है।'
        : 'South Asians face earlier onset of coronary artery disease. Combine 150 minutes of weekly brisk walking with annual HbA1c and lipid screening.',
      authorName: 'Apollo Memorial Clinical Editorial Board',
      category: isHi ? 'हृदय स्वास्थ्य' : 'Cardiology',
      publishedAt: '2026-11-15T09:00:00.000Z',
    },
  ];

  const faqs: PublicFaqDto[] = [
    {
      id: 'faq-1',
      question: isHi
        ? 'मैं ऑनलाइन ओपीडी अपॉइंटमेंट कैसे बुक कर सकता/सकती हूँ?'
        : 'How do I book an OPD appointment online?',
      answer: isHi
        ? 'विभाग, डॉक्टर और तारीख चुनें, उपलब्ध समय स्लॉट चुनें और अपने मोबाइल नंबर या UHID से बुकिंग पक्की करें।'
        : 'Select your department, choose a doctor and available date, pick a real-time slot, and confirm with your mobile number or UHID.',
      category: isHi ? 'अपॉइंटमेंट' : 'Appointments',
      sortOrder: 1,
    },
    {
      id: 'faq-2',
      question: isHi
        ? 'क्या कैशलेस बीमा / टीपीए स्वीकार किया जाता है?'
        : 'Is cashless insurance / TPA accepted?',
      answer: isHi
        ? 'हाँ, हमारा बीमा डेस्क प्रमुख टीपीए और बीमा कंपनियों के साथ कैशलेस सुविधा प्रदान करता है।'
        : 'Yes, our Insurance Desk supports major TPAs and insurers. Please carry your policy card and government photo ID at admission.',
      category: isHi ? 'बीमा' : 'Insurance',
      sortOrder: 2,
    },
  ];

  const careers: PublicCareerDto[] = [
    {
      id: 'career-1',
      slug: 'staff-nurse-icu',
      title: isHi ? 'क्रिटिकल केयर स्टाफ नर्स (ICU)' : 'Critical Care Staff Nurse (ICU)',
      departmentName: isHi ? 'आईसीयू एवं क्रिटिकल केयर' : 'ICU & Critical Care',
      location: isHi ? 'बांद्रा वेस्ट, मुंबई' : 'Bandra West, Mumbai',
      employmentType: 'FULL_TIME',
      experienceRequired: isHi ? '2–5 वर्ष आईसीयू अनुभव' : '2–5 years ICU experience',
      description: isHi
        ? 'महाराष्ट्र नर्सिंग काउंसिल पंजीकरण के साथ बी.एससी नर्सिंग / जीएनएम।'
        : 'B.Sc Nursing / GNM with Maharashtra Nursing Council registration for 24x7 rotational ICU shifts.',
    },
  ];

  const gallery: PublicGalleryItemDto[] = [
    {
      id: 'gal-1',
      title: isHi ? 'मॉड्यूलर कार्डियक ऑपरेशन थिएटर' : 'Modular Cardiac Operation Theatre',
      caption: isHi ? 'HEPA-फिल्टर्ड लैमिनार एयरफ्लो सर्जिकल सुइट' : 'HEPA-filtered laminar airflow surgical suite',
      category: isHi ? 'सुविधाएं' : 'Facilities',
      imageUrl: '/images/gallery-ot.svg',
      sortOrder: 1,
    },
    {
      id: 'gal-2',
      title: isHi ? '24/7 आपातकालीन और ट्रायज बे' : '24/7 Emergency & Triage Bay',
      caption: isHi ? 'समर्पित ट्रॉमा पुनर्जीवन एवं त्वरित निदान' : 'Dedicated trauma resuscitation and rapid diagnostics',
      category: isHi ? 'आपातकालीन' : 'Emergency',
      imageUrl: '/images/gallery-emergency.svg',
      sortOrder: 2,
    },
  ];

  const insuranceTpas: PublicInsuranceTpaDto[] = [
    { id: 'tpa-1', name: 'Medi Assist India TPA', tpaCode: 'MEDI-ASSIST', partnerType: 'TPA', cashlessAvailable: true, helplinePhone: '1800-425-9449' },
    { id: 'tpa-2', name: 'MDIndia Health Insurance TPA', tpaCode: 'MD-INDIA', partnerType: 'TPA', cashlessAvailable: true, helplinePhone: '1800-233-4505' },
    { id: 'tpa-3', name: 'Star Health & Allied Insurance', tpaCode: 'STAR-HEALTH', partnerType: 'INSURER', cashlessAvailable: true, helplinePhone: '1800-425-2255' },
    { id: 'tpa-4', name: 'HDFC ERGO Health Insurance', tpaCode: 'HDFC-ERGO', partnerType: 'INSURER', cashlessAvailable: true, helplinePhone: '1800-266-0700' },
  ];

  return {
    hospital,
    departments,
    doctors,
    services,
    packages,
    blogs,
    faqs,
    careers,
    gallery,
    insuranceTpas,
  };
}
