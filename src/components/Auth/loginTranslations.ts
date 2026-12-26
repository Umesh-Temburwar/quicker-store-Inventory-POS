export type LoginLanguage = 'en' | 'mr' | 'hi';

export interface LoginCopy {
  // Language switcher
  langLabel: string;
  // Nav & Header
  navPlatformSub: string;
  navModules: string;
  navCounterPhotos: string;
  navWorkflow: string;
  navSecurity: string;
  skipToLogin: string;
  toggleTheme: string;
  // Left Showcase
  heroEyebrow: string;
  heroTitle: string;
  heroSubtitle: string;
  photoFooterLeft: string;
  photoFooterRight: string;
  specBillingLabel: string;
  specBillingValue: string;
  specStockLabel: string;
  specStockValue: string;
  specStaffLabel: string;
  specStaffValue: string;
  specOrdersLabel: string;
  specOrdersValue: string;
  // Auth Card Header & Tabs
  terminalEyebrow: string;
  tabSignIn: string;
  tabCreateAccount: string;
  signInHeading: string;
  signInSubheading: string;
  signUpHeading: string;
  signUpSubheading: string;
  forgotHeading: string;
  forgotSubheading: string;
  // Form Fields & Labels
  emailOrWorkerLabel: string;
  emailOrWorkerPlaceholder: string;
  emailLabel: string;
  emailPlaceholder: string;
  fullNameLabel: string;
  fullNamePlaceholder: string;
  shopNameLabel: string;
  shopNameHint: string;
  shopNamePlaceholder: string;
  passwordLabel: string;
  confirmPasswordLabel: string;
  passwordPlaceholder: string;
  rememberMe: string;
  forgotPasswordLink: string;
  capsLockWarning: string;
  showPassword: string;
  hidePassword: string;
  // Enhanced Account Registration & OTP
  mobileLabel: string;
  mobileOptionalHint: string;
  mobilePlaceholder: string;
  countryCodeLabel: string;
  termsPrefix: string;
  termsLinkLabel: string;
  privacyLinkLabel: string;
  termsAndLabel: string;
  errTermsRequired: string;
  errMobileInvalid: string;
  passwordStrengthLabel: string;
  strengthWeak: string;
  strengthFair: string;
  strengthStrong: string;
  workerSignInToggle: string;
  ownerSignInToggle: string;
  emailOtpBtn: string;
  emailOtpHeading: string;
  emailOtpSubheading: string;
  sendOtpBtn: string;
  verifyOtpBtn: string;
  otpCodeLabel: string;
  otpSentMsg: string;
  errOtpInvalid: string;
  // Buttons
  signInBtn: string;
  signingInBtn: string;
  createAccountBtn: string;
  creatingAccountBtn: string;
  sendResetBtn: string;
  sendingResetBtn: string;
  orDivider: string;
  googleBtn: string;
  googleConnecting: string;
  newStorePrompt: string;
  newStoreAction: string;
  alreadyHaveAccount: string;
  backToSignIn: string;
  footerHelp: string;
  // Validation & Status Messages
  errIdentifierMin: string;
  errIdentifierSpaces: string;
  errFullNameMin: string;
  errEmailRequired: string;
  errEmailInvalid: string;
  errPasswordRequired: string;
  errPasswordMin: string;
  errConfirmRequired: string;
  errPasswordMismatch: string;
  errInvalidCredentials: string;
  errTooManyAttempts: string;
  errNetwork: string;
  errGoogleFailed: string;
  msgResetSent: string;
  msgAccountCreated: string;
  msgCheckEmailConfirm: string;
  openConfirmEmail: string;
  confirmEmailPageTitle: string;
  confirmEmailPageSubtitle: string;
  confirmEmailStep1: string;
  confirmEmailStep2: string;
  confirmEmailStep3: string;
  openGmailBtn: string;
  resendConfirmEmailBtn: string;
  resendConfirmEmailSent: string;
  loginGmailHint: string;
  msgRedirectingTo: string;
  viewDashboard: string;
  viewBillingCounter: string;
  viewInventory: string;
  // Pre-login Sections
  modulesEyebrow: string;
  modulesHeading: string;
  modulesSubtitle: string;
  modules: Array<{ code: string; title: string; description: string }>;
  photosEyebrow: string;
  photosHeading: string;
  photosSubtitle: string;
  photos: Array<{ image: string; caption: string; title: string; detail: string }>;
  workflowEyebrow: string;
  workflowHeading: string;
  goToSignInBtn: string;
  stepLabel: string;
  workflowSteps: Array<{ step: string; title: string; detail: string }>;
  securityEyebrow: string;
  securityHeading: string;
  securitySubtitle: string;
  securityRules: Array<{ title: string; detail: string }>;
  footerPlatformTag: string;
  footerRights: string;
  footerCredit: string;
  backToTop: string;
  notFound: {
    title: string;
    description: string;
    home: string;
    back: string;
    support: string;
  };
  inventoryGuide: {
    eyebrow: string;
    heading: string;
    subtitle: string;
    cards: Array<{
      badge: string;
      image: string;
      title: string;
      steps: string[];
    }>;
    checklistTitle: string;
    checklist: Array<{ label: string; detail: string }>;
  };
}

