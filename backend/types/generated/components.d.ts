import type { Schema, Struct } from '@strapi/strapi';

export interface ElementsBankIcon extends Struct.ComponentSchema {
  collectionName: 'components_elements_bank_icons';
  info: {
    description: '';
    displayName: 'BankIcon';
  };
  attributes: {
    bank: Schema.Attribute.String;
    icon: Schema.Attribute.Component<'elements.image', false>;
  };
}

export interface ElementsBreadcrumb extends Struct.ComponentSchema {
  collectionName: 'components_elements_breadcrumbs';
  info: {
    description: '';
    displayName: 'Breadcrumb';
  };
  attributes: {
    href: Schema.Attribute.String;
    title: Schema.Attribute.String;
  };
}

export interface ElementsButton extends Struct.ComponentSchema {
  collectionName: 'components_elements_buttons';
  info: {
    description: '';
    displayName: 'Button';
  };
  attributes: {
    arrow: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    href: Schema.Attribute.String;
    newTab: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    plausibleEvent: Schema.Attribute.String;
    size: Schema.Attribute.Enumeration<['text', 'sm', 'md', 'lg']> &
      Schema.Attribute.DefaultTo<'md'>;
    text: Schema.Attribute.String;
    type: Schema.Attribute.Enumeration<
      ['primary', 'secondary', 'white', 'text']
    >;
  };
}

export interface ElementsCostExample extends Struct.ComponentSchema {
  collectionName: 'components_elements_cost_examples';
  info: {
    description: "What an amount buys. <%= amount %> is the amount and <%= count %> how many of the thing it pays for; oneText, if set, is used when that's 1. choiceText is the same as a choice in the section's choiceQuestion, with oneChoiceText for 1.";
    displayName: 'CostExample';
    icon: 'heart';
  };
  attributes: {
    choiceText: Schema.Attribute.String;
    cost: Schema.Attribute.Decimal;
    icon: Schema.Attribute.Enumeration<
      ['toy', 'water', 'mosquito-net', 'medicine', 'children']
    >;
    label: Schema.Attribute.String;
    note: Schema.Attribute.String;
    noteDetails: Schema.Attribute.RichText;
    oneChoiceText: Schema.Attribute.String;
    oneText: Schema.Attribute.String;
    text: Schema.Attribute.String;
  };
}

export interface ElementsFooterColumn extends Struct.ComponentSchema {
  collectionName: 'components_elements_footer_columns';
  info: {
    displayName: 'FooterColumn';
  };
  attributes: {
    links: Schema.Attribute.Component<'elements.link', true>;
    title: Schema.Attribute.String;
  };
}

export interface ElementsGiftForm extends Struct.ComponentSchema {
  collectionName: 'components_elements_gift_forms';
  info: {
    description: 'Makes a donation section the gift form, with these texts';
    displayName: 'GiftForm';
  };
  attributes: {
    callDeliveryText: Schema.Attribute.String;
    callDescription: Schema.Attribute.Text;
    callPreviewIntro: Schema.Attribute.String;
    callPreviewText: Schema.Attribute.Text;
    changeSplitText: Schema.Attribute.String;
    chooseButtonText: Schema.Attribute.String;
    chooserText: Schema.Attribute.String;
    chooseText: Schema.Attribute.Text;
    chooseTitle: Schema.Attribute.String;
    chosenTitle: Schema.Attribute.String;
    contactDeletionText: Schema.Attribute.String;
    ctaText: Schema.Attribute.RichText;
    dateErrorText: Schema.Attribute.String;
    dateText: Schema.Attribute.String;
    deliveryText: Schema.Attribute.String;
    donorChoosesText: Schema.Attribute.String;
    emailDeliveryText: Schema.Attribute.String;
    goneText: Schema.Attribute.String;
    hourText: Schema.Attribute.String;
    invalidLinkText: Schema.Attribute.String;
    laterText: Schema.Attribute.String;
    localeText: Schema.Attribute.String;
    messageCountText: Schema.Attribute.String;
    messageText: Schema.Attribute.String;
    minimumAmountText: Schema.Attribute.String;
    nowText: Schema.Attribute.String;
    openAmountText: Schema.Attribute.String;
    openButtonText: Schema.Attribute.String;
    openFromText: Schema.Attribute.String;
    openHeading: Schema.Attribute.String;
    ownSplitDescription: Schema.Attribute.Text;
    phoneErrorText: Schema.Attribute.String;
    previewEmailText: Schema.Attribute.String;
    previewPageText: Schema.Attribute.String;
    previewTitle: Schema.Attribute.String;
    recipientChoosesDescription: Schema.Attribute.Text;
    recipientChoosesText: Schema.Attribute.String;
    recipientEmailText: Schema.Attribute.String;
    recipientNameText: Schema.Attribute.String;
    recipientPhoneText: Schema.Attribute.String;
    recommendedSplitText: Schema.Attribute.String;
    senderNameText: Schema.Attribute.String;
    settledTitle: Schema.Attribute.String;
    stepDonationText: Schema.Attribute.String;
    stepGiftText: Schema.Attribute.String;
    whenText: Schema.Attribute.String;
    wrapperText: Schema.Attribute.String;
  };
}

