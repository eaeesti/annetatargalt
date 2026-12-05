export default {
  routes: [
    // Public routes — no authentication required
    {
      method: "POST",
      path: "/donate",
      handler: "donation.donate",
      config: { auth: false, policies: [] },
    },
    {
      method: "POST",
      path: "/donateExternal",
      handler: "donation.donateExternal",
      config: { auth: false, policies: [] },
    },
    {
      method: "POST",
      path: "/donateForeign",
      handler: "donation.donateForeign",
      config: { auth: false, policies: [] },
    },
    {
      method: "POST",
      path: "/confirm",
      handler: "donation.confirm",
      config: { auth: false, policies: [] },
    },
    {
      method: "GET",
      path: "/decode",
      handler: "donation.decode",
      config: { auth: false, policies: [] },
    },
    {
      method: "GET",
      path: "/stats",
      handler: "donation.stats",
      config: { auth: false, policies: [] },
    },
    {
      method: "GET",
      path: "/stats/campaign/:id",
      handler: "donation.campaignStats",
      config: { auth: false, policies: [] },
    },
    // A gift's: the form's options and preview, and its recipient's page
    {
      method: "GET",
      path: "/gift/options",
      handler: "donation.giftOptions",
      config: { auth: false, policies: [] },
    },
    {
      method: "POST",
      path: "/gift/preview",
      handler: "donation.giftPreview",
      config: { auth: false, policies: [] },
    },
    {
      method: "POST",
      path: "/gift/open",
      handler: "donation.giftOpen",
      config: { auth: false, policies: [] },
    },
    {
      method: "POST",
      path: "/gift/choose",
      handler: "donation.giftChoose",
      config: { auth: false, policies: [] },
    },
    // Admin routes — protected by users-permissions roles.
    // Configure which roles can access these in Strapi admin:
    //   Settings → Users & Permissions → Roles → [role] → Donation
    {
      method: "GET",
      path: "/export",
      handler: "donation.export",
      config: {},
    },
    {
      method: "GET",
      path: "/findTransaction",
      handler: "donation.findTransaction",
      config: {},
    },
  ],
};
