/** The privacy policy shown in the app. docs/privacy.md is generated from it (see __tests__/docs.test.ts). */
export interface PolicySection {
  title: string;
  body: string;
}

export const PRIVACY_UPDATED = '9 December 2026';

export const PRIVACY_EN: PolicySection[] = [
  {
    title: 'Who we are',
    body: 'GIA Connect is the app of the Govindpura Industrial Association (GIA), Bhopal, for its members to report and follow up problems in the industrial area.',
  },
  {
    title: 'What we collect',
    body: 'When you sign up: your full name, photo, mobile number, email, company name, designation, GIA membership number, plot number and address. When you use the app: the complaints, messages, photos and videos you add, the GPS location if you choose to add it to a complaint, and a notification token for your phone.',
  },
  {
    title: 'Who can see it',
    body: 'Approved GIA members can see your name, photo, company, designation and plot number. Your mobile number, email, address and membership number are visible only to you, the GIA admin and sub-admins, and members who share a complaint with you. Complaints and their chats are visible only to the people in them and the admin.',
  },
  {
    title: 'Why we use it',
    body: 'To check that you are a GIA member, to let members and the GIA office contact each other about complaints, to send you alerts about your complaints, and to keep a record of issues in the area.',
  },
  {
    title: 'Where it is kept',
    body: 'On secure servers of Supabase (Mumbai region) and, for photos and videos, Cloudflare. Data is encrypted in transit. A weekly encrypted backup is kept by the GIA. We do not sell your data or use it for advertising.',
  },
  {
    title: 'How long we keep it',
    body: 'While your account is open. When a complaint is resolved, its chat, photos and videos are deleted. When you delete your account, your contact details, photo and sign-in are deleted; complaints you raised stay in the association’s records under "Deleted member".',
  },
  {
    title: 'Your choices',
    body: 'You can see and edit your details in Profile, change your password, and delete your account in Profile > Delete my account. You can also ask the GIA office to delete it.',
  },
  {
    title: 'Contact',
    body: 'Govindpura Industrial Association, Govindpura Industrial Area, Bhopal, Madhya Pradesh.',
  },
];

export const PRIVACY_HI: PolicySection[] = [
  {
    title: 'हम कौन हैं',
    body: 'GIA Connect, गोविंदपुरा इंडस्ट्रियल एसोसिएशन (GIA), भोपाल का ऐप है, जिससे सदस्य औद्योगिक क्षेत्र की समस्याएँ दर्ज कर सकें और उन पर नज़र रख सकें।',
  },
  {
    title: 'हम क्या जानकारी लेते हैं',
    body: 'खाता बनाते समय: आपका पूरा नाम, फ़ोटो, मोबाइल नंबर, ईमेल, कंपनी का नाम, पद, GIA सदस्यता संख्या, प्लॉट नंबर और पता। ऐप उपयोग करते समय: आपकी शिकायतें, संदेश, फ़ोटो और वीडियो, शिकायत में जोड़ने पर GPS लोकेशन, और सूचनाओं के लिए आपके फ़ोन का टोकन।',
  },
  {
    title: 'इसे कौन देख सकता है',
    body: 'स्वीकृत GIA सदस्य आपका नाम, फ़ोटो, कंपनी, पद और प्लॉट नंबर देख सकते हैं। आपका मोबाइल नंबर, ईमेल, पता और सदस्यता संख्या केवल आप, GIA एडमिन और सब-एडमिन, और आपके साथ किसी शिकायत में शामिल सदस्य देख सकते हैं। शिकायतें और उनकी चैट केवल उनमें शामिल लोग और एडमिन देख सकते हैं।',
  },
  {
    title: 'हम इसका उपयोग क्यों करते हैं',
    body: 'यह जाँचने के लिए कि आप GIA सदस्य हैं, शिकायतों के बारे में सदस्यों और GIA कार्यालय के बीच संपर्क के लिए, आपको आपकी शिकायतों की सूचना भेजने के लिए, और क्षेत्र की समस्याओं का रिकॉर्ड रखने के लिए।',
  },
  {
    title: 'यह कहाँ रखी जाती है',
    body: 'Supabase (मुंबई) के सुरक्षित सर्वर पर, और फ़ोटो-वीडियो Cloudflare पर। डेटा भेजते समय एन्क्रिप्ट रहता है। GIA हर हफ़्ते एक एन्क्रिप्टेड बैकअप रखता है। हम आपका डेटा न बेचते हैं, न विज्ञापन के लिए उपयोग करते हैं।',
  },
  {
    title: 'हम इसे कब तक रखते हैं',
    body: 'जब तक आपका खाता खुला है। शिकायत हल होने पर उसकी चैट, फ़ोटो और वीडियो हटा दिए जाते हैं। खाता हटाने पर आपकी संपर्क जानकारी, फ़ोटो और लॉग-इन हटा दिए जाते हैं; आपकी दर्ज शिकायतें एसोसिएशन के रिकॉर्ड में "हटाया गया सदस्य" नाम से रहती हैं।',
  },
  {
    title: 'आपके विकल्प',
    body: 'प्रोफ़ाइल में आप अपनी जानकारी देख और बदल सकते हैं, पासवर्ड बदल सकते हैं, और प्रोफ़ाइल > मेरा खाता हटाएँ से खाता हटा सकते हैं। आप GIA कार्यालय से भी खाता हटाने को कह सकते हैं।',
  },
  {
    title: 'संपर्क',
    body: 'गोविंदपुरा इंडस्ट्रियल एसोसिएशन, गोविंदपुरा औद्योगिक क्षेत्र, भोपाल, मध्य प्रदेश।',
  },
];