export interface ElementsImage extends Struct.ComponentSchema {
  collectionName: 'components_elements_images';
  info: {
    description: "An image and a description of it for people who can't see it";
    displayName: 'Image';
  };
  attributes: {
    alt: Schema.Attribute.Text;
    decorative: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    file: Schema.Attribute.Media<'images'> & Schema.Attribute.Required;
  };
}

export interface ElementsIncomeFamily extends Struct.ComponentSchema {
  collectionName: 'components_elements_income_families';
  info: {
    description: "A family shown on the calculator's chart, where its income places it. The income is per adult a month, in international dollars.";
    displayName: 'IncomeFamily';
    icon: 'user';
  };
  attributes: {
    description: Schema.Attribute.Text;
    familyPhoto: Schema.Attribute.Component<'elements.image', false>;
    hiddenOnPhones: Schema.Attribute.Boolean &
      Schema.Attribute.DefaultTo<false>;
    home: Schema.Attribute.String;
    homePhoto: Schema.Attribute.Component<'elements.image', false>;
    household: Schema.Attribute.String;
    monthlyIncome: Schema.Attribute.Decimal;
    name: Schema.Attribute.String;
    sourceUrl: Schema.Attribute.String;
  };
}

export interface ElementsLink extends Struct.ComponentSchema {
  collectionName: 'components_elements_links';
  info: {
    description: '';
    displayName: 'Link';
    icon: 'link';
  };
  attributes: {
    href: Schema.Attribute.String;
    newTab: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
    text: Schema.Attribute.String;
  };
}

export interface ElementsOrganizationShare extends Struct.ComponentSchema {
  collectionName: 'components_elements_organization_shares';
  info: {
    description: "An organization's share of a split, in whole percents";
    displayName: 'OrganizationShare';
  };
  attributes: {
    organizationInternalId: Schema.Attribute.String &
      Schema.Attribute.SetMinMaxLength<{
        maxLength: 64;
      }>;
    percent: Schema.Attribute.Integer &
      Schema.Attribute.SetMinMax<
        {
          max: 100;
          min: 1;
        },
        number
      >;
  };
}

export interface ElementsPartnerOrganisation extends Struct.ComponentSchema {
  collectionName: 'components_elements_partner_organisations';
  info: {
    displayName: 'PartnerOrganization';
  };
  attributes: {
    displayCountry: Schema.Attribute.String;
    mapCountry: Schema.Attribute.String;
    name: Schema.Attribute.String;
    website: Schema.Attribute.String;
  };
}

export interface ElementsPerson extends Struct.ComponentSchema {
  collectionName: 'components_elements_people';
  info: {
    displayName: 'Person';
  };
  attributes: {
    image: Schema.Attribute.Component<'elements.image', false>;
    name: Schema.Attribute.String;
    role: Schema.Attribute.String;
    text: Schema.Attribute.RichText;
  };
}

export interface ElementsPowerColumn extends Struct.ComponentSchema {
  collectionName: 'components_elements_power_columns';
  info: {
    description: '';
    displayName: 'PowerColumn';
  };
  attributes: {
    button: Schema.Attribute.Component<'elements.button', false>;
    description: Schema.Attribute.RichText;
    image: Schema.Attribute.Component<'elements.image', false>;
    source: Schema.Attribute.String;
    title: Schema.Attribute.String;
  };
}

export interface ElementsQuestion extends Struct.ComponentSchema {
  collectionName: 'components_elements_questions';
  info: {
    description: '';
    displayName: 'Question';
  };
  attributes: {
    answer: Schema.Attribute.RichText;
    plausibleEvent: Schema.Attribute.String;
    question: Schema.Attribute.String;
  };
}

