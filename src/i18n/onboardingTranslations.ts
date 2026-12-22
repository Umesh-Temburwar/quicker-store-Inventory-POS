import type { LoginLanguage } from '../components/Auth/loginTranslations';

export interface OnboardingCopy {
  // Welcome screen
  welcomeHeading: string; // contains {name}
  welcomeSubtitle: string;
  createBusinessBtn: string;
  joinBusinessBtn: string;
  resumeSetupBtn: string;
  pendingInvitesTitle: string;
  joinModalTitle: string;
  joinModalDesc: string;
  joinTokenLabel: string;
  joinTokenPlaceholder: string;
  joinSubmitBtn: string;
  joinSecurityNote: string;
  // Wizard chrome
  wizardTitle: string;
  stepOf: string; // Step {current} of {total}
  backBtn: string;
  continueBtn: string;
  skipBtn: string;
  saveExitBtn: string;
  draftSaved: string;
  draftSaving: string;
  createWorkspaceBtn: string;
  creatingWorkspaceBtn: string;
  editBtn: string;
  // Step titles (Phase 108 — 9 steps)
  steps: [string, string, string, string, string, string, string, string, string];
  stepHeadings: [string, string, string, string, string, string, string, string, string];
  stepSubheadings: [string, string, string, string, string, string, string, string, string];
  // Workspaces page
  workspacesTitle: string;
  workspacesSubtitle: string;
  addNewBusiness: string;
  searchBusinessesPlaceholder: string;
  openWorkspace: string;
  manageBusiness: string;
  manageBranches: string;
  lastUsedBadge: string;
  branchesLabel: string;
  noBusinessesMatch: string;
  // Branch selection
  selectBranchTitle: string;
  selectBranchSubtitle: string;
  openBranchBtn: string;
  // Status screens
  suspendedTitle: string;
  suspendedSubtitle: string;
  noMembershipTitle: string;
  noMembershipSubtitle: string;
  superAdminTitle: string;
  superAdminSubtitle: string;
  contactSupport: string;
  signOut: string;
  switchBusiness: string;
  // Checklist
  checklistTitle: string;
  checklistDismiss: string;
}