export const LOGIN_TRANSLATIONS: Record<LoginLanguage, LoginCopy> = {
  en: {
    langLabel: 'Language',
    navPlatformSub: 'Quiker ERP',
    navModules: 'Modules',
    navCounterPhotos: 'Counter Setup',
    navWorkflow: 'Workflow',
    navSecurity: 'Security',
    skipToLogin: 'Skip to login form',
    toggleTheme: 'Toggle color theme',

    heroEyebrow: 'Store Operations & Counter Billing Platform',
    heroTitle: 'Manage inventory, fast POS billing, expiry batches, and online dispatch from one desk.',
    heroSubtitle:
      'Built for dairy, kirana, supermarket, and retail counters with your own shop name and logo on every bill, FEFO expiry protection, and dedicated Worker IDs.',
    photoFooterLeft: 'Counter POS Terminal + Live Stock Ledger',
    photoFooterRight: 'Web • Android APK • Offline Queue',
    specBillingLabel: 'Billing',
    specBillingValue: 'Thermal & A4 PDF',
    specStockLabel: 'Stock Rule',
    specStockValue: 'FEFO Batch Control',
    specStaffLabel: 'Staff Access',
    specStaffValue: 'Owner + Worker IDs',
    specOrdersLabel: 'Online Store',
    specOrdersValue: 'Alarm & Rider Map',

    terminalEyebrow: 'QUIKER ERP',
    tabSignIn: 'Sign In',
    tabCreateAccount: 'Create Account',
    signInHeading: 'Welcome back to your counter',
    signInSubheading: 'Sign in with Email, Google account, or your Worker ID.',
    signUpHeading: 'Create your Quiker ERP account',
    signUpSubheading: 'Create one account to manage all your businesses, inventory, billing and staff.',
    forgotHeading: 'Reset account password',
    forgotSubheading: 'Enter your registered email address to receive a password reset link.',

    emailOrWorkerLabel: 'Email, Username, or Worker ID',
    emailOrWorkerPlaceholder: 'owner@shop.com or WRK-01',
    emailLabel: 'Email address',
    emailPlaceholder: 'owner@quickerstore.app',
    fullNameLabel: 'Owner Full Name',
    fullNamePlaceholder: 'e.g. Umesh Temburwar',
    shopNameLabel: 'Shop / Business Name',
    shopNameHint: '(Printed on bills & receipts)',
    shopNamePlaceholder: 'e.g. Shree Dairy & Supermart',
    passwordLabel: 'Password',
    confirmPasswordLabel: 'Confirm Password',
    passwordPlaceholder: '••••••••',
    rememberMe: 'Keep me signed in',
    forgotPasswordLink: 'Forgot password?',
    capsLockWarning: 'Caps Lock is ON',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    mobileLabel: 'Mobile Number',
    mobileOptionalHint: '(optional)',
    mobilePlaceholder: '9876543210',
    countryCodeLabel: 'Country code',
    termsPrefix: 'I agree to the',
    termsLinkLabel: 'Terms',
    privacyLinkLabel: 'Privacy Policy',
    termsAndLabel: 'and',
    errTermsRequired: 'Please accept the Terms and Privacy Policy to continue.',
    errMobileInvalid: 'Please enter a valid mobile number (7–15 digits).',
    passwordStrengthLabel: 'Password strength',
    strengthWeak: 'Weak',
    strengthFair: 'Fair',
    strengthStrong: 'Strong',
    workerSignInToggle: 'Worker Sign In',
    ownerSignInToggle: 'Owner / Email Sign In',
    emailOtpBtn: 'Sign in with Email OTP',
    emailOtpHeading: 'Sign in with Email OTP',
    emailOtpSubheading: 'Receive a one-time code in your registered email inbox.',
    sendOtpBtn: 'Send OTP Code',
    verifyOtpBtn: 'Verify & Sign In',
    otpCodeLabel: '6-digit OTP Code',
    otpSentMsg: 'A one-time login code has been sent to your email.',
    errOtpInvalid: 'Enter a valid 6-digit OTP code.',

    signInBtn: 'Sign In',
    signingInBtn: 'Signing in...',
    createAccountBtn: 'Create Account',
    creatingAccountBtn: 'Creating account...',
    sendResetBtn: 'Send Reset Link',
    sendingResetBtn: 'Sending link...',
    orDivider: 'or continue with',
    googleBtn: 'Continue with Google',
    googleConnecting: 'Connecting to Google...',
    newStorePrompt: 'Starting a new shop?',
    newStoreAction: 'Register your store',
    alreadyHaveAccount: 'Already registered?',
    backToSignIn: 'Back to Sign In',
    footerHelp: 'Staff members: sign in using the Worker ID / Username and password provided by your Shop Owner.',

    errIdentifierMin: 'Enter your Email, Username, or Worker ID (min 2 characters).',
    errIdentifierSpaces: 'Email, Username, or Worker ID cannot contain spaces.',
    errFullNameMin: 'Full name is required (min 2 characters).',
    errEmailRequired: 'Email address is required.',
    errEmailInvalid: 'Please enter a valid email address.',
    errPasswordRequired: 'Password is required.',
    errPasswordMin: 'Password must be at least 6 characters.',
    errConfirmRequired: 'Confirm password is required.',
    errPasswordMismatch: 'Passwords do not match.',
    errInvalidCredentials: 'Wrong password or invalid email / Worker ID. Please check and try again.',
    errTooManyAttempts: 'Too many attempts. Please wait a moment and try again.',
    errNetwork: 'Network error. Please check your internet connection.',
    errGoogleFailed: 'Google sign-in was cancelled or failed. Please try again.',
    msgResetSent: 'Password reset link sent to your email.',
    msgAccountCreated: 'Account created! You can sign in now.',
    msgCheckEmailConfirm: 'Account created! Go to your email inbox and confirm your account before signing in.',
    openConfirmEmail: 'Open Gmail',
    confirmEmailPageTitle: 'Go to Email & Confirm Your Account',
    confirmEmailPageSubtitle: 'We have sent a confirmation link to your email address. Open Gmail and click the link to activate your Quiker ERP account.',
    confirmEmailStep1: 'Click "Open Gmail" below (or open your email app).',
    confirmEmailStep2: 'Find the email from Quiker ERP / Supabase (check Spam or Promotions too).',
    confirmEmailStep3: 'Click the confirmation link, then return here to Sign In.',
    openGmailBtn: 'Open Gmail',
    resendConfirmEmailBtn: 'Resend confirmation email',
    resendConfirmEmailSent: 'Confirmation email resent! Please check your inbox.',
    loginGmailHint: 'Waiting for email confirmation? Open Gmail',
    msgRedirectingTo: 'Authorized! Opening',
    viewDashboard: 'Dashboard',
    viewBillingCounter: 'Billing Counter',
    viewInventory: 'Inventory',

    modulesEyebrow: 'Core Modules Included',
    modulesHeading: 'Practical tools built for daily counter operations',
    modulesSubtitle: 'Works smoothly across desktop browsers, billing tablets, and Android counter devices.',
    modules: [
      {
        code: '01',
        title: 'Counter POS & Shop-Branded Billing',
        description:
          'Accept Cash, UPI QR, Udhar credit, or split payments with a built-in gram/litre calculator and thermal or A4 PDF bills carrying your shop name and logo.',
      },
      {
        code: '02',
        title: 'Camera & USB Barcode Scanning',
        description:
          'Look up products, stock-in supplier lots, or add items directly to customer bills with audio beep feedback via mobile camera or USB scanner.',
      },
      {
        code: '03',
        title: 'FEFO Batch & Expiry Control',
        description:
          'Tracks manufacturing and expiry dates per batch, deducting earliest-expiring stock first and alerting before perishable dairy or FMCG stock expires.',
      },
      {
        code: '04',
        title: 'Online Orders & Rider Dispatch',
        description:
          'Get counter alarms on incoming online orders, control Open/Closed store status and delivery ETA, pack by batch, and assign delivery riders.',
      },
      {
        code: '05',
        title: 'Udhar Khata & Expense Ledger',
        description:
          'Track customer credit balances with 1-tap WhatsApp payment reminders alongside shop rent, electricity, fuel expenses, and net profit reports.',
      },
      {
        code: '06',
        title: 'Supplier PDF OCR & Tally Export',
        description:
          'Import supplier invoices via PDF/OCR into stock entries, print barcode sticker sheets, and export TallyPrime XML or Excel stock reports.',
      },
    ],

    photosEyebrow: 'On the Counter',
    photosHeading: 'From shelf scanning to packed online dispatch',
    photosSubtitle: 'Real counter workflows built for high-speed retail and dairy operations.',
    photos: [
      {
        image: '/prelogin/hero-counter_1.jpg',
        caption: '01 / Counter POS',
        title: 'Fast Checkout & Custom Shop Invoices',
        detail:
          'Configure your shop name, logo, GSTIN, FSSAI number, and UPI ID in Settings so every printed receipt and PDF matches your shop identity.',
      },
      {
        image: '/prelogin/barcode-fefo_1.jpg',
        caption: '02 / Shelf & Batch Intake',
        title: 'Mobile Camera Barcode & Expiry Check',
        detail:
          'Verify stock quantities, batch numbers, and expiry dates directly in the aisle without going back to the billing desk.',
      },
      {
        image: '/prelogin/express-dispatch_1.jpg',
        caption: '03 / Express Online Dispatch',
        title: 'Packed & Ready for Rider Pickup',
        detail:
          'Track incoming e-commerce orders from acceptance and FEFO packing to rider handoff and live delivery completion.',
      },
    ],

    workflowEyebrow: 'Daily Sequence',
    workflowHeading: 'How daily store operations run',
    goToSignInBtn: 'Go to Sign In',
    stepLabel: 'STEP',
    workflowSteps: [
      {
        step: '01',
        title: 'Stock Inward',
        detail: 'Enter supplier purchases or scan product barcodes with purchase price, selling rate, and batch expiry.',
      },
      {
        step: '02',
        title: 'POS Checkout',
        detail: 'Bill walk-in customers in seconds with automatic FEFO deduction, cash/UPI split, and instant PDF receipts.',
      },
      {
        step: '03',
        title: 'Online Fulfillment',
        detail: 'Pack incoming online store orders, assign available riders, and print 58mm/80mm delivery slips.',
      },
      {
        step: '04',
        title: 'Daily Reconciliation',
        detail: 'Review daily cash vs UPI totals, recover pending Udhar balances, and export PDF or CSV audit sheets.',
      },
    ],

    securityEyebrow: 'Permissions & Security',
    securityHeading: 'Owner control with scoped worker logins',
    securitySubtitle:
      'Give counter staff fast billing and stock access via dedicated Worker IDs without exposing profit reports, purchase costs, or store settings.',
    securityRules: [
      {
        title: 'Dedicated Worker IDs',
        detail:
          'Shop Owners can generate custom Worker IDs (e.g. WRK-01) and usernames with individual passwords for cashiers and packers.',
      },
      {
        title: 'Module-Level Visibility',
        detail:
          'Workers only see screens permitted for their job — Profit Reports, Cost Margins, and Shop Settings remain Owner-only.',
      },
      {
        title: 'Passcode & Fingerprint Lock',
        detail:
          'Counter terminals stay protected with an encrypted Master Passcode and WebAuthn biometric fingerprint lock.',
      },
      {
        title: 'Per-Store Data Isolation',
        detail:
          'Each registered store operates inside its own isolated inventory, invoices, batches, and ledger workspace.',
      },
    ],

    footerPlatformTag: 'Quiker ERP • Inventory, POS & Multi-Business Platform',
    footerRights: 'All rights reserved.',
    footerCredit: 'Designed & developed by AesthenixTech',
    backToTop: 'Back to Sign In',
    notFound: {
      title: "Looks like you're lost",
      description: "The page you're looking for doesn't exist or has been moved.",
      home: 'Go to Home',
      back: 'Go back',
      support: 'Need help? Contact Support',
    },
    inventoryGuide: {
      eyebrow: 'Inventory Guide & Store Instructions',
      heading: 'How to set up & manage your shop inventory step by step',
      subtitle:
        'Follow these quick operational rules for inward batches, expiry alerts, barcode billing, and daily account closing.',
      cards: [
        {
          badge: 'Step 01 · Inward & Barcodes',
          image: '/prelogin/stock-inward.jpg',
          title: 'Add Stock & Scan Supplier Boxes (F3)',
          steps: [
            'Press F3 or tap Add Stock, then scan the item barcode with your phone camera or USB scanner.',
            'Enter purchase cost, selling rate, MRP, minimum reorder alert threshold, and unit (Kg, Ltr, Piece).',
            'Save batch manufacturing and expiry dates so old stock always sells before new arrivals.',
          ],
        },
        {
          badge: 'Step 02 · FEFO Rotation',
          image: '/prelogin/expiry-fefo-shelf.jpg',
          title: 'First-Expiry-First-Out Chiller Control',
          steps: [
            'Every sale automatically deducts stock from the earliest-expiring active batch first (FEFO).',
            'Check the Expiry Management badge daily to spot expiring items 3–7 days ahead and run discounts.',
            'Log curdled milk, torn packs, or leakage in Damages & Spoilage so net profit stays exact.',
          ],
        },
        {
          badge: 'Step 03 · Billing & Closing',
          image: '/prelogin/udhar-tally-reports.jpg',
          title: 'Counter Receipts, UPI QR & Daily Tally (F2)',
          steps: [
            'Open Counter Billing (F2), add weighed or packed items, and split payments across Cash, UPI QR, and Udhar.',
            'Set your Shop Name, Logo, GSTIN, and UPI ID once in Settings for branded 58mm/80mm & A4 bills.',
            'Review Daily Sales, Market Credit Due, and Net Profit PDF exports before locking your counter.',
          ],
        },
      ],
      checklistTitle: 'Quick Counter Shortcuts & Daily Checklist',
      checklist: [
        { label: 'F2 · Counter POS', detail: 'Open fast billing screen anytime' },
        { label: 'F3 · Stock Inward', detail: 'Add product or supplier batch' },
        { label: 'F4 · Udhar Khata', detail: 'Check customer credit & WhatsApp dues' },
        { label: 'Shake · Quick Scan', detail: 'Shake phone anywhere to open camera scanner' },
      ],
    },
  },

  mr: {
    langLabel: 'भाषा',
    navPlatformSub: 'इन्व्हेंटरी आणि POS',
    navModules: 'सुविधा',
    navCounterPhotos: 'काउंटर सेटअप',
    navWorkflow: 'कार्यपद्धती',
    navSecurity: 'सुरक्षा',
    skipToLogin: 'लॉगिन फॉर्मवर जा',
    toggleTheme: 'थीम बदला',

    heroEyebrow: 'स्टोअर ऑपरेशन्स आणि काउंटर बिलिंग सॉफ्टवेअर',
    heroTitle: 'इन्व्हेंटरी, जलद POS बिलिंग, एक्सपायरी बॅच आणि ऑनलाइन ऑर्डर एकाच ठिकाणाहून सांभाळा.',
    heroSubtitle:
      'डेअरी, किराणा, सुपरमार्केट आणि रिटेल दुकानांसाठी — प्रत्येक बिलावर तुमच्या दुकानाचे नाव व लोगो, FEFO एक्सपायरी नियंत्रण आणि स्वतंत्र वर्कर आयडी.',
    photoFooterLeft: 'काउंटर POS टर्मिनल + लाइव्ह स्टॉक खाते',
    photoFooterRight: 'वेब • अँड्रॉइड APK • ऑफलाइन सिंक',
    specBillingLabel: 'बिलिंग',
    specBillingValue: 'थर्मल व A4 PDF',
    specStockLabel: 'स्टॉक नियम',
    specStockValue: 'FEFO बॅच नियंत्रण',
    specStaffLabel: 'स्टाफ लॉगिन',
    specStaffValue: 'ओनर + वर्कर IDs',
    specOrdersLabel: 'ऑनलाइन ऑर्डर',
    specOrdersValue: 'अलार्म व रायडर मॅप',

    terminalEyebrow: 'QUIKER ERP',
    tabSignIn: 'लॉगिन करा',
    tabCreateAccount: 'खाते तयार करा',
    signInHeading: 'पुन्हा स्वागत आहे',
    signInSubheading: 'ईमेल, Google खाते किंवा वर्कर ID ने लॉगिन करा.',
    signUpHeading: 'तुमचे Quiker ERP खाते तयार करा',
    signUpSubheading: 'तुमचे सर्व बिझनेस, इन्व्हेंटरी, बिलिंग आणि स्टाफ एकाच खात्यातून सांभाळा.',
    forgotHeading: 'पासवर्ड रीसेट करा',
    forgotSubheading: 'पासवर्ड रीसेट लिंक मिळवण्यासाठी तुमचा नोंदणीकृत ईमेल टाका.',

    emailOrWorkerLabel: 'ईमेल, युझरनेम किंवा वर्कर ID',
    emailOrWorkerPlaceholder: 'owner@shop.com किंवा WRK-01',
    emailLabel: 'ईमेल पत्ता',
    emailPlaceholder: 'owner@quickerstore.app',
    fullNameLabel: 'दुकान मालकाचे पूर्ण नाव',
    fullNamePlaceholder: 'उदा. उमेश टेंबुरवार',
    shopNameLabel: 'दुकानाचे नाव',
    shopNameHint: '(ग्राहकांच्या बिलावर दिसेल)',
    shopNamePlaceholder: 'उदा. श्री डेअरी आणि सुपरमार्ट',
    passwordLabel: 'पासवर्ड',
    confirmPasswordLabel: 'पासवर्ड पुन्हा टाका',
    passwordPlaceholder: '••••••••',
    rememberMe: 'लॉगिन सुरू ठेवा',
    forgotPasswordLink: 'पासवर्ड विसरलात?',
    capsLockWarning: 'Caps Lock चालू आहे',
    showPassword: 'पासवर्ड पहा',
    hidePassword: 'पासवर्ड लपवा',
    mobileLabel: 'मोबाईल क्रमांक',
    mobileOptionalHint: '(ऐच्छिक)',
    mobilePlaceholder: '9876543210',
    countryCodeLabel: 'देश कोड',
    termsPrefix: 'मी',
    termsLinkLabel: 'अटी',
    privacyLinkLabel: 'गोपनीयता धोरण',
    termsAndLabel: 'आणि',
    errTermsRequired: 'कृपया अटी आणि गोपनीयता धोरण मान्य करा.',
    errMobileInvalid: 'कृपया वैध मोबाईल क्रमांक टाका.',
    passwordStrengthLabel: 'पासवर्ड सुरक्षा',
    strengthWeak: 'कमकुवत',
    strengthFair: 'मध्यम',
    strengthStrong: 'मजबूत',
    workerSignInToggle: 'वर्कर लॉगिन',
    ownerSignInToggle: 'मालक / ईमेल लॉगिन',
    emailOtpBtn: 'Email OTP ने लॉगिन करा',
    emailOtpHeading: 'Email OTP ने लॉगिन करा',
    emailOtpSubheading: 'तुमच्या ईमेलवर वन-टाइम कोड मिळवा.',
    sendOtpBtn: 'OTP पाठवा',
    verifyOtpBtn: 'OTP तपासून लॉगिन करा',
    otpCodeLabel: '६-अंकी OTP कोड',
    otpSentMsg: 'तुमच्या ईमेलवर लॉगिन कोड पाठवला आहे.',
    errOtpInvalid: 'वैध ६-अंकी OTP टाका.',

    signInBtn: 'लॉगिन करा',
    signingInBtn: 'लॉगिन होत आहे...',
    createAccountBtn: 'खाते तयार करा',
    creatingAccountBtn: 'खाते तयार होत आहे...',
    sendResetBtn: 'रीसेट लिंक पाठवा',
    sendingResetBtn: 'लिंक पाठवत आहे...',
    orDivider: 'किंवा याने सुरू ठेवा',
    googleBtn: 'Google ने सुरू ठेवा',
    googleConnecting: 'Google शी जोडत आहे...',
    newStorePrompt: 'नवीन दुकान सुरू करत आहात?',
    newStoreAction: 'नवीन दुकान नोंदणी करा',
    alreadyHaveAccount: 'आधीपासून खाते आहे?',
    backToSignIn: 'लॉगिनवर परत जा',
    footerHelp: 'स्टाफसाठी: दुकान मालकाने दिलेला वर्कर ID / युझरनेम आणि पासवर्ड वापरून लॉगिन करा.',

    errIdentifierMin: 'ईमेल, युझरनेम किंवा वर्कर ID टाका (किमान २ अक्षरे).',
    errIdentifierSpaces: 'ईमेल, युझरनेम किंवा वर्कर ID मध्ये स्पेस नसावी.',
    errFullNameMin: 'पूर्ण नाव आवश्यक आहे (किमान २ अक्षरे).',
    errEmailRequired: 'ईमेल पत्ता आवश्यक आहे.',
    errEmailInvalid: 'कृपया वैध ईमेल पत्ता टाका.',
    errPasswordRequired: 'पासवर्ड आवश्यक आहे.',
    errPasswordMin: 'पासवर्ड किमान ६ अक्षरांचा असावा.',
    errConfirmRequired: 'पासवर्ड पुन्हा टाकणे आवश्यक आहे.',
    errPasswordMismatch: 'दोन्ही पासवर्ड जुळत नाहीत.',
    errInvalidCredentials: 'चुकीचा पासवर्ड, ईमेल किंवा वर्कर ID. कृपया पुन्हा प्रयत्न करा.',
    errTooManyAttempts: 'खूप प्रयत्न झाले. कृपया थोड्या वेळाने पुन्हा प्रयत्न करा.',
    errNetwork: 'नेटवर्क त्रुटी. कृपया इंटरनेट कनेक्शन तपासा.',
    errGoogleFailed: 'Google लॉगिन रद्द झाले किंवा अयशस्वी झाले. पुन्हा प्रयत्न करा.',
    msgResetSent: 'पासवर्ड रीसेट लिंक तुमच्या ईमेलवर पाठवली आहे.',
    msgAccountCreated: 'खाते तयार झाले! आता तुम्ही लॉगिन करू शकता.',
    msgCheckEmailConfirm: 'खाते तयार झाले! कृपया ईमेल उघडून खाते कन्फर्म करा आणि नंतर लॉगिन करा.',
    openConfirmEmail: 'Gmail उघडा',
    confirmEmailPageTitle: 'ईमेलवर जा आणि खाते कन्फर्म करा',
    confirmEmailPageSubtitle: 'आम्ही तुमच्या ईमेलवर कन्फर्मेशन लिंक पाठवली आहे. Gmail उघडा आणि तुमचे Quiker ERP खाते सुरू करण्यासाठी लिंकवर क्लिक करा.',
    confirmEmailStep1: 'खालील "Gmail उघडा" बटणावर क्लिक करा.',
    confirmEmailStep2: 'Quiker ERP / Supabase चा ईमेल शोधा (Spam/Promotions फोल्डरही तपासा).',
    confirmEmailStep3: 'कन्फर्मेशन लिंकवर क्लिक करा आणि नंतर लॉगिन करा.',
    openGmailBtn: 'Gmail उघडा',
    resendConfirmEmailBtn: 'कन्फर्मेशन ईमेल पुन्हा पाठवा',
    resendConfirmEmailSent: 'कन्फर्मेशन ईमेल पुन्हा पाठवला आहे! कृपया इनबॉक्स तपासा.',
    loginGmailHint: 'खाते कन्फर्म करायचे आहे का? Gmail उघडा',
    msgRedirectingTo: 'लॉगिन यशस्वी! उघडत आहे:',
    viewDashboard: 'डॅशबोर्ड',
    viewBillingCounter: 'बिलिंग काउंटर',
    viewInventory: 'स्टॉक व उत्पादने',

    modulesEyebrow: 'मुख्य सुविधा',
    modulesHeading: 'दैनंदिन दुकान कामासाठी उपयुक्त साधने',
    modulesSubtitle: 'डेस्कटॉप ब्राउझर, टॅब्लेट आणि अँड्रॉइड काउंटर डिव्हाइसवर सहज चालते.',
    modules: [
      {
        code: '01',
        title: 'काउंटर POS आणि दुकानाच्या नावाने बिलिंग',
        description:
          'रोख, UPI QR, उधार खाते किंवा स्प्लिट पेमेंट स्वीकारा. ग्रॅम/लीटर कॅल्क्युलेटर आणि तुमच्या दुकानाचे नाव व लोगो असलेले थर्मल किंवा A4 PDF बिल.',
      },
      {
        code: '02',
        title: 'कॅमेरा आणि USB बारकोड स्कॅनिंग',
        description:
          'मोबाईल कॅमेरा किंवा USB स्कॅनरने बीप आवाजासह प्रोडक्ट शोधा, नवीन स्टॉक भरा किंवा बिलात वस्तू त्वरित जोडा.',
      },
      {
        code: '03',
        title: 'FEFO बॅच आणि एक्सपायरी नियंत्रण',
        description:
          'प्रत्येक बॅचची तारीख आणि एक्सपायरी ट्रॅक करते, आधी संपणारा माल आधी विकते आणि दूध/पनीर खराब होण्यापूर्वी अलर्ट देते.',
      },
      {
        code: '04',
        title: 'ऑनलाइन ऑर्डर आणि रायडर डिस्पॅच',
        description:
          'ऑनलाइन ऑर्डर येताच काउंटर अलार्म वाजतो; दुकान चालू/बंद स्थिती, डिलिव्हरी वेळ, पॅकिंग आणि रायडर असाइनमेंट व्यवस्थापित करा.',
      },
      {
        code: '05',
        title: 'उधार खाते आणि खर्च नोंदवही',
        description:
          'ग्राहकांची उधार बाकी ट्रॅक करा व WhatsApp रिमाइंडर पाठवा, तसेच दुकानाचे भाडे, वीज, इंधन खर्च आणि निव्वळ नफा पहा.',
      },
      {
        code: '06',
        title: 'सप्लायर PDF OCR आणि Tally एक्सपोर्ट',
        description:
          'सप्लायरच्या PDF बिलावरून थेट स्टॉक एंट्री करा, बारकोड स्टिकर्स प्रिंट करा आणि TallyPrime XML किंवा Excel रिपोर्ट डाउनलोड करा.',
      },
    ],

    photosEyebrow: 'काउंटरवरील कामकाज',
    photosHeading: 'शेल्फ स्कॅनिंगपासून ऑनलाइन पॅकिंगपर्यंत',
    photosSubtitle: 'वेगवान रिटेल आणि डेअरी काउंटर्ससाठी तयार केलेली प्रणाली.',
    photos: [
      {
        image: '/prelogin/hero-counter_1.jpg',
        caption: '01 / काउंटर POS',
        title: 'जलद बिलिंग आणि तुमच्या ब्रँडचे इनव्हॉइस',
        detail:
          'सेटिंग्जमध्ये दुकानाचे नाव, लोगो, GSTIN, FSSAI आणि UPI ID सेव्ह करा जेणेकरून प्रत्येक बिलावर तुमचा ब्रँड दिसेल.',
      },
      {
        image: '/prelogin/barcode-fefo_1.jpg',
        caption: '02 / शेल्फ व बॅच तपासणी',
        title: 'मोबाईल कॅमेरा बारकोड व एक्सपायरी चेक',
        detail:
          'काउंटरवर न जाता रॅकजवळच स्टॉकची संख्या, बॅच क्रमांक आणि एक्सपायरी तारीख त्वरित तपासा.',
      },
      {
        image: '/prelogin/express-dispatch_1.jpg',
        caption: '03 / जलद ऑनलाइन डिलिव्हरी',
        title: 'पॅकिंग व रायडर पिकअप ट्रॅकिंग',
        detail:
          'नवीन ऑनलाइन ऑर्डर स्वीकारण्यापासून बॅच पॅकिंग, रायडर हँडऑफ आणि डिलिव्हरी पूर्ण होईपर्यंत सर्व काही लाइव्ह पहा.',
      },
    ],

    workflowEyebrow: 'दैनंदिन कार्यप्रवाह',
    workflowHeading: 'दुकानाचे रोजचे काम कसे चालते',
    goToSignInBtn: 'लॉगिनवर जा',
    stepLabel: 'टप्पा',
    workflowSteps: [
      {
        step: '01',
        title: 'स्टॉक आवक',
        detail: 'सप्लायर खरेदी किंवा बारकोड स्कॅन करून खरेदी किंमत, विक्री दर आणि एक्सपायरी तारीख नोंदवा.',
      },
      {
        step: '02',
        title: 'POS बिलिंग',
        detail: 'काउंटर ग्राहकांचे बिल काही सेकंदात तयार करा — आपोआप FEFO स्टॉक वजा होईल आणि PDF बिल मिळेल.',
      },
      {
        step: '03',
        title: 'ऑनलाइन ऑर्डर पॅकिंग',
        detail: 'ऑनलाइन ऑर्डर पॅक करा, उपलब्ध रायडरला सोपवा आणि 58mm/80mm डिलिव्हरी स्लिप प्रिंट करा.',
      },
      {
        step: '04',
        title: 'दैनिक हिशोब',
        detail: 'दिवसभराचे रोख व UPI कलेक्शन, उधार वसुली आणि निव्वळ नफ्याचा रिपोर्ट PDF/CSV मध्ये काढा.',
      },
    ],

    securityEyebrow: 'अधिकार आणि सुरक्षा',
    securityHeading: 'मालकाचे पूर्ण नियंत्रण व स्टाफसाठी मर्यादित लॉगिन',
    securitySubtitle:
      'नफा रिपोर्ट, खरेदी किंमत किंवा दुकान सेटिंग्ज न दाखवता स्टाफला त्यांच्या कामापुरते सुरक्षित वर्कर ID लॉगिन द्या.',
    securityRules: [
      {
        title: 'स्वतंत्र वर्कर आयडी (Worker IDs)',
        detail:
          'दुकान मालक कॅशियर आणि पॅकरसाठी कस्टम वर्कर ID (उदा. WRK-01), युझरनेम आणि पासवर्ड तयार करू शकतात.',
      },
      {
        title: 'मॉड्यूल-निहाय परवानगी',
        detail:
          'कर्मचाऱ्यांना फक्त त्यांच्या कामाशी संबंधित स्क्रीनच दिसतात — नफा, खरेदी दर आणि सेटिंग्ज फक्त मालकासाठी असतात.',
      },
      {
        title: 'पासकोड आणि फिंगरप्रिंट लॉक',
        detail:
          'काउंटर टर्मिनल एन्क्रिप्टेड मास्टर पासकोड आणि बायोमेट्रिक फिंगरप्रिंट लॉकने सुरक्षित राहते.',
      },
      {
        title: 'प्रत्येक दुकानाचा स्वतंत्र डेटा',
        detail:
          'प्रत्येक नोंदणीकृत दुकानाचा स्टॉक, बिले, बॅच आणि उधार खाते इतर दुकानांपासून पूर्णपणे वेगळे राहते.',
      },
    ],

    footerPlatformTag: 'Quiker ERP • स्वतंत्र स्टोअर पार्टनर प्रणाली',
    footerRights: 'सर्व हक्क राखीव.',
    footerCredit: 'AesthenixTech द्वारे डिझाइन व विकसित',
    backToTop: 'लॉगिनवर जा',
    notFound: {
      title: 'तुम्ही शोधत असलेले पान सापडले नाही',
      description: 'तुम्ही शोधत असलेले पान अस्तित्वात नाही किंवा हलवले गेले आहे.',
      home: 'होमवर जा',
      back: 'मागे जा',
      support: 'मदत हवी आहे? सपोर्टशी संपर्क साधा',
    },
    inventoryGuide: {
      eyebrow: 'इन्व्हेंटरी मार्गदर्शन व दुकान सूचना',
      heading: 'दुकानाचा स्टॉक आणि बिलिंग टप्प्याटप्प्याने कसे चालवावे',
      subtitle:
        'माल भरणे, एक्सपायरी नियंत्रण, बारकोड बिलिंग आणि दिवसाअखेरचा हिशोब यांसाठी सोप्या सूचना.',
      cards: [
        {
          badge: 'टप्पा ०१ · स्टॉक आवक',
          image: '/prelogin/stock-inward.jpg',
          title: 'नवीन माल भरा व बारकोड स्कॅन करा (F3)',
          steps: [
            'F3 दाबा किंवा Add Stock वर क्लिक करून मोबाईल कॅमेरा किंवा USB स्कॅनरने बारकोड स्कॅन करा.',
            'खरेदी किंमत, विक्री दर, MRP, किमान स्टॉक अलर्ट आणि एकक (लिटर/किलो/नग) नोंदवा.',
            'प्रत्येक बॅचची एक्सपायरी तारीख सेव्ह करा जेणेकरून जुना माल आधी विकला जाईल.',
          ],
        },
        {
          badge: 'टप्पा ०२ · FEFO नियंत्रण',
          image: '/prelogin/expiry-fefo-shelf.jpg',
          title: 'आधी संपणारा माल आधी विक्री (FEFO)',
          steps: [
            'प्रत्येक बिलातून सर्वात जवळची एक्सपायरी असलेली बॅच आपोआप वजा होते.',
            'दररोज Expiry Management मध्ये जाऊन ३–७ दिवसांत संपणारा माल पहा व नुकसान टाळा.',
            'फुटलेले किंवा खराब झालेले पॅक Damages मध्ये नोंदवा म्हणजे अचूक निव्वळ नफा दिसेल.',
          ],
        },
        {
          badge: 'टप्पा ०३ · बिलिंग व हिशोब',
          image: '/prelogin/udhar-tally-reports.jpg',
          title: 'दुकानाचे बिल, UPI QR आणि दैनिक हिशोब (F2)',
          steps: [
            'F2 ने Counter Billing उघडा आणि रोख, UPI QR व उधार असे मिश्र पेमेंट घ्या.',
            'Settings मध्ये तुमच्या दुकानाचे नाव, लोगो, GSTIN व UPI ID एकदाच सेव्ह करा.',
            'दिवसाअखेरीस Total Sales, उधार बाकी आणि निव्वळ नफ्याचा PDF रिपोर्ट तपासा.',
          ],
        },
      ],
      checklistTitle: 'काउंटर शॉर्टकट आणि दैनंदिन तपासणी',
      checklist: [
        { label: 'F2 · बिलिंग काउंटर', detail: 'तात्काळ POS स्क्रीन उघडा' },
        { label: 'F3 · स्टॉक आवक', detail: 'नवीन उत्पादन किंवा बॅच जोडा' },
        { label: 'F4 · उधार खाते', detail: 'ग्राहक उधारी व WhatsApp रिमाइंडर' },
        { label: 'Shake · बारकोड स्कॅन', detail: 'मोबाईल हलवून लगेच स्कॅनर उघडा' },
      ],
    },
  },

  hi: {
    langLabel: 'भाषा',
    navPlatformSub: 'इन्वेंटरी और POS',
    navModules: 'मॉड्यूल',
    navCounterPhotos: 'काउंटर सेटअप',
    navWorkflow: 'वर्कफ़्लो',
    navSecurity: 'सुरक्षा',
    skipToLogin: 'लॉगिन फॉर्म पर जाएं',
    toggleTheme: 'थीम बदलें',

    heroEyebrow: 'स्टोर ऑपरेशंस और काउंटर बिलिंग प्लेटफ़ॉर्म',
    heroTitle: 'इन्वेंटरी, तेज़ POS बिलिंग, बैच एक्सपायरी और ऑनलाइन ऑर्डर एक ही डेस्क से संभालें।',
    heroSubtitle:
      'डेयरी, किराना, सुपरमार्केट और रिटेल दुकानों के लिए — हर बिल पर आपकी दुकान का नाम व लोगो, FEFO एक्सपायरी सुरक्षा और अलग वर्कर IDs।',
    photoFooterLeft: 'काउंटर POS टर्मिनल + लाइव स्टॉक लेजर',
    photoFooterRight: 'वेब • एंड्रॉइड APK • ऑफलाइन क्यू',
    specBillingLabel: 'बिलिंग',
    specBillingValue: 'थर्मल व A4 PDF',
    specStockLabel: 'स्टॉक नियम',
    specStockValue: 'FEFO बैच कंट्रोल',
    specStaffLabel: 'स्टाफ लॉगिन',
    specStaffValue: 'ओनर + वर्कर IDs',
    specOrdersLabel: 'ऑनलाइन स्टोर',
    specOrdersValue: 'अलार्म व राइडर मैप',

    terminalEyebrow: 'QUIKER ERP',
    tabSignIn: 'लॉगिन करें',
    tabCreateAccount: 'अकाउंट बनाएं',
    signInHeading: 'काउंटर पर वापस स्वागत है',
    signInSubheading: 'ईमेल, Google अकाउंट या अपने वर्कर ID से साइन इन करें।',
    signUpHeading: 'अपना Quiker ERP अकाउंट बनाएं',
    signUpSubheading: 'एक ही अकाउंट से अपने सभी बिज़नेस, इन्वेंटरी, बिलिंग और स्टाफ प्रबंधित करें।',
    forgotHeading: 'पासवर्ड रीसेट करें',
    forgotSubheading: 'रीसेट लिंक पाने के लिए अपना रजिस्टर्ड ईमेल दर्ज करें।',

    emailOrWorkerLabel: 'ईमेल, यूज़रनेम या वर्कर ID',
    emailOrWorkerPlaceholder: 'owner@shop.com या WRK-01',
    emailLabel: 'ईमेल पता',
    emailPlaceholder: 'owner@quickerstore.app',
    fullNameLabel: 'दुकान मालिक का पूरा नाम',
    fullNamePlaceholder: 'जैसे: उमेश टेंबुरवार',
    shopNameLabel: 'दुकान / बिज़नेस का नाम',
    shopNameHint: '(ग्राहक के बिल पर प्रिंट होगा)',
    shopNamePlaceholder: 'जैसे: श्री डेयरी एंड सुपरमार्ट',
    passwordLabel: 'पासवर्ड',
    confirmPasswordLabel: 'पासवर्ड कन्फर्म करें',
    passwordPlaceholder: '••••••••',
    rememberMe: 'लॉगिन याद रखें',
    forgotPasswordLink: 'पासवर्ड भूल गए?',
    capsLockWarning: 'Caps Lock चालू है',
    showPassword: 'पासवर्ड देखें',
    hidePassword: 'पासवर्ड छुपाएं',
    mobileLabel: 'मोबाइल नंबर',
    mobileOptionalHint: '(वैकल्पिक)',
    mobilePlaceholder: '9876543210',
    countryCodeLabel: 'कंट्री कोड',
    termsPrefix: 'मैं',
    termsLinkLabel: 'नियम एवं शर्तें',
    privacyLinkLabel: 'गोपनीयता नीति',
    termsAndLabel: 'और',
    errTermsRequired: 'आगे बढ़ने के लिए नियम और गोपनीयता नीति स्वीकार करें।',
    errMobileInvalid: 'कृपया सही मोबाइल नंबर दर्ज करें।',
    passwordStrengthLabel: 'पासवर्ड सुरक्षा',
    strengthWeak: 'कमज़ोर',
    strengthFair: 'मध्यम',
    strengthStrong: 'मज़बूत',
    workerSignInToggle: 'वर्कर साइन इन',
    ownerSignInToggle: 'ओनर / ईमेल साइन इन',
    emailOtpBtn: 'Email OTP से साइन इन करें',
    emailOtpHeading: 'Email OTP से साइन इन करें',
    emailOtpSubheading: 'अपने ईमेल इनबॉक्स में वन-टाइम कोड पाएं।',
    sendOtpBtn: 'OTP भेजें',
    verifyOtpBtn: 'OTP जांचकर लॉगिन करें',
    otpCodeLabel: '6-अंकों का OTP कोड',
    otpSentMsg: 'आपके ईमेल पर वन-टाइम लॉगिन कोड भेज दिया गया है।',
    errOtpInvalid: 'कृपया 6-अंकों का वैध OTP दर्ज करें।',

    signInBtn: 'साइन इन करें',
    signingInBtn: 'साइन इन हो रहा है...',
    createAccountBtn: 'अकाउंट बनाएं',
    creatingAccountBtn: 'अकाउंट बन रहा है...',
    sendResetBtn: 'रीसेट लिंक भेजें',
    sendingResetBtn: 'लिंक भेजा जा रहा है...',
    orDivider: 'या इससे जारी रखें',
    googleBtn: 'Google से जारी रखें',
    googleConnecting: 'Google से जुड़ रहा है...',
    newStorePrompt: 'नई दुकान शुरू कर रहे हैं?',
    newStoreAction: 'अपनी दुकान रजिस्टर करें',
    alreadyHaveAccount: 'पहले से अकाउंट है?',
    backToSignIn: 'लॉगिन पर वापस जाएं',
    footerHelp: 'स्टाफ सदस्य: अपने शॉप ओनर द्वारा दिए गए वर्कर ID / यूज़रनेम और पासवर्ड से लॉगिन करें।',

    errIdentifierMin: 'ईमेल, यूज़रनेम या वर्कर ID दर्ज करें (कम से कम 2 अक्षर)।',
    errIdentifierSpaces: 'ईमेल, यूज़रनेम या वर्कर ID में स्पेस नहीं हो सकता।',
    errFullNameMin: 'पूरा नाम आवश्यक है (कम से कम 2 अक्षर)।',
    errEmailRequired: 'ईमेल पता आवश्यक है।',
    errEmailInvalid: 'कृपया सही ईमेल पता दर्ज करें।',
    errPasswordRequired: 'पासवर्ड आवश्यक है।',
    errPasswordMin: 'पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।',
    errConfirmRequired: 'पासवर्ड कन्फर्म करना आवश्यक है।',
    errPasswordMismatch: 'दोनों पासवर्ड मेल नहीं खाते।',
    errInvalidCredentials: 'गलत पासवर्ड, ईमेल या वर्कर ID। कृपया दोबारा जांचें।',
    errTooManyAttempts: 'बहुत अधिक प्रयास। कृपया कुछ देर बाद पुनः प्रयास करें।',
    errNetwork: 'नेटवर्क त्रुटि। कृपया अपना इंटरनेट कनेक्शन जांचें।',
    errGoogleFailed: 'Google साइन-इन रद्द या विफल हुआ। कृपया पुनः प्रयास करें।',
    msgResetSent: 'पासवर्ड रीसेट लिंक आपके ईमेल पर भेज दिया गया है।',
    msgAccountCreated: 'अकाउंट बन गया! अब आप साइन इन कर सकते हैं।',
    msgCheckEmailConfirm: 'अकाउंट बन गया! कृपया ईमेल इनबॉक्स से अकाउंट कन्फर्म करें और फिर साइन इन करें।',
    openConfirmEmail: 'Gmail खोलें',
    confirmEmailPageTitle: 'ईमेल पर जाएं और अकाउंट कन्फर्म करें',
    confirmEmailPageSubtitle: 'हमने आपके ईमेल पर कन्फर्मेशन लिंक भेजा है। Gmail खोलें और अपना Quiker ERP अकाउंट एक्टिव करने के लिए लिंक पर क्लिक करें।',
    confirmEmailStep1: 'नीचे "Gmail खोलें" बटन पर क्लिक करें।',
    confirmEmailStep2: 'Quiker ERP / Supabase का ईमेल खोजें (Spam/Promotions फोल्डर भी देखें)।',
    confirmEmailStep3: 'कन्फर्मेशन लिंक पर क्लिक करें, फिर यहां लौटकर साइन इन करें।',
    openGmailBtn: 'Gmail खोलें',
    resendConfirmEmailBtn: 'कन्फर्मेशन ईमेल दोबारा भेजें',
    resendConfirmEmailSent: 'कन्फर्मेशन ईमेल दोबारा भेज दिया गया है! कृपया इनबॉक्स देखें।',
    loginGmailHint: 'अकाउंट कन्फर्म करना है? Gmail खोलें',
    msgRedirectingTo: 'सत्यापित! खुल रहा है:',
    viewDashboard: 'डैशबोर्ड',
    viewBillingCounter: 'बिलिंग काउंटर',
    viewInventory: 'इन्वेंटरी',

    modulesEyebrow: 'शामिल मुख्य मॉड्यूल',
    modulesHeading: 'दैनिक काउंटर काम के लिए बनाए गए उपयोगी टूल्स',
    modulesSubtitle: 'डेस्कटॉप ब्राउज़र, टैबलेट और एंड्रॉइड काउंटर डिवाइस पर आसानी से चलता है।',
    modules: [
      {
        code: '01',
        title: 'काउंटर POS और दुकान-ब्रांडेड बिलिंग',
        description:
          'कैश, UPI QR, उधार क्रेडिट या स्प्लिट पेमेंट लें। इन-बिल्ट ग्राम/लीटर कैलकुलेटर और आपकी दुकान के नाम व लोगो वाले थर्मल या A4 PDF बिल।',
      },
      {
        code: '02',
        title: 'कैमरा और USB बारकोड स्कैनिंग',
        description:
          'मोबाइल कैमरा या USB स्कैनर से बीप साउंड के साथ प्रोडक्ट खोजें, नया स्टॉक जोड़ें या सीधे बिल में आइटम ऐड करें।',
      },
      {
        code: '03',
        title: 'FEFO बैच और एक्सपायरी कंट्रोल',
        description:
          'हर बैच की निर्माण व एक्सपायरी तारीख ट्रैक करता है, पहले एक्सपायर होने वाला माल पहले घटाता है और नुकसान से पहले अलर्ट देता है।',
      },
      {
        code: '04',
        title: 'ऑनलाइन ऑर्डर और राइडर डिस्पैच',
        description:
          'नए ऑनलाइन ऑर्डर पर काउंटर अलार्म बजता है; दुकान ओपन/क्लोज़ स्टेटस, डिलीवरी ETA, पैकिंग और राइडर असाइनमेंट मैनेज करें।',
      },
      {
        code: '05',
        title: 'उधार खाता और खर्च लेजर',
        description:
          'ग्राहकों का उधार बैलेंस और 1-टैप WhatsApp पेमेंट रिमाइंडर के साथ किराया, बिजली, ईंधन खर्च और शुद्ध मुनाफा रिपोर्ट देखें।',
      },
      {
        code: '06',
        title: 'सप्लायर PDF OCR और Tally एक्सपोर्ट',
        description:
          'सप्लायर के PDF बिल से सीधे स्टॉक एंट्री करें, बारकोड स्टिकर शीट प्रिंट करें और TallyPrime XML या Excel रिपोर्ट डाउनलोड करें।',
      },
    ],

    photosEyebrow: 'काउंटर पर कामकाज',
    photosHeading: 'शेल्फ स्कैनिंग से लेकर ऑनलाइन डिलीवरी पैकिंग तक',
    photosSubtitle: 'तेज़ रिटेल और डेयरी काउंटर्स के लिए तैयार वास्तविक कार्यप्रणाली।',
    photos: [
      {
        image: '/prelogin/hero-counter_1.jpg',
        caption: '01 / काउंटर POS',
        title: 'तेज़ चेकआउट और आपकी दुकान के इनवॉइस',
        detail:
          'सेटिंग्स में अपनी दुकान का नाम, लोगो, GSTIN, FSSAI नंबर और UPI ID सेट करें ताकि हर रसीद और PDF पर आपका ब्रांड दिखे।',
      },
      {
        image: '/prelogin/barcode-fefo_1.jpg',
        caption: '02 / शेल्फ व बैच जांच',
        title: 'मोबाइल कैमरा बारकोड और एक्सपायरी चेक',
        detail:
          'बिलिंग डेस्क पर वापस गए बिना सीधे रैक के पास स्टॉक मात्रा, बैच नंबर और एक्सपायरी तारीख जांचें।',
      },
      {
        image: '/prelogin/express-dispatch_1.jpg',
        caption: '03 / एक्सप्रेस ऑनलाइन डिस्पैच',
        title: 'पैक किया हुआ और राइडर पिकअप के लिए तैयार',
        detail:
          'ऑनलाइन ऑर्डर स्वीकार करने से लेकर FEFO पैकिंग, राइडर हैंडऑफ और डिलीवरी पूरा होने तक सब लाइव ट्रैक करें।',
      },
    ],

    workflowEyebrow: 'दैनिक प्रक्रिया',
    workflowHeading: 'रोज़ाना दुकान का काम कैसे चलता है',
    goToSignInBtn: 'साइन इन पर जाएं',
    stepLabel: 'चरण',
    workflowSteps: [
      {
        step: '01',
        title: 'स्टॉक आवक',
        detail: 'सप्लायर खरीद या बारकोड स्कैन करके खरीद मूल्य, बिक्री दर और बैच एक्सपायरी दर्ज करें।',
      },
      {
        step: '02',
        title: 'POS चेकआउट',
        detail: 'काउंटर ग्राहकों का बिल सेकंडों में बनाएं — ऑटोमैटिक FEFO कटौती, कैश/UPI स्प्लिट और PDF रसीद के साथ।',
      },
      {
        step: '03',
        title: 'ऑनलाइन पूर्ति',
        detail: 'आने वाले ऑनलाइन ऑर्डर पैक करें, उपलब्ध राइडर असाइन करें और 58mm/80mm डिलीवरी स्लिप प्रिंट करें।',
      },
      {
        step: '04',
        title: 'दैनिक मिलान',
        detail: 'रोज़ाना कैश बनाम UPI कुल, बकाया उधार वसूली और PDF/CSV ऑडिट रिपोर्ट जांचें।',
      },
    ],

    securityEyebrow: 'अधिकार और सुरक्षा',
    securityHeading: 'मालिक का पूरा नियंत्रण और सीमित वर्कर लॉगिन',
    securitySubtitle:
      'प्रॉफिट रिपोर्ट, खरीद लागत या दुकान सेटिंग्स दिखाए बिना स्टाफ को अलग वर्कर ID से तेज़ काउंटर एक्सेस दें।',
    securityRules: [
      {
        title: 'अलग वर्कर IDs',
        detail:
          'शॉप ओनर कैशियर और पैकर के लिए कस्टम वर्कर ID (जैसे WRK-01), यूज़रनेम और अलग पासवर्ड बना सकते हैं।',
      },
      {
        title: 'मॉड्यूल-आधारित एक्सेस',
        detail:
          'वर्कर्स को केवल उनके काम से जुड़े पेज ही दिखते हैं — प्रॉफिट रिपोर्ट, मार्जिन और सेटिंग्स सिर्फ ओनर के लिए रहती हैं।',
      },
      {
        title: 'पासकोड और फिंगरप्रिंट लॉक',
        detail:
          'सक्रिय काउंटर टर्मिनल एन्क्रिप्टेड मास्टर पासकोड और बायोमेट्रिक फिंगरप्रिंट लॉक से सुरक्षित रहते हैं।',
      },
      {
        title: 'हर स्टोर का अलग डेटा',
        detail:
          'हर रजिस्टर्ड स्टोर अपनी पूरी तरह अलग इन्वेंटरी, इनवॉइस, बैच और खाता रिकॉर्ड में काम करता है।',
      },
    ],

    footerPlatformTag: 'Quiker ERP • स्वतंत्र स्टोर पार्टनर वर्कस्पेस',
    footerRights: 'सर्वाधिकार सुरक्षित।',
    footerCredit: 'AesthenixTech द्वारा डिज़ाइन एवं विकसित',
    backToTop: 'ऊपर साइन इन पर जाएं',
    notFound: {
      title: 'लगता है आप गलत पेज पर आ गए हैं',
      description: 'आप जो पेज ढूंढ रहे हैं वह मौजूद नहीं है या बदल दिया गया है।',
      home: 'होम पर जाएं',
      back: 'वापस जाएं',
      support: 'मदद चाहिए? सपोर्ट से संपर्क करें',
    },
    inventoryGuide: {
      eyebrow: 'इन्वेंटरी गाइड और स्टोर निर्देश',
      heading: 'दुकान की इन्वेंटरी और बिलिंग स्टेप-बाई-स्टेप कैसे चलाएं',
      subtitle:
        'स्टॉक आवक, बैच एक्सपायरी अलर्ट, बारकोड बिलिंग और दैनिक मिलान के लिए आसान काउंटर निर्देश।',
      cards: [
        {
          badge: 'स्टेप 01 · स्टॉक आवक',
          image: '/prelogin/stock-inward.jpg',
          title: 'नया स्टॉक जोड़ें और बारकोड स्कैन करें (F3)',
          steps: [
            'F3 दबाएं या Add Stock चुनें और फोन कैमरा या USB स्कैनर से आइटम बारकोड स्कैन करें।',
            'खरीद मूल्य, बिक्री दर, MRP, न्यूनतम स्टॉक अलर्ट और यूनिट (लीटर/किलो/पीस) दर्ज करें।',
            'हर बैच की एक्सपायरी तारीख सेव करें ताकि पुराना स्टॉक नए माल से पहले बिके।',
          ],
        },
        {
          badge: 'स्टेप 02 · FEFO सुरक्षा',
          image: '/prelogin/expiry-fefo-shelf.jpg',
          title: 'पहले एक्सपायर होने वाला माल पहले बिके (FEFO)',
          steps: [
            'हर बिल में सिस्टम सबसे पहले एक्सपायर होने वाले सक्रिय बैच से स्टॉक घटाता है।',
            'रोज़ Expiry Management देखकर 3–7 दिन में एक्सपायर होने वाले प्रोडक्ट्स समय पर बेचें।',
            'खराब या लीक हुए पैकेट Damages में दर्ज करें ताकि शुद्ध मुनाफा बिल्कुल सही रहे।',
          ],
        },
        {
          badge: 'स्टेप 03 · बिलिंग और मिलान',
          image: '/prelogin/udhar-tally-reports.jpg',
          title: 'दुकान रसीद, UPI QR और दैनिक रिपोर्ट (F2)',
          steps: [
            'F2 से Counter Billing खोलें और Cash, UPI QR या Udhar में तेज़ पेमेंट लें।',
            'Settings में अपनी दुकान का नाम, लोगो, GSTIN और UPI ID एक बार सेट करें।',
            'दुकान बंद करने से पहले Daily Sales, बकाया उधार और Net Profit PDF जांच लें।',
          ],
        },
      ],
      checklistTitle: 'तेज़ काउंटर शॉर्टकट और रोज़ाना चेकलिस्ट',
      checklist: [
        { label: 'F2 · POS बिलिंग', detail: 'तुरंत काउंटर बिलिंग खोलें' },
        { label: 'F3 · स्टॉक आवक', detail: 'नया उत्पाद या बैच जोड़ें' },
        { label: 'F4 · उधार खाता', detail: 'बकाया राशि व WhatsApp रिमाइंडर' },
        { label: 'Shake · तेज़ स्कैन', detail: 'फोन हिलाकर कैमरा स्कैनर खोलें' },
      ],
    },
  },
};