export interface ElementsSocialMediaLink extends Struct.ComponentSchema {
  collectionName: 'components_elements_social_media_links';
  info: {
    displayName: 'SocialMediaLink';
  };
  attributes: {
    href: Schema.Attribute.String;
    type: Schema.Attribute.Enumeration<
      [
        'facebook',
        'instagram',
        'twitter',
        'youtube',
        'tiktok',
        'github',
        'linkedin',
      ]
    >;
  };
}

export interface ElementsTeamMember extends Struct.ComponentSchema {
  collectionName: 'components_elements_team_members';
  info: {
    description: '';
    displayName: 'TeamMember';
  };
  attributes: {
    bio: Schema.Attribute.RichText;
    email: Schema.Attribute.String;
    image: Schema.Attribute.Component<'elements.image', false>;
    name: Schema.Attribute.String & Schema.Attribute.Required;
    role: Schema.Attribute.String;
    socialMediaLinks: Schema.Attribute.Component<
      'elements.social-media-link',
      true
    >;
  };
}

export interface MetaFooter extends Struct.ComponentSchema {
  collectionName: 'components_meta_footers';
  info: {
    description: '';
    displayName: 'Footer';
  };
  attributes: {
    columns: Schema.Attribute.Component<'elements.footer-column', true>;
    logo: Schema.Attribute.Component<'elements.image', false>;
    socialMediaLinks: Schema.Attribute.Component<
      'elements.social-media-link',
      true
    >;
    text: Schema.Attribute.Text;
  };
}

export interface MetaMetadata extends Struct.ComponentSchema {
  collectionName: 'components_meta_metadata';
  info: {
    displayName: 'Metadata';
    icon: 'medium';
  };
  attributes: {
    description: Schema.Attribute.Text;
    shareImage: Schema.Attribute.Component<'elements.image', false>;
    title: Schema.Attribute.String;
    unlisted: Schema.Attribute.Boolean & Schema.Attribute.DefaultTo<false>;
  };
}

export interface MetaNavbar extends Struct.ComponentSchema {
  collectionName: 'components_elements_navbars';
  info: {
    description: '';
    displayName: 'Navbar';
  };
  attributes: {
    ctaButton: Schema.Attribute.Component<'elements.button', false>;
    links: Schema.Attribute.Component<'elements.link', true>;
    logo: Schema.Attribute.Component<'elements.image', false>;
  };
}

export interface MetaNotFoundPage extends Struct.ComponentSchema {
  collectionName: 'components_meta_not_found_pages';
  info: {
    displayName: 'NotFoundPage';
  };
  attributes: {
    buttons: Schema.Attribute.Component<'elements.button', true>;
    description: Schema.Attribute.RichText;
    title: Schema.Attribute.String;
  };
}

export interface SectionsBlogPostsSection extends Struct.ComponentSchema {
  collectionName: 'components_sections_blog_posts_sections';
  info: {
    displayName: 'BlogPostsSection';
  };
  attributes: {};
}

export interface SectionsCampaignSection extends Struct.ComponentSchema {
  collectionName: 'components_sections_campaign_sections';
  info: {
    description: '';
    displayName: 'CampaignSection';
  };
  attributes: {
    bottomText: Schema.Attribute.RichText;
    countdownText: Schema.Attribute.RichText &
      Schema.Attribute.DefaultTo<'Kampaania l\u00F5puni on j\u00E4\u00E4nud **<%= days %>** p\u00E4eva, **<%= hours %>** tundi, **<%= minutes %>** minutit ja **<%= seconds %>** sekundit.'>;
    ctaButtonHref: Schema.Attribute.String &
      Schema.Attribute.DefaultTo<'/anneta'>;
    ctaButtonText: Schema.Attribute.String;
    decoration: Schema.Attribute.Media<'images'>;
    endDate: Schema.Attribute.DateTime;
    goals: Schema.Attribute.JSON;
    startDate: Schema.Attribute.DateTime;
    title: Schema.Attribute.String;
    topText: Schema.Attribute.RichText &
      Schema.Attribute.DefaultTo<'**<%= amount %>\u20AC** on annetatud **<%= goal %>\u20AC** eesm\u00E4rgist.  Eesm\u00E4rgi saavutamiseks on puudu vaid **<%= remainingUntilGoal %>\u20AC**!'>;
  };
}

export interface SectionsCausesSection extends Struct.ComponentSchema {
  collectionName: 'components_sections_causes_sections';
  info: {
    description: '';
    displayName: 'CausesSection';
  };
  attributes: {
    anchor: Schema.Attribute.String;
    causes: Schema.Attribute.Relation<'oneToMany', 'api::cause.cause'>;
    description: Schema.Attribute.RichText;
    readAboutOrganizationsText: Schema.Attribute.String;
    title: Schema.Attribute.String;
  };
}