export const ONBOARDING_TRANSLATIONS: Record<LoginLanguage, OnboardingCopy> = {
  en: {
    welcomeHeading: 'Welcome to Quiker, {name}',
    welcomeSubtitle: "Let's set up your business workspace.",
    createBusinessBtn: 'Create New Business',
    joinBusinessBtn: 'Join an Existing Business',
    resumeSetupBtn: 'Resume Setup',
    pendingInvitesTitle: 'Pending Invitations',
    joinModalTitle: 'Join an existing business',
    joinModalDesc: 'Enter the secure invitation token shared by your Business Owner.',
    joinTokenLabel: 'Invitation Token',
    joinTokenPlaceholder: 'Paste invitation token',
    joinSubmitBtn: 'Accept Invitation',
    joinSecurityNote: 'For security, joining a business requires an authorized invitation. Public business codes alone cannot grant access.',
    wizardTitle: 'Business Setup',
    stepOf: 'Step {current} of {total}',
    backBtn: 'Back',
    continueBtn: 'Continue',
    skipBtn: 'Skip for now',
    saveExitBtn: 'Save & Exit',
    draftSaved: 'Draft saved',
    draftSaving: 'Saving draft...',
    createWorkspaceBtn: 'Create Business Workspace',
    creatingWorkspaceBtn: 'Creating workspace...',
    editBtn: 'Edit',
    steps: ['Owner', 'Profile', 'Business Type', 'Categories', 'Location & Tax', 'Preferences', 'Branch & Plan', 'Review', 'Activation'],
    stepHeadings: [
      'Owner information',
      'Tell us about your business',
      'What type of business do you operate?',
      'What products do you sell?',
      'Where is your business located?',
      'Customize your inventory and billing',
      'Branch and subscription setup',
      'Review Your Business Workspace',
      'Activation & consents',
    ],
    stepSubheadings: [
      'Confirm your owner details. These are used for your account and business records.',
      'Your authenticated owner profile is already linked. Add your shop details below.',
      'Choose one primary business type as a starting preset. You can change this anytime.',
      'Select all product categories available in your business. They coexist in one POS.',
      'Enter your business location. Your registered state determines which shared state catalogue you can access.',
      'Enable only the modules you need and set your billing, UPI and regional preferences.',
      'Choose your shop structure and plan. Defaults to Free with no payment required.',
      'Check every section before creating your isolated workspace.',
      'Review catalogue, contribution and legal consents, then create your workspace.',
    ],
    workspacesTitle: 'Your Businesses',
    workspacesSubtitle: 'Switch between businesses or add a new workspace under the same account.',
    addNewBusiness: 'Add New Business',
    searchBusinessesPlaceholder: 'Search businesses by name, code or type...',
    openWorkspace: 'Open Workspace',
    manageBusiness: 'Manage Business',
    manageBranches: 'Manage Branches',
    lastUsedBadge: 'Last used',
    branchesLabel: 'Branches',
    noBusinessesMatch: 'No matching businesses found.',
    selectBranchTitle: 'Select a branch',
    selectBranchSubtitle: 'Choose which branch you want to open now.',
    openBranchBtn: 'Open Branch',
    suspendedTitle: 'Business workspace suspended',
    suspendedSubtitle: 'Access to this workspace is temporarily paused. Please contact Quiker support or switch to another active business.',
    noMembershipTitle: 'No active business membership',
    noMembershipSubtitle: 'You do not currently belong to an active business workspace. Create a new business or accept a valid invitation.',
    superAdminTitle: 'Super Admin Portal',
    superAdminSubtitle: 'You are signed in with platform Super Admin privileges. Administrative controls are isolated in the Quiker Control app.',
    contactSupport: 'Contact Support',
    signOut: 'Sign Out',
    switchBusiness: 'Switch Business',
    checklistTitle: 'Getting started checklist',
    checklistDismiss: 'Dismiss',
  },
  mr: {
    welcomeHeading: 'क्विकरमध्ये स्वागत आहे, {name}',
    welcomeSubtitle: 'चला तुमचे बिझनेस वर्कस्पेस सेट करूया.',
    createBusinessBtn: 'नवीन बिझनेस तयार करा',
    joinBusinessBtn: 'विद्यमान बिझनेसमध्ये सामील व्हा',
    resumeSetupBtn: 'सेटअप पुढे सुरू ठेवा',
    pendingInvitesTitle: 'प्रलंबित निमंत्रणे',
    joinModalTitle: 'विद्यमान बिझनेसमध्ये सामील व्हा',
    joinModalDesc: 'बिझनेस मालकाने दिलेला सुरक्षित निमंत्रण टोकन टाका.',
    joinTokenLabel: 'निमंत्रण टोकन',
    joinTokenPlaceholder: 'निमंत्रण टोकन पेस्ट करा',
    joinSubmitBtn: 'निमंत्रण स्वीकारा',
    joinSecurityNote: 'सुरक्षेसाठी सामील होण्यासाठी अधिकृत निमंत्रण आवश्यक आहे. फक्त पब्लिक बिझनेस कोडने प्रवेश मिळत नाही.',
    wizardTitle: 'बिझनेस सेटअप',
    stepOf: 'टप्पा {current} / {total}',
    backBtn: 'मागे',
    continueBtn: 'पुढे चला',
    skipBtn: 'आत्ता वगळा',
    saveExitBtn: 'सेव्ह करून बाहेर पडा',
    draftSaved: 'ड्राफ्ट सेव्ह झाला',
    draftSaving: 'सेव्ह होत आहे...',
    createWorkspaceBtn: 'बिझनेस वर्कस्पेस तयार करा',
    creatingWorkspaceBtn: 'वर्कस्पेस तयार होत आहे...',
    editBtn: 'बदला',
    steps: ['मालक', 'प्रोफाइल', 'व्यवसाय प्रकार', 'कॅटेगरीज', 'पत्ता व कर', 'सेटिंग्ज', 'शाखा व प्लॅन', 'तपासा', 'सक्रियकरण'],
    stepHeadings: [
      'मालकाची माहिती',
      'तुमच्या व्यवसायाबद्दल सांगा',
      'तुम्ही कोणत्या प्रकारचा व्यवसाय चालवता?',
      'तुम्ही कोणती उत्पादने विकता?',
      'तुमचे दुकान कुठे आहे?',
      'तुमची इन्व्हेंटरी आणि बिलिंग सेट करा',
      'शाखा आणि सबस्क्रिप्शन सेटअप',
      'तुमचे बिझनेस वर्कस्पेस तपासा',
      'सक्रियकरण आणि संमती',
    ],
    stepSubheadings: [
      'तुमचे मालक तपशील निश्चित करा. हे खाते व व्यवसाय नोंदींसाठी वापरले जातात.',
      'तुमचे मालक प्रोफाइल आधीच जोडलेले आहे. खाली दुकानाची माहिती भरा.',
      'एक मुख्य व्यवसाय प्रकार निवडा. तुम्ही तो कधीही बदलू शकता.',
      'तुमच्या दुकानातील सर्व उत्पादने एकाच POS मध्ये चालतील.',
      'तुमचे दुकानाचे स्थान भरा. तुमचे नोंदणीकृत राज्य ठरवते की तुम्ही कोणता सामायिक राज्य कॅटलॉग वापरू शकता.',
      'गरजेचीच मॉड्यूल्स निवडा आणि बिलिंग, UPI व प्रादेशिक सेटिंग्ज सेट करा.',
      'मोफत प्लॅन डिफॉल्ट आहे; कोणतेही पेमेंट आवश्यक नाही.',
      'सबमिट करण्यापूर्वी सर्व माहिती तपासा.',
      'कॅटलॉग, योगदान व कायदेशीर संमती तपासा आणि वर्कस्पेस तयार करा.',
    ],
    workspacesTitle: 'तुमचे बिझनेस',
    workspacesSubtitle: 'एकाच खात्यावरून अनेक बिझनेस स्विच करा किंवा नवीन जोडा.',
    addNewBusiness: 'नवीन बिझनेस जोडा',
    searchBusinessesPlaceholder: 'नाव, कोड किंवा प्रकाराने शोधा...',
    openWorkspace: 'वर्कस्पेस उघडा',
    manageBusiness: 'बिझनेस व्यवस्थापित करा',
    manageBranches: 'शाखा व्यवस्थापित करा',
    lastUsedBadge: 'शेवटी वापरलेले',
    branchesLabel: 'शाखा',
    noBusinessesMatch: 'कोणताही बिझनेस सापडला नाही.',
    selectBranchTitle: 'शाखा निवडा',
    selectBranchSubtitle: 'आत्ता कोणती शाखा उघडायची आहे ते निवडा.',
    openBranchBtn: 'शाखा उघडा',
    suspendedTitle: 'बिझनेस वर्कस्पेस तात्पुरते बंद',
    suspendedSubtitle: 'कृपया सपोर्टशी संपर्क साधा किंवा दुसरा सक्रिय बिझनेस निवडा.',
    noMembershipTitle: 'कोणतीही सक्रिय सदस्यता नाही',
    noMembershipSubtitle: 'नवीन बिझनेस तयार करा किंवा अधिकृत निमंत्रण स्वीकारा.',
    superAdminTitle: 'सुपर अ‍ॅडमिन पोर्टल',
    superAdminSubtitle: 'प्रशासकीय नियंत्रण स्वतंत्र Quiker Control अ‍ॅपमध्ये आहे.',
    contactSupport: 'सपोर्टशी संपर्क साधा',
    signOut: 'लॉग आउट',
    switchBusiness: 'बिझनेस बदला',
    checklistTitle: 'सुरुवातीची चेकलिस्ट',
    checklistDismiss: 'लपवा',
  },
  hi: {
    welcomeHeading: 'क्विकर में स्वागत है, {name}',
    welcomeSubtitle: 'आइए आपका बिज़नेस वर्कस्पेस सेट अप करते हैं।',
    createBusinessBtn: 'नया बिज़नेस बनाएं',
    joinBusinessBtn: 'मौजूदा बिज़नेस से जुड़ें',
    resumeSetupBtn: 'सेटअप आगे बढ़ाएं',
    pendingInvitesTitle: 'लंबित निमंत्रण',
    joinModalTitle: 'मौजूदा बिज़नेस से जुड़ें',
    joinModalDesc: 'अपने बिज़नेस ओनर से मिला सुरक्षित आमंत्रण टोकन दर्ज करें।',
    joinTokenLabel: 'आमंत्रण टोकन',
    joinTokenPlaceholder: 'आमंत्रण टोकन पेस्ट करें',
    joinSubmitBtn: 'निमंत्रण स्वीकार करें',
    joinSecurityNote: 'सुरक्षा के लिए जुड़ने हेतु वैध निमंत्रण ज़रूरी है। केवल पब्लिक बिज़नेस कोड से प्रवेश नहीं मिलता।',
    wizardTitle: 'बिज़नेस सेटअप',
    stepOf: 'चरण {current} / {total}',
    backBtn: 'पीछे',
    continueBtn: 'आगे बढ़ें',
    skipBtn: 'अभी छोड़ें',
    saveExitBtn: 'सेव करके बाहर जाएं',
    draftSaved: 'ड्राफ्ट सेव हुआ',
    draftSaving: 'सेव हो रहा है...',
    createWorkspaceBtn: 'बिज़नेस वर्कस्पेस बनाएं',
    creatingWorkspaceBtn: 'वर्कस्पेस बन रहा है...',
    editBtn: 'बदलें',
    steps: ['ओनर', 'प्रोफ़ाइल', 'बिज़नेस प्रकार', 'कैटेगरीज़', 'पता व टैक्स', 'पसंद', 'ब्रांच व प्लान', 'समीक्षा', 'एक्टिवेशन'],
    stepHeadings: [
      'ओनर की जानकारी',
      'अपने बिज़नेस के बारे में बताएं',
      'आप किस प्रकार का बिज़नेस चलाते हैं?',
      'आप कौन-से उत्पाद बेचते हैं?',
      'आपका बिज़नेस कहाँ स्थित है?',
      'इन्वेंटरी और बिलिंग कस्टमाइज़ करें',
      'ब्रांच और सब्सक्रिप्शन सेटअप',
      'अपना बिज़नेस वर्कस्पेस जांचें',
      'एक्टिवेशन और सहमति',
    ],
    stepSubheadings: [
      'अपने ओनर विवरण की पुष्टि करें। ये आपके खाते और बिज़नेस रिकॉर्ड के लिए उपयोग होते हैं।',
      'आपकी ओनर प्रोफ़ाइल जुड़ी हुई है। नीचे दुकान का विवरण भरें।',
      'एक मुख्य प्रकार चुनें। इसे आप बाद में कभी भी बदल सकते हैं।',
      'अपनी सभी उत्पाद कैटेगरीज़ चुनें — सब एक ही POS में चलेंगी।',
      'अपना बिज़नेस स्थान भरें। आपका पंजीकृत राज्य तय करता है कि आप कौन-सा साझा राज्य कैटलॉग उपयोग कर सकते हैं।',
      'आवश्यक मॉड्यूल चुनें और बिलिंग, UPI व क्षेत्रीय सेटिंग्स सेट करें।',
      'मुफ़्त प्लान डिफ़ॉल्ट है; कोई भुगतान आवश्यक नहीं।',
      'सबमिट करने से पहले हर सेक्शन जांचें।',
      'कैटलॉग, योगदान व कानूनी सहमति जांचें और वर्कस्पेस बनाएं।',
    ],
    workspacesTitle: 'आपके बिज़नेस',
    workspacesSubtitle: 'एक ही अकाउंट से कई बिज़नेस स्विच करें या नया जोड़ें।',
    addNewBusiness: 'नया बिज़नेस जोड़ें',
    searchBusinessesPlaceholder: 'नाम, कोड या प्रकार से खोजें...',
    openWorkspace: 'वर्कस्पेस खोलें',
    manageBusiness: 'बिज़नेस मैनेज करें',
    manageBranches: 'ब्रांच मैनेज करें',
    lastUsedBadge: 'अंतिम बार प्रयुक्त',
    branchesLabel: 'ब्रांच',
    noBusinessesMatch: 'कोई बिज़नेस नहीं मिला।',
    selectBranchTitle: 'ब्रांच चुनें',
    selectBranchSubtitle: 'अभी खोलने के लिए ब्रांच चुनें।',
    openBranchBtn: 'ब्रांच खोलें',
    suspendedTitle: 'बिज़नेस वर्कस्पेस सस्पेंड है',
    suspendedSubtitle: 'कृपया सपोर्ट से संपर्क करें या किसी अन्य सक्रिय बिज़नेस पर जाएं।',
    noMembershipTitle: 'कोई सक्रिय सदस्यता नहीं',
    noMembershipSubtitle: 'नया बिज़नेस बनाएं या वैध आमंत्रण स्वीकार करें।',
    superAdminTitle: 'सुपर एडमिन पोर्टल',
    superAdminSubtitle: 'प्रशासनिक नियंत्रण अलग Quiker Control ऐप में उपलब्ध है।',
    contactSupport: 'सपोर्ट से संपर्क करें',
    signOut: 'लॉग आउट',
    switchBusiness: 'बिज़नेस बदलें',
    checklistTitle: 'शुरुआती चेकलिस्ट',
    checklistDismiss: 'हटाएं',
  },
};

export const getOnboardingCopy = (lang?: LoginLanguage | string): OnboardingCopy => {
  if (lang === 'mr' || lang === 'hi') return ONBOARDING_TRANSLATIONS[lang];
  return ONBOARDING_TRANSLATIONS.en;
};

export const getLoginLanguagePref = (): LoginLanguage => {
  try {
    const saved = localStorage.getItem('quicker_login_lang');
    if (saved === 'mr' || saved === 'hi' || saved === 'en') return saved;
  } catch {
    // ignore storage errors
  }
  return 'en';
};