export interface SectionsContactSection extends Struct.ComponentSchema {
  collectionName: 'components_sections_contact_sections';
  info: {
    displayName: 'ContactSection';
  };
  attributes: {
    contactEmail: Schema.Attribute.String;
    description: Schema.Attribute.RichText;
    emailLabel: Schema.Attribute.String;
    messageLabel: Schema.Attribute.String;
    nameLabel: Schema.Attribute.String;
    sendLabel: Schema.Attribute.String;
    successDescription: Schema.Attribute.RichText;
    successTitle: Schema.Attribute.String;
    title: Schema.Attribute.String;
  };
}

export interface SectionsCtaSection extends Struct.ComponentSchema {
  collectionName: 'components_sections_cta_sections';
  info: {
    description: '';
    displayName: 'CtaSection';
  };
  attributes: {
    buttons: Schema.Attribute.Component<'elements.button', true>;
    description: Schema.Attribute.RichText;
    title: Schema.Attribute.String;
  };
}

export interface SectionsDonationSection extends Struct.ComponentSchema {
  collectionName: 'components_sections_donation_sections';
  info: {
    description: '';
    displayName: 'DonationSection';
  };
  attributes: {
    adjustSplitText: Schema.Attribute.String;
    amount1: Schema.Attribute.Integer;
    amount2: Schema.Attribute.Integer;
    amount3: Schema.Attribute.Integer;
    amountText: Schema.Attribute.String;
    backButtonText: Schema.Attribute.String;
    bankNeededText: Schema.Attribute.String;
    banks: Schema.Attribute.Component<'elements.bank-icon', true>;
    bankText: Schema.Attribute.String;
    cardPaymentsText: Schema.Attribute.String &
      Schema.Attribute.DefaultTo<'Kaardimakse'>;
    causes: Schema.Attribute.Relation<'oneToMany', 'api::cause.cause'>;
    causesHintText: Schema.Attribute.String;
    charitiesCancelText: Schema.Attribute.String;
    charitiesConfirmText: Schema.Attribute.String;
    charitiesText: Schema.Attribute.Text;
    charitiesTitle: Schema.Attribute.String;
    chooseCauseText: Schema.Attribute.String;
    chooseCharityText: Schema.Attribute.String;
    chooseOrganizationsText: Schema.Attribute.String;
    companyCodeText: Schema.Attribute.String;
    companyNameText: Schema.Attribute.String;
    dedicateDonationText: Schema.Attribute.String;
    dedicationEmailText: Schema.Attribute.String;
    dedicationMessageText: Schema.Attribute.String;
    dedicationNameText: Schema.Attribute.String;
    detailsText: Schema.Attribute.String;
    donateAsCompanyText: Schema.Attribute.String;
    donateButtonText: Schema.Attribute.String;
    donationTypeText: Schema.Attribute.String;
    editCharitiesText: Schema.Attribute.String;
    editDonationText: Schema.Attribute.String;
    emailErrorText: Schema.Attribute.String;
    emailText: Schema.Attribute.String;
    firstNameText: Schema.Attribute.String;
    gift: Schema.Attribute.Component<'elements.gift-form', false>;
    giftLinkText: Schema.Attribute.String;
    idCodeDescription: Schema.Attribute.String;
    idCodeErrorText: Schema.Attribute.String;
    idCodeText: Schema.Attribute.String;
    lastNameText: Schema.Attribute.String;
    learnMoreText: Schema.Attribute.String;
    newsletterDescriptionText: Schema.Attribute.String;
    newsletterText: Schema.Attribute.RichText;
    nextButtonText: Schema.Attribute.String;
    notChosenText: Schema.Attribute.String;
    nothingChosenText: Schema.Attribute.String;
    otherAmountOptionText: Schema.Attribute.String;
    otherAmountText: Schema.Attribute.String;
    otherBankText: Schema.Attribute.String;
    overviewTitle: Schema.Attribute.String;
    paymentInitiationText: Schema.Attribute.String &
      Schema.Attribute.DefaultTo<'Pangalink'>;
    paymentMethodText: Schema.Attribute.String &
      Schema.Attribute.DefaultTo<'Makseviis'>;
    paymentPendingText: Schema.Attribute.Text;
    paymentProviderLogo: Schema.Attribute.Component<'elements.image', false>;
    paymentProviderText: Schema.Attribute.String;
    paymentTitle: Schema.Attribute.String;
    recommendedText: Schema.Attribute.String;
    recurringDonationGuide: Schema.Attribute.RichText;
    recurringDonationText: Schema.Attribute.String;
    requiredFieldText: Schema.Attribute.String;
    resetSplitText: Schema.Attribute.String;
    singleDonationText: Schema.Attribute.String;
    specifyCharitiesText: Schema.Attribute.String;
    splitEvenlyText: Schema.Attribute.String;
    splitHintText: Schema.Attribute.String;
    stillNeededText: Schema.Attribute.String;
    supportOptionDescription: Schema.Attribute.Text;
    supportOptionText: Schema.Attribute.String;
    termsNeededText: Schema.Attribute.String;
    termsText: Schema.Attribute.RichText;
    title: Schema.Attribute.String;
  };
}

export interface SectionsEmailPreferencesSection
  extends Struct.ComponentSchema {
  collectionName: 'components_sections_email_preferences_sections';
  info: {
    description: 'Which emails a donor gets, for the page the link in each email leads to';
    displayName: 'EmailPreferencesSection';
  };
  attributes: {
    automaticLanguageText: Schema.Attribute.String;
    invalidLinkText: Schema.Attribute.RichText;
    invalidLinkTitle: Schema.Attribute.String;
    languageDescription: Schema.Attribute.Text;
    languageLabel: Schema.Attribute.String;
    newsletterDescription: Schema.Attribute.Text;
    newsletterLabel: Schema.Attribute.String;
    savedText: Schema.Attribute.String;
    saveText: Schema.Attribute.String;
    text: Schema.Attribute.RichText;
    title: Schema.Attribute.String;
    transferEmailsDescription: Schema.Attribute.Text;
    transferEmailsLabel: Schema.Attribute.String;
    yearlyEmailsDescription: Schema.Attribute.Text;
    yearlyEmailsLabel: Schema.Attribute.String;
  };
}

export interface SectionsFaqSection extends Struct.ComponentSchema {
  collectionName: 'components_sections_faq_sections';
  info: {
    displayName: 'FAQSection';
  };
  attributes: {
    questions: Schema.Attribute.Component<'elements.question', true>;
  };
}

export interface SectionsForeignDonationSection extends Struct.ComponentSchema {
  collectionName: 'components_sections_foreign_donation_sections';
  info: {
    displayName: 'ForeignDonationSection';
  };
  attributes: {
    amount1: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<20>;
    amount2: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<50>;
    amount3: Schema.Attribute.Integer & Schema.Attribute.DefaultTo<100>;
    amountText: Schema.Attribute.String & Schema.Attribute.DefaultTo<'Amount'>;
    description: Schema.Attribute.RichText &
      Schema.Attribute.DefaultTo<'On this page you can donate directly to Anneta Targalt using a card payment.\n\nThank you for supporting our platform!'>;
    donateButtonText: Schema.Attribute.String &
      Schema.Attribute.DefaultTo<'Donate'>;
    emailText: Schema.Attribute.String &
      Schema.Attribute.DefaultTo<'Email address'>;
    firstNameText: Schema.Attribute.String &
      Schema.Attribute.DefaultTo<'First name'>;
    lastNameText: Schema.Attribute.String &
      Schema.Attribute.DefaultTo<'Last name'>;
    nextButtonText: Schema.Attribute.String &
      Schema.Attribute.DefaultTo<'Next'>;
    otherAmountOptionText: Schema.Attribute.String &
      Schema.Attribute.DefaultTo<'Other'>;
    otherAmountText: Schema.Attribute.String &
      Schema.Attribute.DefaultTo<'Other amount'>;
    termsText: Schema.Attribute.RichText &
      Schema.Attribute.DefaultTo<'I agree with the [terms and conditions](/annetustingimused).'>;
    title: Schema.Attribute.String & Schema.Attribute.DefaultTo<'Donate'>;
  };
}

export interface SectionsGiftOpenSection extends Struct.ComponentSchema {
  collectionName: 'components_sections_gift_open_sections';
  info: {
    description: "The page a gift's link opens: the gift, to unwrap. Its texts are the gift form's (a donation section's gift texts)";
    displayName: 'GiftOpenSection';
  };
  attributes: {};
}

export interface SectionsGiftShowcaseSection extends Struct.ComponentSchema {
  collectionName: 'components_sections_gift_showcase_sections';
  info: {
    description: "The gift form shown off: a title, a text and buttons, beside a phone with a gift's email, with this heading, text and button instead of its own, which name people";
    displayName: 'GiftShowcaseSection';
  };
  attributes: {
    buttons: Schema.Attribute.Component<'elements.button', true>;
    description: Schema.Attribute.RichText;
    emailButtonText: Schema.Attribute.String;
    emailHeading: Schema.Attribute.String;
    emailText: Schema.Attribute.Text;
    title: Schema.Attribute.String;
  };
}

export interface SectionsHeaderSection extends Struct.ComponentSchema {
  collectionName: 'components_sections_header_sections';
  info: {
    description: '';
    displayName: 'HeaderSection';
  };
  attributes: {
    breadcrumbs: Schema.Attribute.Component<'elements.breadcrumb', true>;
    subtitle: Schema.Attribute.RichText;
    title: Schema.Attribute.String;
  };
}

export interface SectionsHeroSection extends Struct.ComponentSchema {
  collectionName: 'components_sections_hero_sections';
  info: {
    description: '';
    displayName: 'HeroSection';
  };
  attributes: {
    buttons: Schema.Attribute.Component<'elements.button', true>;
    image: Schema.Attribute.Component<'elements.image', false>;
    imagePosition: Schema.Attribute.Enumeration<
      ['top', 'upper', 'center', 'lower', 'bottom']
    > &
      Schema.Attribute.DefaultTo<'lower'>;
    subtitle: Schema.Attribute.Text;
    title: Schema.Attribute.String;
  };
}

export interface SectionsIncomeCalculatorSection
  extends Struct.ComponentSchema {
  collectionName: 'components_sections_income_calculator_sections';
  info: {
    description: "Compares a monthly net income in Estonia with the world's. Texts can have <%= placeholders %> and **highlights**.";
    displayName: 'IncomeCalculatorSection';
    icon: 'chartPie';
  };
  attributes: {
    adultsText: Schema.Attribute.String;
    adultText: Schema.Attribute.String;
    blueskyShareText: Schema.Attribute.String;
    calculateButtonText: Schema.Attribute.String;
    causes: Schema.Attribute.Relation<'oneToMany', 'api::cause.cause'>;
    chartCaption: Schema.Attribute.Text;
    childrenText: Schema.Attribute.String;
    childText: Schema.Attribute.String;
    choiceQuestion: Schema.Attribute.String;
    comparisonQuestion: Schema.Attribute.String;
    comparisonTitle: Schema.Attribute.String;
    costOfLivingText: Schema.Attribute.String;
    ctaButton: Schema.Attribute.Component<'elements.button', false>;
    ctaText: Schema.Attribute.String;
    donateText: Schema.Attribute.String;
    effectiveExample: Schema.Attribute.Component<
      'elements.cost-example',
      false
    >;
    effectiveGivingText: Schema.Attribute.RichText;
    effectiveGivingTitle: Schema.Attribute.String;
    facebookShareText: Schema.Attribute.String;
    fairerSubtitle: Schema.Attribute.String;
    fairerText: Schema.Attribute.String;
    fairerTitle: Schema.Attribute.String;
    families: Schema.Attribute.Component<'elements.income-family', true>;
    familyCreditText: Schema.Attribute.RichText;
    familyPerDayText: Schema.Attribute.String;
    familyPerMonthText: Schema.Attribute.String;
    householdLabel: Schema.Attribute.String;
    incomeLabel: Schema.Attribute.String;
    linkedinShareText: Schema.Attribute.String;
    lowIncomeText: Schema.Attribute.String;
    lowIncomeTitle: Schema.Attribute.String;
    medianAmountText: Schema.Attribute.String;
    medianText: Schema.Attribute.String;
    methodology: Schema.Attribute.RichText;
    methodologyLinkText: Schema.Attribute.String;
    methodologyTitle: Schema.Attribute.String;
    multipleText: Schema.Attribute.RichText;
    multipleTitle: Schema.Attribute.String;
    organizationsSubtitle: Schema.Attribute.String;
    organizationsTitle: Schema.Attribute.String;
    popularExample: Schema.Attribute.Component<'elements.cost-example', false>;
    privacyNote: Schema.Attribute.String;
    readMoreText: Schema.Attribute.String;
    richerThanText: Schema.Attribute.String;
    shareMessage: Schema.Attribute.String;
    shareText: Schema.Attribute.String;
    sourcesText: Schema.Attribute.RichText;
    summaryText: Schema.Attribute.String;
    threadsShareText: Schema.Attribute.String;
    twitterShareText: Schema.Attribute.String;
    versusText: Schema.Attribute.String;
    youCardTitle: Schema.Attribute.String;
    youText: Schema.Attribute.String;
  };
}

export interface SectionsMapSection extends Struct.ComponentSchema {
  collectionName: 'components_sections_map_sections';
  info: {
    displayName: 'MapSection';
    icon: 'earth';
  };
  attributes: {
    defaultCountry: Schema.Attribute.String;
    partnerOrganizations: Schema.Attribute.Component<
      'elements.partner-organisation',
      true
    >;
    subtitle: Schema.Attribute.String;
    title: Schema.Attribute.String;
  };
}

export interface SectionsOrganizationsSection extends Struct.ComponentSchema {
  collectionName: 'components_sections_organizations_sections';
  info: {
    displayName: 'OrganizationsSection';
  };
  attributes: {};
}

export interface SectionsPartnerSection extends Struct.ComponentSchema {
  collectionName: 'components_sections_partner_sections';
  info: {
    displayName: 'PartnerSection';
  };
  attributes: {
    image: Schema.Attribute.Component<'elements.image', false>;
    text: Schema.Attribute.RichText;
  };
}

export interface SectionsPowerSection extends Struct.ComponentSchema {
  collectionName: 'components_sections_power_sections';
  info: {
    description: '';
    displayName: 'PowerSection';
  };
  attributes: {
    column1: Schema.Attribute.Component<'elements.power-column', false>;
    column2: Schema.Attribute.Component<'elements.power-column', false>;
    title: Schema.Attribute.String;
  };
}

export interface SectionsRedirectSection extends Struct.ComponentSchema {
  collectionName: 'components_sections_redirect_sections';
  info: {
    displayName: 'RedirectSection';
  };
  attributes: {
    destination: Schema.Attribute.String;
  };
}

export interface SectionsStatsSection extends Struct.ComponentSchema {
  collectionName: 'components_sections_stats_sections';
  info: {
    description: '';
    displayName: 'StatsSection';
  };
  attributes: {
    donationAmountCurrency: Schema.Attribute.String;
    donationAmountText: Schema.Attribute.String;
    operatingSinceText: Schema.Attribute.String;
    operatingSinceValue: Schema.Attribute.String;
    title: Schema.Attribute.String;
    transactionFeeText: Schema.Attribute.String;
    transactionFeeValue: Schema.Attribute.String;
  };
}

export interface SectionsTeamSection extends Struct.ComponentSchema {
  collectionName: 'components_sections_team_sections';
  info: {
    description: '';
    displayName: 'TeamSection';
  };
  attributes: {
    emailCopiedText: Schema.Attribute.String &
      Schema.Attribute.Required &
      Schema.Attribute.DefaultTo<'Email copied to clipboard!'>;
    teamMembers: Schema.Attribute.Component<'elements.team-member', true>;
    title: Schema.Attribute.String;
  };
}

export interface SectionsTestimonialsSection extends Struct.ComponentSchema {
  collectionName: 'components_sections_testimonials_sections';
  info: {
    description: '';
    displayName: 'TestimonialsSection';
  };
  attributes: {
    testimonials: Schema.Attribute.Component<'elements.person', true>;
    title: Schema.Attribute.String;
  };
}

export interface SectionsTextSection extends Struct.ComponentSchema {
  collectionName: 'components_sections_text_sections';
  info: {
    displayName: 'TextSection';
    icon: 'bulletList';
  };
  attributes: {
    text: Schema.Attribute.RichText;
  };
}

export interface SectionsThankYouSection extends Struct.ComponentSchema {
  collectionName: 'components_sections_thank_you_sections';
  info: {
    displayName: 'ThankYouSection';
  };
  attributes: {
    recipientChoosesText: Schema.Attribute.RichText;
    text1: Schema.Attribute.RichText;
    text2: Schema.Attribute.RichText;
    text3: Schema.Attribute.RichText;
    title: Schema.Attribute.String;
  };
}

export interface SpecialSectionsBlogHeaderSection
  extends Struct.ComponentSchema {
  collectionName: 'components_special_sections_blog_header_sections';
  info: {
    description: '';
    displayName: 'BlogHeaderSection';
  };
  attributes: {
    backButton: Schema.Attribute.Component<'elements.button', false>;
  };
}

export interface SpecialSectionsCauseOrganizationsSection
  extends Struct.ComponentSchema {
  collectionName: 'components_special_sections_cause_organizations_sections';
  info: {
    description: '';
    displayName: 'CauseOrganizationsSection';
  };
  attributes: {
    recommendedFundTitle: Schema.Attribute.String;
    recommendedOrganizationsTitle: Schema.Attribute.String;
  };
}

export interface SpecialSectionsEntityTextSection
  extends Struct.ComponentSchema {
  collectionName: 'components_special_sections_entity_text_sections';
  info: {
    displayName: 'EntityTextSection';
  };
  attributes: {
    field: Schema.Attribute.String;
  };
}

export interface SpecialSectionsOrgHeaderSection
  extends Struct.ComponentSchema {
  collectionName: 'components_special_sections_org_header_sections';
  info: {
    description: '';
    displayName: 'OrgHeaderSection';
  };
  attributes: {
    breadcrumbs: Schema.Attribute.Component<'elements.breadcrumb', true>;
    donateText: Schema.Attribute.String;
    websiteText: Schema.Attribute.String;
  };
}

export interface SpecialSectionsOrganizationCtaSection
  extends Struct.ComponentSchema {
  collectionName: 'components_special_sections_organization_cta_sections';
  info: {
    displayName: 'OrganizationCtaSection';
  };
  attributes: {
    description: Schema.Attribute.RichText;
    donateText: Schema.Attribute.String;
    title: Schema.Attribute.String;
  };
}

export interface SpecialSectionsSpecialHeaderSection
  extends Struct.ComponentSchema {
  collectionName: 'components_special_sections_special_header_sections';
  info: {
    description: '';
    displayName: 'SpecialHeaderSection';
  };
  attributes: {
    breadcrumbs: Schema.Attribute.Component<'elements.breadcrumb', true>;
    descriptionField: Schema.Attribute.String;
  };
}

declare module '@strapi/strapi' {
  export namespace Public {
    export interface ComponentSchemas {
      'elements.bank-icon': ElementsBankIcon;
      'elements.breadcrumb': ElementsBreadcrumb;
      'elements.button': ElementsButton;
      'elements.cost-example': ElementsCostExample;
      'elements.footer-column': ElementsFooterColumn;
      'elements.gift-form': ElementsGiftForm;
      'elements.image': ElementsImage;
      'elements.income-family': ElementsIncomeFamily;
      'elements.link': ElementsLink;
      'elements.organization-share': ElementsOrganizationShare;
      'elements.partner-organisation': ElementsPartnerOrganisation;
      'elements.person': ElementsPerson;
      'elements.power-column': ElementsPowerColumn;
      'elements.question': ElementsQuestion;
      'elements.social-media-link': ElementsSocialMediaLink;
      'elements.team-member': ElementsTeamMember;
      'meta.footer': MetaFooter;
      'meta.metadata': MetaMetadata;
      'meta.navbar': MetaNavbar;
      'meta.not-found-page': MetaNotFoundPage;
      'sections.blog-posts-section': SectionsBlogPostsSection;
      'sections.campaign-section': SectionsCampaignSection;
      'sections.causes-section': SectionsCausesSection;
      'sections.contact-section': SectionsContactSection;
      'sections.cta-section': SectionsCtaSection;
      'sections.donation-section': SectionsDonationSection;
      'sections.email-preferences-section': SectionsEmailPreferencesSection;
      'sections.faq-section': SectionsFaqSection;
      'sections.foreign-donation-section': SectionsForeignDonationSection;
      'sections.gift-open-section': SectionsGiftOpenSection;
      'sections.gift-showcase-section': SectionsGiftShowcaseSection;
      'sections.header-section': SectionsHeaderSection;
      'sections.hero-section': SectionsHeroSection;
      'sections.income-calculator-section': SectionsIncomeCalculatorSection;
      'sections.map-section': SectionsMapSection;
      'sections.organizations-section': SectionsOrganizationsSection;
      'sections.partner-section': SectionsPartnerSection;
      'sections.power-section': SectionsPowerSection;
      'sections.redirect-section': SectionsRedirectSection;
      'sections.stats-section': SectionsStatsSection;
      'sections.team-section': SectionsTeamSection;
      'sections.testimonials-section': SectionsTestimonialsSection;
      'sections.text-section': SectionsTextSection;
      'sections.thank-you-section': SectionsThankYouSection;
      'special-sections.blog-header-section': SpecialSectionsBlogHeaderSection;
      'special-sections.cause-organizations-section': SpecialSectionsCauseOrganizationsSection;
      'special-sections.entity-text-section': SpecialSectionsEntityTextSection;
      'special-sections.org-header-section': SpecialSectionsOrgHeaderSection;
      'special-sections.organization-cta-section': SpecialSectionsOrganizationCtaSection;
      'special-sections.special-header-section': SpecialSectionsSpecialHeaderSection;
    }
  }
}
